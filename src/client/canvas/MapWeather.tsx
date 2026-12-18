import { useEffect, useRef } from "react";
import type { WeatherGrid } from "../../shared/weather.js";
import { distanceKm, groundLatLon } from "./flight3d.js";
import { type MapView, project, unproject } from "./widgetDraw.js";
import { ISOBAR_STEP, type LayerArea, type LayerId, STREAKS, STREAK_TAIL, WindStreaks, contours, layerColor, layerEdge, layerValue } from "./weatherLayer.js";

/** The colour field is worked out once per cell of this many CSS pixels, then drawn smoothly scaled up. */
const FIELD_CELL = 6;
/** The streaks' strength on a map, against the 3D view's: flat on the map, they cover far more of it, so they're drawn fainter. */
const MAP_STREAK_ALPHA = 0.5;
/** Streaks are drawn in this many strokes, each at one opacity: fewer strokes than one a streak, and close enough. */
const ALPHA_STEPS = 4;
/** Isobars: their opacity, and how far apart (CSS px) their labels must be. */
const ISOBAR_ALPHA = 0.55;
const ISOBAR_LABEL_ROOM = 48;
const LABEL_FONT = "10px system-ui, sans-serif";

interface Props {
  grid: WeatherGrid;
  layer: LayerId;
  /** The level, hPa, for a layer at one. */
  hPa: number;
  /** What the map shows, at `w` × `h` CSS pixels: the same view as its basemap and positions. */
  view: MapView;
  w: number;
  h: number;
  /** The area the layer covers, fading out at its edge (layerEdge()), as in the 3D view. */
  area: LayerArea;
  dark: boolean;
  /** Lines' and streaks' colour (the theme's text), and the halo round labels (the card's). */
  ink: string;
  halo: string;
}

/**
 * A weather layer on an aircraft feed's map, between the basemap and the positions: each place
 * coloured by the layer's value there (layerColor()), fading out at the area's edge; for winds,
 * streaks blowing across it (WindStreaks, the 3D view's), drawn every frame; for pressure, isobars
 * with their values. The streaks live in km round the area's centre, so panning and zooming the map
 * doesn't move them; with reduced motion they stand still.
 */
