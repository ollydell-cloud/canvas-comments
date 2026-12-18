// An aircraft feed's 3D view (Flights3D.tsx), drawn with three.js by the page's shared renderer
// (glRenderer.ts) into the widget's 2D canvas, then labelled on that canvas: the ground round the
// airport with range rings, an altitude scale, and each aircraft as a simple model at its altitude,
// turned to its heading, with a line down to its shadow on the ground. Loaded lazily, with three.js.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { AIRPORTS } from "../../shared/airports.js";
import { LIMITS } from "../../shared/protocol.js";
import type { TrailPoint } from "../../shared/feeds.js";
import { MAX_DRAW_SIDE, renderInto } from "./glRenderer.js";
import {
  LONG_TRAIL_POINTS,
  type Orbit,
  type SceneArea,
  SCALE_STEP_FT,
  SCALE_TOP_FT,
  cameraPosition,
  distanceKm,
  feetHeight,
  groundKm,
  headingRotation,
  sceneHeight,
  type GroundPicture,
  groundLatLon,
  pictureUv,
} from "./flight3d.js";

/** One aircraft as the scene draws it. */
export interface Plane3D {
  key: string;
  label: string | null;
  lat: number;
  lon: number;
  heading: number | null;
  altitude: number | null;
  ground: boolean;
  /** Its airline's colour, as on the map. */
  color: string;
  /** Where it has been, oldest first, each with its altitude when known (trailPoint()). */
  trail: readonly TrailPoint[];
}

export interface SceneColors {
  /** The page's background: the ground. */
  bg: string;
  card: string;
  text: string;
  muted: string;
  line: string;
  dark: boolean;
}

/** Where an aircraft was drawn, in the widget's CSS pixels, for hover tips. */
export interface ScreenPoint {
  key: string;
  x: number;
  y: number;
}

/**
 * An aircraft model's length, and its shadow's radius, as shares of the camera's distance: far
 * bigger than life, and the same size on screen however near the camera is, so zooming in shows
 * the trails they would otherwise cover.
 */
const PLANE_LENGTH = 0.016;
const SHADOW_RADIUS = 0.0032;
/** How much of the ground's colour a trail's oldest and newest segments are mixed with: it fades as it gets older, as on the map. */
const TRAIL_FADE_OLDEST = 0.6;
const TRAIL_FADE_NEWEST = 0.05;
/** Segments a trail has at most: its points, then on to where the aircraft is now. */
const TRAIL_SEGMENTS = LONG_TRAIL_POINTS;

/** While one aircraft is open, how much of the ground's colour the others, their trails and lines are mixed with, and how strongly their labels are drawn: as the map's OTHERS_ALPHA. */
const OTHERS_FADE = 0.75;
const OTHERS_LABEL_ALPHA = 0.3;
/** The camera looks at this height above the centre, so the ground and high traffic both fit. */
const LOOK_AT_FT = 4_000;
/** A frame narrower than this (width over height) has the camera further back. */
const NARROW = 1.4;
const LABEL_FONT = "11px system-ui, sans-serif";

/**
 * A simple aircraft, one unit long, nose towards −z: a fuselage with a pointed nose, wings, a
 * tailplane and a fin. The same for every type, for now.
 */
function planeGeometry(): THREE.BufferGeometry {
  const fuselage = new THREE.CylinderGeometry(0.06, 0.05, 0.85, 10).rotateX(Math.PI / 2).translate(0, 0, 0.05);
  const nose = new THREE.ConeGeometry(0.06, 0.15, 10).rotateX(-Math.PI / 2).translate(0, 0, -0.45);
  const wings = new THREE.BoxGeometry(0.95, 0.02, 0.16).translate(0, -0.01, -0.03);
  const tailplane = new THREE.BoxGeometry(0.34, 0.015, 0.09).translate(0, 0, 0.42);
  const fin = new THREE.BoxGeometry(0.015, 0.17, 0.12).translate(0, 0.1, 0.41);
  const parts = [fuselage, nose, wings, tailplane, fin];
  const merged = mergeGeometries(parts.map((g) => g.toNonIndexed()))!;
  for (const g of parts) g.dispose();
  return merged;
}

/** Points round a circle on the ground, for a line loop. */
function circlePoints(radius: number, segments = 128): THREE.Vector3[] {
  return Array.from({ length: segments }, (_, i) => {
    const a = (i / segments) * Math.PI * 2;
    return new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius);
  });
}

