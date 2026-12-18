// An aircraft feed's 3D view (Flights3D.tsx), drawn with three.js by the page's shared renderer
// (glRenderer.ts) into the widget's 2D canvas, then labelled on that canvas: the ground round the
// airport with range rings, an altitude scale, and each aircraft as a simple model at its altitude,
// turned to its heading, with a line down to its shadow on the ground. Loaded lazily, with three.js.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { AIRPORTS } from "../../shared/airports.js";
import { LIMITS, type RouteAirport } from "../../shared/protocol.js";
import { routeKm } from "../../shared/geo.js";
import type { TrailPoint } from "../../shared/feeds.js";
import { WIND_LEVELS, type WindGrid, sampleWind } from "../../shared/winds.js";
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
  groundReachKm,
  routePath,
  type RoutePoint,
  glideTurn,
  WORLD_LAT,
  WORLD_VIEW_KM,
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
  /** The accent: the range the feed watches. */
  accent: string;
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
/** How far the camera's target moves towards the open aircraft (or back) each frame: a glide of about half a second. */
const GLIDE = 0.15;
/** A frame narrower than this (width over height) has the camera further back. */
const NARROW = 1.4;
const LABEL_FONT = "11px system-ui, sans-serif";

/**
 * The winds layer's colours: one blue, from calm to WIND_TOP_KMH and faster, light to dark on the
 * light theme and dark to light on the dark one, so calm air sinks into the map; and calm more
 * transparent than fast (WIND_ALPHA), so the map shows through where nothing much is blowing.
 * The legend under the view (Flights3D) draws the same stops.
 */
export const WIND_TOP_KMH = 200;
export const WIND_RAMP = {
  light: ["#cce3fd", "#84b9f3", "#338ced", "#1b64be", "#0e3d7e"],
  dark: ["#0e3d7e", "#1b64be", "#338ced", "#84b9f3", "#cce3fd"],
} as const;
const WIND_ALPHA = { calm: 0.08, top: 0.5 };
/** The slab fades out between these shares of the scene's radius. */
const WIND_EDGE = { in: 0.85, out: 1.05 };
/** Streaks blowing with the wind: how many, how long each lives (s), and how far a 100 km/h wind carries one in a second, in scene radii. */
const WIND_STREAKS = 1200;
const STREAK_LIFE = { min: 1.5, max: 4 };
const STREAK_PACE = 0.05;
/** A streak's tail is where its head was this long ago, s. */
const STREAK_TAIL = 0.9;
/** The winds layer's squares along each side: fine enough that its colours change smoothly between the grid's points. */
const WIND_MESH = 48;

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

/** How far the open sea beyond the world's map reaches from the centre, km: past any far plane the camera has. */
const SEA_REACH_KM = 1_000_000;
/** Open ocean, far from any land in every map style: where the world's picture gives the sea's colour. */
const OPEN_SEA = { lat: -48, lon: -130 };

