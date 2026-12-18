import { useEffect, useRef } from "react";
import type { WindGrid } from "../../shared/winds.js";
import { sampleWind } from "../../shared/winds.js";
import { distanceKm, groundLatLon } from "./flight3d.js";
import { type MapView, project, unproject } from "./widgetDraw.js";
import { STREAK_TAIL, WIND_STREAKS, type WindArea, WindStreaks, windColor, windEdge } from "./windLayer.js";

/** The colour field is worked out once per cell of this many CSS pixels, then drawn smoothly scaled up. */
const FIELD_CELL = 6;
/** The streaks' strength on a map, against the 3D view's: flat on the map, they cover far more of it, so they're drawn fainter. */
const MAP_STREAK_ALPHA = 0.5;
/** Streaks are drawn in this many strokes, each at one opacity: fewer strokes than one a streak, and close enough. */
const ALPHA_STEPS = 4;

interface Props {
  grid: WindGrid;
  /** The level shown, hPa: one of the grid's. */
  hPa: number;
  /** What the map shows, at `w` × `h` CSS pixels: the same view as its basemap and positions. */
  view: MapView;
  w: number;
  h: number;
  /** The area the winds cover, fading out at its edge (windEdge()), as in the 3D view. */
  area: WindArea;
  dark: boolean;
  /** The streaks' colour: the theme's text. */
  ink: string;
}

/**
 * The winds on an aircraft feed's map, between the basemap and the positions: each place coloured by
 * the wind's speed there (windColor()), fading out at the area's edge, with streaks blowing across it
 * (WindStreaks, the 3D view's), drawn every frame on a canvas of its own. The streaks live in km round
 * the area's centre, so panning and zooming the map doesn't move them; with reduced motion they stand still.
 */
export function MapWinds({ grid, hPa, view, w, h, area, dark, ink }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  // What the loop draws with, kept current without restarting it (and the streaks) on every pan or zoom.
  const shown = useRef({ view, w, h, dark, ink });
  // With reduced motion there's no loop to pick up a pan, a zoom, a resize or a theme change: the loop's
  // effect sets this to draw them, at most once a frame (the colour field is worked out again only when they changed).
  const viewChanged = useRef<() => void>(() => {});
  useEffect(() => {
    shown.current = { view, w, h, dark, ink };
    viewChanged.current();
  });

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    const level = grid.levels.find((l) => l.hPa === hPa);
    if (!el || !ctx || !level) return;
    const streaks = new WindStreaks(grid, level, area);
    const field = document.createElement("canvas");
    let fieldFor = "";
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

    /** The colour field for the view now: one pixel a cell, worked out again only when the view, size or theme changes. */
    const fieldNow = () => {
      const { view: v, w: fw, h: fh, dark: fdark } = shown.current;
      const key = `${v.lat} ${v.lon} ${v.zoom} ${fw} ${fh} ${fdark}`;
      if (key === fieldFor) return;
      fieldFor = key;
      const cols = Math.ceil(fw / FIELD_CELL) + 1;
      const rows = Math.ceil(fh / FIELD_CELL) + 1;
      field.width = cols;
      field.height = rows;
      const fctx = field.getContext("2d");
      if (!fctx) return;
      const image = fctx.createImageData(cols, rows);
      for (let row = 0; row < rows; row++)
        for (let col = 0; col < cols; col++) {
          const p = unproject(v, fw, fh, col * FIELD_CELL, row * FIELD_CELL);
          const wind = sampleWind(grid, level, p);
          if (!wind) continue;
          const c = windColor(Math.hypot(wind.east, wind.north), fdark);
          const i = (row * cols + col) * 4;
          image.data[i] = c.r;
          image.data[i + 1] = c.g;
          image.data[i + 2] = c.b;
          image.data[i + 3] = Math.round(255 * c.a * windEdge(distanceKm(area, p), area.radiusKm));
        }
      fctx.putImageData(image, 0, 0);
    };

    const paint = () => {
      const { view: v, w: pw, h: ph, ink: pink } = shown.current;
      const scale = Math.min(2, window.devicePixelRatio || 1);
      if (el.width !== Math.round(pw * scale) || el.height !== Math.round(ph * scale)) {
        el.width = Math.round(pw * scale);
        el.height = Math.round(ph * scale);
      }
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, pw, ph);
      fieldNow();
      ctx.imageSmoothingEnabled = true;
      ctx.globalAlpha = 1;
      // Each cell's colour is its top left corner's: half a cell back, so the colours sit on their places.
      ctx.drawImage(field, -FIELD_CELL / 2, -FIELD_CELL / 2, field.width * FIELD_CELL, field.height * FIELD_CELL);
      ctx.strokeStyle = pink;
      ctx.lineWidth = 1;
      ctx.lineCap = "round";
      const { x, z, vx, vz, alpha } = streaks;
      for (let step = 1; step <= ALPHA_STEPS; step++) {
        const low = (step - 1) / ALPHA_STEPS;
        const high = step / ALPHA_STEPS;
        ctx.beginPath();
        for (let i = 0; i < WIND_STREAKS; i++) {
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

    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      // A long pause (a hidden tab) doesn't make them jump.
      streaks.step(Math.min(0.1, (now - last) / 1000));
      last = now;
      paint();
      frame = requestAnimationFrame(tick);
    };
    paint();
    if (!still) frame = requestAnimationFrame(tick);
    // With reduced motion, drawn again only when the view changes.
    let redraw = 0;
    const onView = () => {
      if (!still || redraw) return;
      redraw = requestAnimationFrame(() => {
        redraw = 0;
        paint();
      });
    };
    viewChanged.current = onView;
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(redraw);
      viewChanged.current = () => {};
    };
  }, [grid, hPa, area]);

  return <canvas ref={canvas} aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ width: w, height: h }} />;
}