export function MapWeather({ grid, layer, hPa, view, w, h, area, dark, ink, halo }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  // What the drawing uses, kept current without restarting it (and the streaks) on every pan or zoom.
  const shown = useRef({ view, w, h, dark, ink, halo });
  // Without a loop (no streaks, or reduced motion), nothing picks up a pan, a zoom, a resize or a
  // theme change: the drawing's effect sets this to draw them, at most once a frame (the field and
  // lines are worked out again only when they changed).
  const changed = useRef<() => void>(() => {});
  useEffect(() => {
    shown.current = { view, w, h, dark, ink, halo };
    changed.current();
  });

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const streaks = layer === "winds" ? new WindStreaks(grid, hPa, area) : null;
    const field = document.createElement("canvas");
    const lines = document.createElement("canvas");
    let drawnFor = "";
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

    /**
     * The colour field for the view now, one pixel a cell, and for pressure its isobars and their
     * labels at full size: worked out again only when the view, size or theme changes.
     */
    const layOut = (scale: number) => {
      const { view: v, w: fw, h: fh, dark: fdark, ink: fink, halo: fhalo } = shown.current;
      const key = `${v.lat} ${v.lon} ${v.zoom} ${fw} ${fh} ${fdark} ${fink} ${scale}`;
      if (key === drawnFor) return;
      drawnFor = key;
      const cols = Math.ceil(fw / FIELD_CELL) + 1;
      const rows = Math.ceil(fh / FIELD_CELL) + 1;
      field.width = cols;
      field.height = rows;
      const fctx = field.getContext("2d");
      if (!fctx) return;
      const image = fctx.createImageData(cols, rows);
      const values = new Float32Array(cols * rows).fill(Number.NaN);
      for (let row = 0; row < rows; row++)
        for (let col = 0; col < cols; col++) {
          const p = unproject(v, fw, fh, col * FIELD_CELL, row * FIELD_CELL);
          const value = layerValue(grid, layer, hPa, p);
          if (value === null) continue;
          const edge = layerEdge(distanceKm(area, p), area.radiusKm);
          // Lines only well inside the edge, where the colours are.
          if (edge > 0.5) values[row * cols + col] = value;
          const c = layerColor(layer, value, hPa, fdark);
          if (!c) continue;
          const i = (row * cols + col) * 4;
          image.data[i] = c.r;
          image.data[i + 1] = c.g;
          image.data[i + 2] = c.b;
          image.data[i + 3] = Math.round(255 * c.a * edge);
        }
      fctx.putImageData(image, 0, 0);
      lines.width = Math.round(fw * scale);
      lines.height = Math.round(fh * scale);
      const lctx = lines.getContext("2d");
      if (!lctx || layer !== "pressure") return;
      lctx.setTransform(scale, 0, 0, scale, 0, 0);
      const segments = contours(values, cols, rows, ISOBAR_STEP);
      lctx.strokeStyle = fink;
      lctx.globalAlpha = ISOBAR_ALPHA;
      lctx.lineWidth = 1;
      lctx.beginPath();
      for (const s of segments) {
        lctx.moveTo(s.x1 * FIELD_CELL, s.y1 * FIELD_CELL);
        lctx.lineTo(s.x2 * FIELD_CELL, s.y2 * FIELD_CELL);
      }
      lctx.stroke();
      // Each line's value once, where it passes nearest the middle of the map, unless another label is too close.
      const best = new Map<number, { x: number; y: number; d: number }>();
      for (const s of segments) {
        const x = ((s.x1 + s.x2) / 2) * FIELD_CELL;
        const y = ((s.y1 + s.y2) / 2) * FIELD_CELL;
        if (x < 20 || y < 12 || x > fw - 20 || y > fh - 12) continue;
        const d = Math.hypot(x - fw / 2, y - fh / 2);
        const was = best.get(s.level);
        if (!was || d < was.d) best.set(s.level, { x, y, d });
      }
      lctx.globalAlpha = 1;
      lctx.font = LABEL_FONT;
      lctx.textAlign = "center";
      lctx.textBaseline = "middle";
      lctx.lineJoin = "round";
      const placed: { x: number; y: number }[] = [];
      for (const [level, at] of [...best].sort((a, b) => a[1].d - b[1].d)) {
        if (placed.some((p) => Math.hypot(p.x - at.x, p.y - at.y) < ISOBAR_LABEL_ROOM)) continue;
        placed.push(at);
        lctx.lineWidth = 3;
        lctx.strokeStyle = fhalo;
        lctx.strokeText(String(level), at.x, at.y);
        lctx.fillStyle = fink;
        lctx.fillText(String(level), at.x, at.y);
      }
    };

    const paint = () => {
      const { view: v, w: pw, h: ph, ink: pink } = shown.current;
      const scale = Math.min(2, window.devicePixelRatio || 1);
      if (el.width !== Math.round(pw * scale) || el.height !== Math.round(ph * scale)) {
        el.width = Math.round(pw * scale);
        el.height = Math.round(ph * scale);
      }
      layOut(scale);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, pw, ph);
      ctx.imageSmoothingEnabled = true;
      ctx.globalAlpha = 1;
      // Each cell's colour is its top left corner's: half a cell back, so the colours sit on their places.
      ctx.drawImage(field, -FIELD_CELL / 2, -FIELD_CELL / 2, field.width * FIELD_CELL, field.height * FIELD_CELL);
      if (layer === "pressure") ctx.drawImage(lines, 0, 0, pw, ph);
      if (!streaks) return;
      ctx.strokeStyle = pink;
      ctx.lineWidth = 1;
      ctx.lineCap = "round";
      const { x, z, vx, vz, alpha } = streaks;
      for (let step = 1; step <= ALPHA_STEPS; step++) {
        const low = (step - 1) / ALPHA_STEPS;
        const high = step / ALPHA_STEPS;
        ctx.beginPath();
        for (let i = 0; i < STREAKS; i++) {
          const a = alpha[i]!;
          if (a <= low || a > high) continue;
          const head = project(v, pw, ph, groundLatLon(area, x[i]!, z[i]!));
          if (head.x < -20 || head.y < -20 || head.x > pw + 20 || head.y > ph + 20) continue;
          const tail = project(v, pw, ph, groundLatLon(area, x[i]! - vx[i]! * STREAK_TAIL, z[i]! - vz[i]! * STREAK_TAIL));
          ctx.moveTo(tail.x, tail.y);
          ctx.lineTo(head.x, head.y);
        }
        ctx.globalAlpha = ((low + high) / 2) * MAP_STREAK_ALPHA;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    };

    // Only winds move: every frame, unless motion is reduced.
    const loops = streaks !== null && !still;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      // A long pause (a hidden tab) doesn't make them jump.
      streaks!.step(Math.min(0.1, (now - last) / 1000));
      last = now;
      paint();
      frame = requestAnimationFrame(tick);
    };
    paint();
    if (loops) frame = requestAnimationFrame(tick);
    let redraw = 0;
    changed.current = () => {
      if (loops || redraw) return;
      redraw = requestAnimationFrame(() => {
        redraw = 0;
        paint();
      });
    };
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(redraw);
      changed.current = () => {};
    };
  }, [grid, layer, hPa, area]);

  return <canvas ref={canvas} aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ width: w, height: h }} />;
}