/** The sea's colour in the world's picture (`frame`, worldPicture()), read at OPEN_SEA; null if it can't be read. */
function seaColor(picture: HTMLCanvasElement, frame: GroundPicture): string | null {
  const { u, v } = pictureUv(frame, OPEN_SEA);
  // The picture's longitudes wrap round; its rows run north to south (v is up, as a texture's).
  const x = Math.floor((((u % 1) + 1) % 1) * picture.width);
  const y = Math.floor((1 - v) * picture.height);
  const pixel = picture.getContext("2d")?.getImageData(Math.min(x, picture.width - 1), Math.min(Math.max(y, 0), picture.height - 1), 1, 1).data;
  if (!pixel || pixel[3] === 0) return null;
  return `rgb(${pixel[0]}, ${pixel[1]}, ${pixel[2]})`;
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
  /** What the camera orbits: the open aircraft (focus), else the centre, gliding between them. Null before the first frame. */
  private target: THREE.Vector3 | null = null;
  /** The camera's target is still gliding: draw again next frame. */
  moving = false;
  /**
   * The camera's turn as drawn, degrees: eased towards the orbit's while `glideTurn` is set (the view
   * turning after the aircraft it follows), else the orbit's at once (a drag or a button). Null before the first frame.
   */
  private shownTurn: number | null = null;
  glideTurn = false;
  /** The open aircraft's route on the ground, shown from its summary's route map: its lines, airports, and the middle the camera turns round. */
  private route: { lines: THREE.Group; airports: readonly RouteAirport[] } | null = null;
  /** What the camera orbits instead of the open aircraft, on the ground: the middle of its route or track, while shown. */
  frameCentre: { x: number; y: number; z: number } | null = null;
  /** The basemap on the ground, and where it is (groundPicture()), once drawn: else the ground is plain. */
  private groundMap: { texture: THREE.CanvasTexture; frame: GroundPicture } | null = null;
  /** The whole world's map, where it is, and its sea's colour (seaColor()), laid beyond it to the horizon. */
  private worldMap: { texture: THREE.CanvasTexture; frame: GroundPicture; sea: string | null } | null = null;
  private readonly scratch = new THREE.Object3D();
  private readonly color = new THREE.Color();
  /** The winds layer, while shown: its grid, the level shown, the slab and the streaks blowing over it. */
  private winds: { grid: WindGrid; hPa: number; slab: THREE.Mesh; streaks: THREE.LineSegments; state: Float32Array; drawnAt: number | null } | null = null;
  /** The winds are blowing: draw again next frame. */
  get blowing(): boolean {
    return this.winds !== null && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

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
    if (this.winds) this.setWinds(this.winds.grid, this.winds.hPa);
  }

  /**
   * The winds at one level (`hPa`, one of `grid`'s), or null for none: a slab at the level's height,
   * coloured by the wind's speed (WIND_RAMP) and fading out beyond the scene's circle, with streaks
   * blowing across it with the wind, each living a few seconds. With reduced motion they stand still.
   */
  setWinds(grid: WindGrid | null, hPa: number): void {
    const { area, colors } = this;
    const was = this.winds;
    if (was) {
      this.scene.remove(was.slab, was.streaks);
      for (const object of [was.slab, was.streaks]) {
        object.geometry.dispose();
        (object.material as THREE.Material).dispose();
      }
      this.winds = null;
    }
    const level = grid?.levels.find((l) => l.hPa === hPa);
    const height = WIND_LEVELS.find((l) => l.hPa === hPa)?.altitudeM;
    if (!grid || !level || height === undefined || !area || !colors) return;
    const r = area.radiusKm;
    const y = sceneHeight(height, area.exaggeration);
    const ramp = WIND_RAMP[colors.dark ? "dark" : "light"].map((c) => new THREE.Color(c));
    // The slab: a square over the grid, each vertex's colour and opacity from the wind there.
    const reach = Math.max(r, ((grid.north - grid.south) * 111.2) / 2);
    const slab = new THREE.PlaneGeometry(reach * 2, reach * 2, WIND_MESH, WIND_MESH).rotateX(-Math.PI / 2).translate(0, y, 0);
    const positions = slab.getAttribute("position");
    const colours = new Float32Array(positions.count * 4);
    for (let i = 0; i < positions.count; i++) {
      const x = positions.getX(i);
      const z = positions.getZ(i);
      const wind = sampleWind(grid, level, groundLatLon(area, x, z));
      const speed = wind ? Math.hypot(wind.east, wind.north) : 0;
      const share = Math.min(1, speed / WIND_TOP_KMH);
      const at = share * (ramp.length - 1);
      const k = Math.min(ramp.length - 2, Math.floor(at));
      this.color.copy(ramp[k]!).lerp(ramp[k + 1]!, at - k);
      // Fading out across the circle's edge, so the slab doesn't reach past the horizon in a wide scene.
      const d = Math.hypot(x, z);
      const edge = Math.min(1, Math.max(0, (r * WIND_EDGE.out - d) / (r * (WIND_EDGE.out - WIND_EDGE.in))));
      colours.set([this.color.r, this.color.g, this.color.b, wind ? (WIND_ALPHA.calm + (WIND_ALPHA.top - WIND_ALPHA.calm) * share) * edge : 0], i * 4);
    }
    slab.setAttribute("color", new THREE.Float32BufferAttribute(colours, 4));
    const slabMesh = new THREE.Mesh(slab, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    slabMesh.renderOrder = 1;
    const lines = new THREE.BufferGeometry();
    lines.setAttribute("position", new THREE.BufferAttribute(new Float32Array(WIND_STREAKS * 6), 3));
    lines.setAttribute("color", new THREE.BufferAttribute(new Float32Array(WIND_STREAKS * 8), 4));
    const streaks = new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
    streaks.frustumCulled = false;
    streaks.renderOrder = 2;
    // Each streak: x, z, age and life; started at random ages, so they don't all appear at once.
    const state = new Float32Array(WIND_STREAKS * 4);
    for (let i = 0; i < WIND_STREAKS; i++) this.spawn(state, i, r, true);
    this.winds = { grid, hPa, slab: slabMesh, streaks, state, drawnAt: null };
    this.scene.add(slabMesh, streaks);
    this.blow(0);
  }

  /** A streak somewhere new in the circle, at the start of its life, or anywhere in it with `anyAge`. */
  private spawn(state: Float32Array, i: number, r: number, anyAge = false): void {
    const a = Math.random() * Math.PI * 2;
    const d = Math.sqrt(Math.random()) * r;
    const life = STREAK_LIFE.min + Math.random() * (STREAK_LIFE.max - STREAK_LIFE.min);
    state.set([Math.cos(a) * d, Math.sin(a) * d, anyAge ? Math.random() * life : 0, life], i * 4);
  }

  /** Moves the streaks on by `dt` seconds with the wind where each is, and lays out their lines: brightest at the head, gone at the tail. */
  private blow(dt: number): void {
    const winds = this.winds;
    const { area, colors } = this;
    if (!winds || !area || !colors) return;
    const level = winds.grid.levels.find((l) => l.hPa === winds.hPa)!;
    const r = area.radiusKm;
    const y = sceneHeight(WIND_LEVELS.find((l) => l.hPa === winds.hPa)!.altitudeM, area.exaggeration) + r * 0.002;
    const pace = (STREAK_PACE * r) / 100;
    const ink = new THREE.Color(colors.text);
    const positions = winds.streaks.geometry.getAttribute("position") as THREE.BufferAttribute;
    const colours = winds.streaks.geometry.getAttribute("color") as THREE.BufferAttribute;
    const { state } = winds;
    for (let i = 0; i < WIND_STREAKS; i++) {
      let x = state[i * 4]!;
      let z = state[i * 4 + 1]!;
      const age = state[i * 4 + 2]! + dt;
      const life = state[i * 4 + 3]!;
      let wind = sampleWind(winds.grid, level, groundLatLon(area, x, z));
      if (age > life || !wind || Math.hypot(x, z) > r * WIND_EDGE.out) {
        this.spawn(state, i, r);
        x = state[i * 4]!;
        z = state[i * 4 + 1]!;
        wind = sampleWind(winds.grid, level, groundLatLon(area, x, z));
      } else {
        // East is +x, north is −z.
        x += wind.east * pace * dt;
        z -= wind.north * pace * dt;
        state.set([x, z, age], i * 4);
      }
      const vx = (wind?.east ?? 0) * pace;
      const vz = -(wind?.north ?? 0) * pace;
      positions.setXYZ(i * 2, x, y, z);
      positions.setXYZ(i * 2 + 1, x - vx * STREAK_TAIL, y, z - vz * STREAK_TAIL);
      // Fading in and out over its life.
      const alpha = 0.85 * Math.sin((Math.PI * Math.min(state[i * 4 + 2]!, life)) / life);
      colours.setXYZW(i * 2, ink.r, ink.g, ink.b, alpha);
      colours.setXYZW(i * 2 + 1, ink.r, ink.g, ink.b, 0);
    }
    positions.needsUpdate = true;
    colours.needsUpdate = true;
  }

  private buildGrid(): void {
    const { area, colors } = this;
    if (!area || !colors) return;
    disposeGroup(this.grid);
    this.scene.remove(this.grid);
    this.grid = new THREE.Group();
    const r = area.radiusKm;
    // With a basemap, the ground is the map, reaching well beyond the circle; without, the plain disc.
    const ground = new THREE.Mesh(
      this.groundMap ? this.mapGeometry(groundReachKm(area)) : new THREE.CircleGeometry(r, 128).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: colors.bg, depthWrite: false }),
    );
    if (this.groundMap) {
      ground.material.map = this.groundMap.texture;
      ground.material.color.set(0xffffff);
    }
    ground.renderOrder = -2;
    this.grid.add(ground);
    // The whole world's map beneath, for what's beyond the ground's own (the ground's covers it near the centre).
    if (this.worldMap) {
      const world = new THREE.Mesh(this.worldGeometry(this.worldMap.frame), new THREE.MeshBasicMaterial({ map: this.worldMap.texture, depthWrite: false }));
      world.renderOrder = -3;
      this.grid.add(world);
      // Beyond it (past WORLD_LAT, and past half round the world), open sea in the map's own colour, out
      // to the far plane, so the ground reaches the horizon rather than stopping at an edge.
      if (this.worldMap.sea) {
        const sea = new THREE.Mesh(
          new THREE.CircleGeometry(SEA_REACH_KM, 64).rotateX(-Math.PI / 2),
          new THREE.MeshBasicMaterial({ color: this.worldMap.sea, depthWrite: false }),
        );
        sea.renderOrder = -4;
        this.grid.add(sea);
      }
    }
    // The range the feed watches: tinted in the accent, edged in it.
    if (area.range) {
      const tint = new THREE.Mesh(
        new THREE.CircleGeometry(r, 128).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: colors.accent, transparent: true, opacity: colors.dark ? 0.14 : 0.1, depthWrite: false }),
      );
      tint.renderOrder = -1;
      this.grid.add(tint);
    }
    const lines = new THREE.LineBasicMaterial({ color: colors.line });
    const step = ringStepNm(r) * 1.852;
    for (let ring = step; ring <= r + 0.01; ring += step) {
      this.grid.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(circlePoints(ring)), lines));
    }
    this.grid.add(
      new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(circlePoints(r)), area.range ? new THREE.LineBasicMaterial({ color: colors.accent }) : lines),
    );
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
   * The ground under the basemap: a square `reach` km from the centre each way, in a grid of triangles
   * fine enough that the map, placed by each vertex's position in Web Mercator (pictureUv()), bends
   * with the projection rather than across whole triangles.
   */
  private mapGeometry(reach: number): THREE.BufferGeometry {
    const square = new THREE.PlaneGeometry(reach * 2, reach * 2, 96, 96).rotateX(-Math.PI / 2);
    const ground = this.groundMap;
    const area = this.area;
    if (ground && area) {
      const positions = square.getAttribute("position");
      const uvs = square.getAttribute("uv") as THREE.BufferAttribute;
      for (let i = 0; i < positions.count; i++) {
        const { u, v } = pictureUv(ground.frame, groundLatLon(area, positions.getX(i), positions.getZ(i)));
        uvs.setXY(i, u, v);
      }
    }
    return square;
  }

  /**
   * The world under the ground: a grid of latitudes and longitudes, WORLD_LAT north and south and half
   * round the world either side of the centre, each vertex placed by groundKm() as aircraft and routes
   * are (so a long-haul route lies on its own cities, however stretched far from the centre) and
   * mapped onto the world's picture by pictureUv().
   */
  private worldGeometry(frame: GroundPicture): THREE.BufferGeometry {
    const area = this.area!;
    const columns = 144;
    const rows = 64;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let j = 0; j <= rows; j++) {
      const lat = WORLD_LAT - (j / rows) * WORLD_LAT * 2;
      for (let i = 0; i <= columns; i++) {
        const lon = area.lon - 180 + (i / columns) * 360;
        const { x, z } = groundKm(area, { lat, lon });
        positions.push(x, 0, z);
        const { u, v } = pictureUv(frame, { lat, lon });
        uvs.push(u, v);
        if (i < columns && j < rows) {
          const a = j * (columns + 1) + i;
          const b = a + columns + 1;
          indices.push(a, b, a + 1, b, b + 1, a + 1);
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    return geometry;
  }

  /** The whole world's picture (`picture`, drawn for `frame`, worldPicture()), or null for none: the ground is rebuilt with it. */
  setWorld(picture: HTMLCanvasElement | null, frame: GroundPicture | null): void {
    this.worldMap?.texture.dispose();
    this.worldMap = null;
    if (picture && frame) {
      const texture = new THREE.CanvasTexture(picture);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 8;
      this.worldMap = { texture, frame, sea: seaColor(picture, frame) };
    }
    this.buildGrid();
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
   * The open aircraft's route on the ground (`route`, its airports in order, longitudes near it:
   * routeNear()), with the aircraft at `at`, in its colour: a faint line the way it came and a dashed
   * one the way it's going, along great circles, and its airports marked. Null takes it away.
   */
  setRoute(route: readonly RouteAirport[] | null, at: { lat: number; lon: number; altitude: number | null; ground?: boolean } | null, color: string): void {
    if (this.route) {
      disposeGroup(this.route.lines);
      this.scene.remove(this.route.lines);
      this.route = null;
    }
    const area = this.area;
    if (!route || !at || route.length < 2 || !area) return;
    const lines = new THREE.Group();
    const lift = area.radiusKm * 0.002;
    // Points and dashes spaced by the route's length, so a long-haul route is a few hundred points with dashes that show.
    const lengthKm = routeKm(route);
    const step = Math.max(area.radiusKm / 40, lengthKm / 400);
    const dash = Math.max(area.radiusKm * 0.03, lengthKm / 120);
    // Through the air: climbing from each airport, cruising, and descending to the next, through the
    // aircraft (routePath()), drawn at the scene's exaggerated heights; and its track on the ground, faint.
    const { behind, ahead } = routePath(route, at, step);
    const line = (points: readonly RoutePoint[], material: THREE.LineBasicMaterial, onGround = false) => {
      const geometry = new THREE.BufferGeometry().setFromPoints(
        points.map((p) => {
          const { x, z } = groundKm(area, p);
          return new THREE.Vector3(x, onGround ? lift : Math.max(lift, sceneHeight(p.altitude, area.exaggeration)), z);
        }),
      );
      const object = new THREE.Line(geometry, material);
      object.computeLineDistances();
      lines.add(object);
    };
    line(behind, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.5 }));
    line(ahead, new THREE.LineDashedMaterial({ color, dashSize: dash, gapSize: dash * 0.66 }));
    line([...behind, ...ahead.slice(1)], new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.2 }), true);
    this.scene.add(lines);
    this.route = { lines, airports: route };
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
    // The camera orbits the open aircraft, so it stays in the middle as it flies, or else the centre;
    // gliding from one to the other (at once with reduced motion, or on the first frame).
    const open = this.focus === null ? undefined : this.shown.find((p) => p.key === this.focus);
    const want = this.frameCentre
      ? this.frameCentre
      : open
        ? { ...groundKm(area, open), y: sceneHeight(open.altitude, area.exaggeration, open.ground) }
        : { x: 0, y: look, z: 0 };
    const desired = new THREE.Vector3(want.x, want.y, want.z);
    if (!this.target || matchMedia("(prefers-reduced-motion: reduce)").matches) this.target = desired;
    else this.target.lerp(desired, GLIDE);
    this.moving = this.target.distanceTo(desired) > r * 0.001;
    if (!this.moving) this.target.copy(desired);
    const target = this.target;
    if (this.shownTurn === null || !this.glideTurn || matchMedia("(prefers-reduced-motion: reduce)").matches) this.shownTurn = orbit.turn;
    else {
      const turning = glideTurn(this.shownTurn, orbit.turn, GLIDE);
      this.shownTurn = turning.turn;
      if (turning.moving) this.moving = true;
    }
    const offset = cameraPosition({ ...orbit, turn: this.shownTurn, distance }, r, 0);
    const at = { x: target.x + offset.x, y: target.y + offset.y, z: target.z + offset.z };
    const size = distance * r * PLANE_LENGTH;
    if (this.placedAt !== size) this.place(size);
    const camera = this.camera;
    camera.aspect = width / height;
    camera.near = Math.min(r * 0.02, distance * r * 0.05);
    // Far enough for the world's map when zoomed out or framing a long route.
    camera.far = Math.max(r * 20, distance * r * 4, WORLD_VIEW_KM * 2);
    camera.position.set(at.x, at.y, at.z);
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    // The winds' streaks move on by the time since the last frame (none with reduced motion; a long pause doesn't make them jump).
    if (this.winds) {
      const now = performance.now();
      if (this.blowing && this.winds.drawnAt !== null) this.blow(Math.min(0.1, (now - this.winds.drawnAt) / 1000));
      this.winds.drawnAt = now;
    }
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
    // The open aircraft's route's airports, ringed in its colour, wherever they are.
    for (const airport of this.route?.airports ?? []) {
      const { x, z } = groundKm(area, airport);
      const p = toScreen(x, 0, z);
      if (!p) continue;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
      ctx.fillStyle = colors.card;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = colors.text;
      ctx.stroke();
      ctx.font = `600 ${LABEL_FONT}`;
      text(airport.iata ?? airport.code, p.x + 7, p.y, colors.text);
      ctx.font = LABEL_FONT;
    }
    // The altitude scale's ticks: labelled on the pole's left, or its right where the frame's edge
    // would cut that off (a narrow frame, where the ground's circle takes nearly the whole width).
    for (let ft = SCALE_STEP_FT; ft <= SCALE_TOP_FT; ft += SCALE_STEP_FT) {
      const p = toScreen(-r * 1.04, feetHeight(ft, area.exaggeration), 0);
      if (!p) continue;
      const label = `${(ft / 1000).toLocaleString("en")}k ft`;
      if (p.x - 2 - ctx.measureText(label).width >= 2) text(label, p.x - 2, p.y, colors.muted, "right");
      else text(label, p.x + 4, p.y, colors.muted);
    }
    // The winds' level, on the scale's far side.
    const windLevel = this.winds && WIND_LEVELS.find((l) => l.hPa === this.winds!.hPa);
    if (windLevel) {
      const p = toScreen(-r * 0.96, sceneHeight(windLevel.altitudeM, area.exaggeration), 0);
      if (p) {
        ctx.font = `600 ${LABEL_FONT}`;
        text(`FL${windLevel.flightLevel} winds`, p.x + 2, p.y, colors.text);
        ctx.font = LABEL_FONT;
      }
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
    this.setWinds(null, 0);
    this.groundMap?.texture.dispose();
    this.worldMap?.texture.dispose();
    if (this.route) disposeGroup(this.route.lines);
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