/** The distance between range rings, nautical miles: about four rings across the radius. */
export function ringStepNm(radiusKm: number): number {
  const nm = radiusKm / 1.852;
  return [5, 10, 20, 25, 50, 100, 200].find((step) => nm / step <= 4) ?? 500;
}

export class FlightScene {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(40, 1, 0.1, 1000);
  private readonly planes: THREE.InstancedMesh;
  private readonly shadows: THREE.InstancedMesh;
  private readonly stalks: THREE.LineSegments;
  private readonly trails: THREE.LineSegments;
  private readonly ground = new THREE.Color();
  /** The ground, rings and scale: rebuilt when the area or the colours change. */
  private grid = new THREE.Group();
  private area: SceneArea | null = null;
  private colors: SceneColors | null = null;
  private shown: Plane3D[] = [];
  /** The models' length (km) they were last placed at, or null when the aircraft have changed since. */
  private placedAt: number | null = null;
  /** The open aircraft's key: the others are faded. */
  private focus: string | null = null;
  private readonly stalkColor = new THREE.Color();
  /** The basemap on the ground, and where it is (groundPicture()), once drawn: else the ground is plain. */
  private groundMap: { texture: THREE.CanvasTexture; frame: GroundPicture } | null = null;
  private readonly scratch = new THREE.Object3D();
  private readonly color = new THREE.Color();

  constructor(private readonly canvas: HTMLCanvasElement) {
    const max = LIMITS.feedKeysMax;
    this.planes = new THREE.InstancedMesh(planeGeometry(), new THREE.MeshLambertMaterial({ color: 0xffffff }), max);
    this.planes.count = 0;
    this.planes.frustumCulled = false;
    // Colours from the start: a shader compiled before any aircraft had one would leave them all white.
    this.planes.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3);
    const shadow = new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2);
    this.shadows = new THREE.InstancedMesh(shadow, new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false }), max);
    this.shadows.count = 0;
    this.shadows.frustumCulled = false;
    const stalks = new THREE.BufferGeometry();
    stalks.setAttribute("position", new THREE.BufferAttribute(new Float32Array(max * 6), 3));
    stalks.setAttribute("color", new THREE.BufferAttribute(new Float32Array(max * 6), 3));
    this.stalks = new THREE.LineSegments(stalks, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55 }));
    this.stalks.frustumCulled = false;
    const trails = new THREE.BufferGeometry();
    trails.setAttribute("position", new THREE.BufferAttribute(new Float32Array(max * TRAIL_SEGMENTS * 6), 3));
    trails.setAttribute("color", new THREE.BufferAttribute(new Float32Array(max * TRAIL_SEGMENTS * 6), 3));
    this.trails = new THREE.LineSegments(trails, new THREE.LineBasicMaterial({ vertexColors: true }));
    this.trails.frustumCulled = false;
    this.scene.add(this.grid, this.planes, this.shadows, this.stalks, this.trails);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x667788, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(-1, 3, 2);
    this.scene.add(sun);
  }

  /** The area shown and the theme's colours: the ground is rebuilt when either changes. */
  setArea(area: SceneArea, colors: SceneColors): void {
    if (this.area && this.colors === colors && sameArea(this.area, area)) return;
    this.area = area;
    this.colors = colors;
    this.ground.set(colors.bg);
    this.buildGrid();
    this.stalkColor.set(colors.muted);
    (this.shadows.material as THREE.MeshBasicMaterial).opacity = colors.dark ? 0.5 : 0.22;
  }

  private buildGrid(): void {
    const { area, colors } = this;
    if (!area || !colors) return;
    disposeGroup(this.grid);
    this.scene.remove(this.grid);
    this.grid = new THREE.Group();
    const r = area.radiusKm;
    const disc = new THREE.Mesh(this.discGeometry(r), new THREE.MeshBasicMaterial({ color: colors.bg, depthWrite: false }));
    if (this.groundMap) {
      disc.material.map = this.groundMap.texture;
      disc.material.color.set(0xffffff);
    }
    disc.renderOrder = -1;
    this.grid.add(disc);
    const lines = new THREE.LineBasicMaterial({ color: colors.line });
    const step = ringStepNm(r) * 1.852;
    for (let ring = step; ring <= r + 0.01; ring += step) {
      this.grid.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(circlePoints(ring)), lines));
    }
    this.grid.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(circlePoints(r)), lines));
    // North–south and east–west through the centre.
    const cross = [new THREE.Vector3(0, 0, -r), new THREE.Vector3(0, 0, r), new THREE.Vector3(-r, 0, 0), new THREE.Vector3(r, 0, 0)];
    this.grid.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(cross), lines));
    // The altitude scale: a pole at the west edge, with a tick every SCALE_STEP_FT.
    const pole: THREE.Vector3[] = [new THREE.Vector3(-r, 0, 0), new THREE.Vector3(-r, feetHeight(SCALE_TOP_FT, area.exaggeration), 0)];
    const tick = r * 0.03;
    for (let ft = SCALE_STEP_FT; ft <= SCALE_TOP_FT; ft += SCALE_STEP_FT) {
      const y = feetHeight(ft, area.exaggeration);
      pole.push(new THREE.Vector3(-r - tick, y, 0), new THREE.Vector3(-r + tick, y, 0));
    }
    this.grid.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pole), new THREE.LineBasicMaterial({ color: colors.muted })));
    this.scene.add(this.grid);
  }

  /**
   * The ground's disc: rings of triangles, fine enough that the basemap, placed by each vertex's
   * position in Web Mercator (pictureUv()), bends with the projection rather than across whole triangles.
   */
  private discGeometry(r: number): THREE.BufferGeometry {
    const disc = new THREE.RingGeometry(0, r, 128, 24).rotateX(-Math.PI / 2);
    const ground = this.groundMap;
    const area = this.area;
    if (ground && area) {
      const positions = disc.getAttribute("position");
      const uvs = disc.getAttribute("uv") as THREE.BufferAttribute;
      for (let i = 0; i < positions.count; i++) {
        const { u, v } = pictureUv(ground.frame, groundLatLon(area, positions.getX(i), positions.getZ(i)));
        uvs.setXY(i, u, v);
      }
    }
    return disc;
  }

  /**
   * The basemap picture for the ground (`picture`, a canvas of its own, drawn for `frame`), or null
   * for a plain ground: the ground is rebuilt with it.
   */
  setGround(picture: HTMLCanvasElement | null, frame: GroundPicture | null): void {
    this.groundMap?.texture.dispose();
    this.groundMap = null;
    if (picture && frame) {
      const texture = new THREE.CanvasTexture(picture);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 8;
      this.groundMap = { texture, frame };
    }
    this.buildGrid();
  }

  /**
   * The aircraft to draw, placed when drawn at the size the camera's distance gives them, and the
   * open one's key (`focus`), if any: the others are faded towards the ground's colour.
   */
  setPlanes(planes: readonly Plane3D[], focus: string | null = null): void {
    if (!this.area) return;
    this.shown = planes.slice(0, LIMITS.feedKeysMax);
    this.focus = focus;
    this.placedAt = null;
    this.setTrails(this.shown);
  }

  /** Places the aircraft, their shadows and their lines to the ground, each model `size` km long. */
  private place(size: number): void {
    const area = this.area!;
    const shown = this.shown;
    this.placedAt = size;
    const shadowSize = (size * SHADOW_RADIUS) / PLANE_LENGTH;
    const stalks = this.stalks.geometry.getAttribute("position") as THREE.BufferAttribute;
    const stalkColours = this.stalks.geometry.getAttribute("color") as THREE.BufferAttribute;
    const dim = new THREE.Color();
    const o = this.scratch;
    shown.forEach((p, i) => {
      const { x, z } = groundKm(area, p);
      const y = sceneHeight(p.altitude, area.exaggeration, p.ground);
      o.position.set(x, y + size * 0.06, z);
      o.rotation.set(0, headingRotation(p.heading), 0);
      o.scale.setScalar(size);
      o.updateMatrix();
      this.planes.setMatrixAt(i, o.matrix);
      const faded = this.focus !== null && p.key !== this.focus;
      this.color.set(p.color);
      if (faded) this.color.lerp(this.ground, OTHERS_FADE);
      this.planes.setColorAt(i, this.color);
      dim.copy(this.stalkColor);
      if (faded) dim.lerp(this.ground, OTHERS_FADE);
      stalkColours.setXYZ(i * 2, dim.r, dim.g, dim.b);
      stalkColours.setXYZ(i * 2 + 1, dim.r, dim.g, dim.b);
      o.position.set(x, area.radiusKm * 0.001, z);
      o.rotation.set(0, 0, 0);
      o.scale.setScalar(shadowSize);
      o.updateMatrix();
      this.shadows.setMatrixAt(i, o.matrix);
      stalks.setXYZ(i * 2, x, 0, z);
      stalks.setXYZ(i * 2 + 1, x, y, z);
    });
    this.planes.count = shown.length;
    this.shadows.count = shown.length;
    this.planes.instanceMatrix.needsUpdate = true;
    this.planes.instanceColor!.needsUpdate = true;
    this.shadows.instanceMatrix.needsUpdate = true;
    stalks.needsUpdate = true;
    stalkColours.needsUpdate = true;
    this.stalks.geometry.setDrawRange(0, shown.length * 2);
  }

  /**
   * Each aircraft's trail: a line through where it has been, at the altitudes it was at, to where it
   * is now, in its colour, fading into the ground's as it gets older. A point without an altitude
   * (none known then) is drawn at the aircraft's altitude now.
   */
  private setTrails(planes: readonly Plane3D[]): void {
    const area = this.area!;
    const positions = this.trails.geometry.getAttribute("position") as THREE.BufferAttribute;
    const colours = this.trails.geometry.getAttribute("color") as THREE.BufferAttribute;
    const mixed = new THREE.Color();
    let v = 0;
    for (const p of planes) {
      const last = p.trail.at(-1);
      const path = p.trail.slice(-TRAIL_SEGMENTS).map(([lat, lon, , alt]) => ({ lat, lon, alt: alt ?? p.altitude }));
      if (!last || last[0] !== p.lat || last[1] !== p.lon) path.push({ lat: p.lat, lon: p.lon, alt: p.ground ? 0 : p.altitude });
      if (path.length < 2) continue;
      this.color.set(p.color);
      const points = path.slice(-(TRAIL_SEGMENTS + 1)).map((q) => ({ ...groundKm(area, q), y: sceneHeight(q.alt, area.exaggeration) }));
      for (let i = 1; i < points.length; i++) {
        const fade = TRAIL_FADE_OLDEST + ((TRAIL_FADE_NEWEST - TRAIL_FADE_OLDEST) * i) / (points.length - 1);
        mixed.copy(this.color).lerp(this.ground, fade);
        if (this.focus !== null && p.key !== this.focus) mixed.lerp(this.ground, OTHERS_FADE);
        for (const q of [points[i - 1]!, points[i]!]) {
          positions.setXYZ(v, q.x, q.y, q.z);
          colours.setXYZ(v, mixed.r, mixed.g, mixed.b);
          v++;
        }
      }
    }
    positions.needsUpdate = true;
    colours.needsUpdate = true;
    this.trails.geometry.setDrawRange(0, v);
  }

  /**
   * Draws the scene at `width` × `height` CSS pixels, `scale` device pixels each, from `orbit`, then
   * its labels: the compass, the rings' distances, airports, the altitude scale and the aircraft's
   * flights (the nearest first, leaving out any that would overlap). Returns where each aircraft was drawn.
   */
  draw(width: number, height: number, scale: number, orbit: Orbit, hovered: string | null): ScreenPoint[] {
    const { area, colors, canvas } = this;
    const ctx = canvas.getContext("2d");
    if (!area || !colors || !ctx || width <= 0 || height <= 0) return [];
    const s = Math.min(scale, MAX_DRAW_SIDE / Math.max(width, height));
    const w = Math.round(width * s);
    const h = Math.round(height * s);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const r = area.radiusKm;
    const look = feetHeight(LOOK_AT_FT, area.exaggeration);
    // Further back in a narrow frame (a phone held upright), so the ground's width still fits.
    const distance = orbit.distance * Math.max(1, NARROW / (width / height));
    const at = cameraPosition({ ...orbit, distance }, r, look);
    const size = distance * r * PLANE_LENGTH;
    if (this.placedAt !== size) this.place(size);
    const camera = this.camera;
    camera.aspect = width / height;
    camera.near = r * 0.02;
    camera.far = r * 20;
    camera.position.set(at.x, at.y, at.z);
    camera.lookAt(0, look, 0);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    renderInto(ctx, this.scene, camera, w, h);

    ctx.setTransform(s, 0, 0, s, 0, 0);
    ctx.font = LABEL_FONT;
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    const v = new THREE.Vector3();
    const toScreen = (x: number, y: number, z: number) => {
      v.set(x, y, z).project(camera);
      return v.z > 1 ? null : { x: ((v.x + 1) / 2) * width, y: ((1 - v.y) / 2) * height, depth: v.z };
    };
    const text = (label: string, x: number, y: number, color: string, align: CanvasTextAlign = "left") => {
      ctx.textAlign = align;
      ctx.lineWidth = 3;
      ctx.strokeStyle = colors.card;
      ctx.strokeText(label, x, y);
      ctx.fillStyle = color;
      ctx.fillText(label, x, y);
    };

    // The compass and the rings' distances.
    const north = toScreen(0, 0, -r * 1.06);
    if (north) {
      ctx.font = `600 ${LABEL_FONT}`;
      text("N", north.x, north.y, colors.text, "center");
      ctx.font = LABEL_FONT;
    }
    const step = ringStepNm(r);
    for (let nm = step; nm * 1.852 <= r + 0.01; nm += step) {
      const p = toScreen(nm * 1.852 * Math.SQRT1_2, 0, nm * 1.852 * Math.SQRT1_2);
      if (p) text(`${nm} nm`, p.x, p.y, colors.muted, "center");
    }
    // Airports in the area, the centre's among them.
    for (const airport of AIRPORTS) {
      if (distanceKm(area, airport) > r) continue;
      const { x, z } = groundKm(area, airport);
      const p = toScreen(x, 0, z);
      if (!p) continue;
      ctx.fillStyle = colors.text;
      ctx.fillRect(p.x - 2.5, p.y - 2.5, 5, 5);
      text(airport.code, p.x + 6, p.y, colors.text);
    }
    // The altitude scale's ticks.
    for (let ft = SCALE_STEP_FT; ft <= SCALE_TOP_FT; ft += SCALE_STEP_FT) {
      const p = toScreen(-r * 1.04, feetHeight(ft, area.exaggeration), 0);
      if (p) text(`${(ft / 1000).toLocaleString("en")}k ft`, p.x - 2, p.y, colors.muted, "right");
    }

    // The aircraft: where each is, and its flight, nearest first, unless it would cover another's.
    const placed: ScreenPoint[] = [];
    const drawn: { x: number; y: number; depth: number; plane: Plane3D }[] = [];
    for (const p of this.shown) {
      const { x, z } = groundKm(area, p);
      const at = toScreen(x, sceneHeight(p.altitude, area.exaggeration, p.ground) + size * 0.2, z);
      if (!at) continue;
      placed.push({ key: p.key, x: at.x, y: at.y });
      drawn.push({ ...at, plane: p });
    }
    // The open aircraft's label first, then the one pointed at, then the nearest.
    const rank = (key: string) => (key === this.focus ? 0 : key === hovered ? 1 : 2);
    drawn.sort((a, b) => rank(a.plane.key) - rank(b.plane.key) || a.depth - b.depth);
    const taken: { x0: number; y0: number; x1: number; y1: number }[] = [];
    for (const { x, y, plane } of drawn) {
      const label = plane.label ?? plane.key;
      const lw = ctx.measureText(label).width;
      const box = { x0: x + 5, y0: y - 14, x1: x + 9 + lw, y1: y };
      if (taken.some((t) => box.x0 < t.x1 && box.x1 > t.x0 && box.y0 < t.y1 && box.y1 > t.y0)) continue;
      taken.push(box);
      const strong = plane.key === hovered || plane.key === this.focus;
      ctx.font = strong ? `600 ${LABEL_FONT}` : LABEL_FONT;
      ctx.globalAlpha = this.focus !== null && !strong ? OTHERS_LABEL_ALPHA : 1;
      text(label, x + 6, y - 7, strong ? colors.text : colors.muted);
    }
    ctx.globalAlpha = 1;
    ctx.font = LABEL_FONT;
    return placed;
  }

  dispose(): void {
    this.groundMap?.texture.dispose();
    disposeGroup(this.grid);
    for (const object of [this.planes, this.shadows, this.stalks, this.trails]) {
      object.geometry.dispose();
      (object.material as THREE.Material).dispose();
    }
    this.planes.dispose();
    this.shadows.dispose();
  }
}

const sameArea = (a: SceneArea, b: SceneArea) => a.lat === b.lat && a.lon === b.lon && a.radiusKm === b.radiusKm && a.exaggeration === b.exaggeration;

function disposeGroup(group: THREE.Group): void {
  group.traverse((o) => {
    const object = o as THREE.Mesh;
    object.geometry?.dispose();
    if (object.material) for (const m of [object.material].flat()) m.dispose();
  });
}
