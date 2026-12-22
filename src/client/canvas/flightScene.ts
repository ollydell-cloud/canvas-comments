// An aircraft feed's 3D view (Flights3D.tsx), drawn with three.js by the page's shared renderer
// (glRenderer.ts) into the widget's 2D canvas, then labelled on that canvas: the ground round the
// airport with range rings, an altitude scale, and each aircraft as a simple model at its altitude,
// turned to its heading and tilted to its pitch and bank, with a line down to its shadow on the ground,
// under the sky as it is now over the centre, lit by the sun (skyDome.ts). Loaded lazily, with three.js.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { AIRPORTS } from "../../shared/airports.js";
import { LIMITS, type RouteAirport } from "../../shared/protocol.js";
import { routeKm } from "../../shared/geo.js";
import type { TrailPoint } from "../../shared/feeds.js";
import { WEATHER_LEVELS, type WeatherGrid, levelOf } from "../../shared/weather.js";
import {
  EDGE,
  HAZE,
  MOTES,
  hazeColor,
  scatterMotes,
  ISOBAR_STEP,
  type LayerId,
  STREAK_TAIL,
  WindStreaks,
  contours,
  layerColor,
  layerEdge,
  layerInfo,
  layerShare,
  layerValue,
  layerValueAt,
} from "./weatherLayer.js";
import { MAX_DRAW_SIDE, renderInto } from "./glRenderer.js";
import { SkyDome } from "./skyDome.js";
import {
  CAMERA_FOV,
  HOME_ORBIT,
  LONG_TRAIL_POINTS,
  type Orbit,
  type SceneArea,
  SCALE_STEP_FT,
  SCALE_TOP_FT,
  cameraPosition,
  distanceKm,
  drawnDistance,
  feetHeight,
  groundKm,
  headingRotation,
  attitude,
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
  /** km/h over the ground, for its pitch. */
  speed: number | null;
  /** Its bank, degrees, right wing down positive (AircraftFacts). */
  roll: number | null;
  /** Its climb, m/s (AircraftFacts): with its speed, its pitch (attitude()). */
  climb: number | null;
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
const LABEL_FONT = "11px system-ui, sans-serif";

/** A weather layer's squares along each side: fine enough that its colours change smoothly between the grid's points. */
const WEATHER_MESH = 48;
/** How opaque a streak is with winds at every height, from calm to the fastest: slow air stays faint, so the jet stream stands out through it. */
const VOLUME_ALPHA = { calm: 0.35, fast: 1 };
/**
 * Its width at the head, in the widget's CSS pixels, in a view `per` px wide, thinner in a narrower one
 * and never outside `min` to `max`; it tapers to nothing at the tail, where it was `tail` seconds ago.
 */
const DART = { min: 1, max: 2, per: 600, tail: 1.6 };
/**
 * The haze of a layer at every height: this many see-through slabs from the lowest level to the
 * highest, close enough to read as one body of air, each with this many squares a side. Each
 * is as opaque as hazeColor() and its layer's HAZE.depth say. More would each be too faint for the canvas's 8 bits a colour
 * to add up.
 */
const HAZE_SLABS = 9;
const HAZE_MESH = 40;
/** A view at least this wide, CSS pixels, draws a layer's motes at their full size. */
const MOTE_FULL_WIDTH = 900;
/** How many times bigger a puff gets, at most, as the camera nears. */
const PUFF_GROWTH = 5;
/** How far apart the levels' names must be on the altitude scale, px. */
const LEVEL_LABEL_ROOM = 13;
/** Isobars' opacity on the ground. */
const ISOBAR_ALPHA = 0.55;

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
  private readonly camera = new THREE.PerspectiveCamera(CAMERA_FOV, 1, 0.1, 1000);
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
  /** A soft mote's picture, and a crisp one's, once needed. */
  private puff: THREE.Texture | null = null;
  private speck: THREE.Texture | null = null;
  private readonly scratch = new THREE.Object3D();
  private readonly color = new THREE.Color();
  /** The sky, the sun and its light, as they are now over the centre. */
  private readonly sky = new SkyDome();
  /** What the sky shows below the horizon, where no ground is drawn: the open sea's colour, else the ground's. */
  private readonly beyond = new THREE.Color();
  /**
   * The weather layer, while shown: its grid, which layer and level (null: every height), the
   * slab (at the level, or on the ground; at every height, the haze), and its lines: the streaks blowing over winds, or pressure's isobars.
   */
  private weather: {
    grid: WeatherGrid;
    layer: LayerId;
    hPa: number | null;
    slab: THREE.Mesh;
    lines: THREE.LineSegments | THREE.Mesh | THREE.Points | null;
    streaks: WindStreaks | null;
    drawnAt: number | null;
  } | null = null;
  /** The winds are blowing: draw again next frame. */
  get blowing(): boolean {
    return this.weather?.streaks != null && !matchMedia("(prefers-reduced-motion: reduce)").matches;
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
    this.scene.add(this.sky.group);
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
    if (this.weather) this.setWeather(this.weather.grid, this.weather.layer, this.weather.hPa);
  }

  /** How high a layer is drawn: its level's height, or just above the ground for one at the surface. */
  private weatherHeight(layer: LayerId, hPa: number): number {
    const area = this.area!;
    const level = levelOf(hPa);
    return layerInfo(layer).byLevel && level ? sceneHeight(level.altitudeM, area.exaggeration) : area.radiusKm * 0.003;
  }

  /**
   * A weather layer (`layer`, from `grid`, at `hPa` for one at a level), or null for none: a slab at
   * the level's height, or on the ground, coloured by the layer's value there (layerColor()) and
   * fading out across the scene's circle (layerEdge()); over winds, streaks blowing with the wind
   * (WindStreaks), each living a few seconds, still with reduced motion; over pressure, its isobars.
   * A layer at a level with `hPa` null is every height at once: a haze through all the air between the
   * levels (hazeGeometry()), thick where the value is strong and clear where it's calm, clear or usual,
   * so the ground shows through; and in it, at every height, streaks for winds, each coloured by its
   * speed, and still marks for the others (motes()).
   */
  setWeather(grid: WeatherGrid | null, layer: LayerId | null, hPa: number | null): void {
    const { area, colors } = this;
    const was = this.weather;
    if (was) {
      for (const object of [was.slab, was.lines]) {
        if (!object) continue;
        this.scene.remove(object);
        object.geometry.dispose();
        (object.material as THREE.Material).dispose();
      }
      this.weather = null;
    }
    if (!grid || !layer || !area || !colors || grid.set !== layerInfo(layer).set) return;
    if (hPa === null) {
      if (!layerInfo(layer).byLevel) return;
      const streaks = layer === "winds" ? new WindStreaks(grid, null, area) : null;
      const haze = new THREE.Mesh(this.hazeGeometry(grid, layer, area, colors.dark), weatherMaterial());
      haze.renderOrder = 1;
      this.scene.add(haze);
      this.weather = {
        grid,
        layer,
        hPa,
        slab: haze,
        lines: this.addLines(streaks ? streakDarts(streaks.count) : this.motes(grid, layer, area, colors.dark)),
        streaks,
        drawnAt: null,
      };
      this.blow(0);
      return;
    }
    const r = area.radiusKm;
    const y = this.weatherHeight(layer, hPa);
    // The slab: a square over the grid, each vertex's colour and opacity from the layer's value there.
    const reach = Math.max(r, ((grid.north - grid.south) * 111.2) / 2);
    const slab = new THREE.PlaneGeometry(reach * 2, reach * 2, WEATHER_MESH, WEATHER_MESH).rotateX(-Math.PI / 2).translate(0, y, 0);
    const positions = slab.getAttribute("position");
    const colours = new Float32Array(positions.count * 4);
    // The values at the vertices, row by row from the north-west (PlaneGeometry's order once turned flat), for isobars.
    const values = new Float32Array(positions.count).fill(Number.NaN);
    for (let i = 0; i < positions.count; i++) {
      const x = positions.getX(i);
      const z = positions.getZ(i);
      const value = layerValue(grid, layer, hPa, groundLatLon(area, x, z));
      if (value === null) continue;
      const edge = layerEdge(Math.hypot(x, z), r);
      if (edge > 0.5) values[i] = value;
      const c = layerColor(layer, value, hPa, colors.dark);
      if (!c) continue;
      this.color.setRGB(c.r / 255, c.g / 255, c.b / 255, THREE.SRGBColorSpace);
      colours.set([this.color.r, this.color.g, this.color.b, c.a * edge], i * 4);
    }
    slab.setAttribute("color", new THREE.Float32BufferAttribute(colours, 4));
    const slabMesh = new THREE.Mesh(slab, weatherMaterial());
    slabMesh.renderOrder = 1;
    this.scene.add(slabMesh);
    let lines: THREE.LineSegments | null = null;
    let streaks: WindStreaks | null = null;
    if (layer === "winds") {
      streaks = new WindStreaks(grid, hPa, area);
      lines = streakLines(streaks.count);
    } else if (layer === "pressure") {
      // Isobars across the vertices' values, from their columns and rows back to km.
      const side = WEATHER_MESH + 1;
      const km = (v: number) => -reach + (v * 2 * reach) / WEATHER_MESH;
      const points = contours(values, side, side, ISOBAR_STEP).flatMap((c) => [
        new THREE.Vector3(km(c.x1), y + r * 0.001, km(c.y1)),
        new THREE.Vector3(km(c.x2), y + r * 0.001, km(c.y2)),
      ]);
      lines = new THREE.LineSegments(
        new THREE.BufferGeometry().setFromPoints(points),
        new THREE.LineBasicMaterial({ color: colors.text, transparent: true, opacity: ISOBAR_ALPHA, depthWrite: false }),
      );
    }
    if (lines) this.addLines(lines);
    this.weather = { grid, layer, hPa, slab: slabMesh, lines, streaks, drawnAt: null };
    this.blow(0);
  }

  /** Puts a layer's lines in the scene, over its slab. */
  private addLines<T extends THREE.LineSegments | THREE.Mesh | THREE.Points>(lines: T): T {
    lines.frustumCulled = false;
    lines.renderOrder = 2;
    this.scene.add(lines);
    return lines;
  }

  /**
   * A layer between the levels as one body of air: HAZE_SLABS slabs, lowest first (the camera is above them,
   * so each is drawn over the ones under it), coloured by the layer's value at their height and place
   * (hazeColor()), and faded out at the circle's edge like any layer.
   */
  private hazeGeometry(grid: WeatherGrid, layer: LayerId, area: SceneArea, dark: boolean): THREE.BufferGeometry {
    const reach = area.radiusKm * EDGE.out;
    const depth = HAZE[layer]?.depth ?? HAZE_SLABS;
    const [low, high] = [WEATHER_LEVELS[0]!.altitudeM, WEATHER_LEVELS.at(-1)!.altitudeM];
    const slabs = Array.from({ length: HAZE_SLABS }, (_, n) => {
      const altitude = low + ((high - low) * n) / (HAZE_SLABS - 1);
      const slab = new THREE.PlaneGeometry(reach * 2, reach * 2, HAZE_MESH, HAZE_MESH)
        .rotateX(-Math.PI / 2)
        .translate(0, sceneHeight(altitude, area.exaggeration), 0);
      const positions = slab.getAttribute("position");
      const colours = new Float32Array(positions.count * 4);
      for (let i = 0; i < positions.count; i++) {
        const x = positions.getX(i);
        const z = positions.getZ(i);
        const edge = layerEdge(Math.hypot(x, z), area.radiusKm);
        const value = edge > 0 ? layerValueAt(grid, layer, altitude, groundLatLon(area, x, z)) : null;
        if (value === null) continue;
        const c = hazeColor(layer, value, altitude, dark);
        this.color.setRGB(c.r / 255, c.g / 255, c.b / 255, THREE.SRGBColorSpace);
        colours.set([this.color.r, this.color.g, this.color.b, 1 - (1 - c.a * edge) ** (1 / depth)], i * 4);
      }
      slab.setAttribute("color", new THREE.Float32BufferAttribute(colours, 4));
      // Only the triangles with some colour: the clear ones would cost as much to draw.
      const corners = slab.index!.array;
      const seen: number[] = [];
      for (let t = 0; t < corners.length; t += 3) {
        const [a, b, c] = [corners[t]!, corners[t + 1]!, corners[t + 2]!];
        if (colours[a * 4 + 3]! + colours[b * 4 + 3]! + colours[c * 4 + 3]! > 0) seen.push(a, b, c);
      }
      slab.setIndex(seen);
      return slab;
    });
    const haze = mergeGeometries(slabs)!;
    for (const slab of slabs) slab.dispose();
    return haze;
  }

  /** A layer's marks at every height (scatterMotes()), sized in draw(): they don't move, so they need no frames of their own. */
  private motes(grid: WeatherGrid, layer: LayerId, area: SceneArea, dark: boolean): THREE.Points {
    const motes = scatterMotes(grid, layer, area, dark);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(
        motes.flatMap((m) => [m.x, sceneHeight(m.altitude, area.exaggeration), m.z]),
        3,
      ),
    );
    const colours = motes.flatMap((m) => {
      const { r, g, b } = this.color.setRGB(m.r / 255, m.g / 255, m.b / 255, THREE.SRGBColorSpace);
      return [r, g, b, m.a];
    });
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 4));
    return new THREE.Points(
      geometry,
      new THREE.PointsMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        sizeAttenuation: false,
        map: MOTES[layer]?.soft ? (this.puff ??= moteTexture(0)) : (this.speck ??= moteTexture(0.7)),
      }),
    );
  }

  /** Moves the streaks on by `dt` seconds with the wind where each is, and lays out their lines: brightest at the head, gone at the tail. At every height they're darts turned to face the camera, so laid out again whenever it moves, in a view of `size` px. */
  private blow(dt: number, size = { width: 1, height: 1 }): void {
    const weather = this.weather;
    const { area, colors } = this;
    if (!weather?.streaks || !weather.lines || !area || !colors) return;
    if (dt > 0) weather.streaks.step(dt);
    if (weather.hPa === null) {
      this.layDarts(weather.streaks, weather.lines.geometry, area, colors.dark, size);
      return;
    }
    const lift = area.radiusKm * 0.002;
    const y = this.weatherHeight(weather.layer, weather.hPa) + lift;
    const ink = this.color.set(colors.text);
    const positions = weather.lines.geometry.getAttribute("position") as THREE.BufferAttribute;
    const colours = weather.lines.geometry.getAttribute("color") as THREE.BufferAttribute;
    const { count, x, z, vx, vz, alpha } = weather.streaks;
    for (let i = 0; i < count; i++) {
      positions.setXYZ(i * 2, x[i]!, y, z[i]!);
      positions.setXYZ(i * 2 + 1, x[i]! - vx[i]! * STREAK_TAIL, y, z[i]! - vz[i]! * STREAK_TAIL);
      colours.setXYZW(i * 2, ink.r, ink.g, ink.b, alpha[i]!);
      colours.setXYZW(i * 2 + 1, ink.r, ink.g, ink.b, 0);
    }
    positions.needsUpdate = true;
    colours.needsUpdate = true;
  }

  /** Lays out the streaks at every height, a triangle each: two corners at the head, across the view, and the tail's point. */
  private layDarts(streaks: WindStreaks, geometry: THREE.BufferGeometry, area: SceneArea, dark: boolean, size: { width: number; height: number }): void {
    const positions = geometry.getAttribute("position") as THREE.BufferAttribute;
    const colours = geometry.getAttribute("color") as THREE.BufferAttribute;
    const { count, x, z, altitude, vx, vz, speed, alpha } = streaks;
    const eye = this.camera.position;
    // Half a dart's width in km, for each km from the camera.
    const wide = Math.min(DART.max, Math.max(DART.min, size.width / DART.per));
    const half = (wide / 2) * ((2 * Math.tan((CAMERA_FOV * Math.PI) / 360)) / size.height);
    for (let i = 0; i < count; i++) {
      const [px, py, pz] = [x[i]!, sceneHeight(altitude[i]!, area.exaggeration), z[i]!];
      const [ex, ey, ez] = [eye.x - px, eye.y - py, eye.z - pz];
      // Across both the way it blows (level) and the way to the camera.
      const [sx, sy, sz] = [-vz[i]! * ey, vz[i]! * ex - vx[i]! * ez, vx[i]! * ey];
      const k = (half * Math.hypot(ex, ey, ez)) / (Math.hypot(sx, sy, sz) || 1);
      positions.setXYZ(i * 3, px + sx * k, py + sy * k, pz + sz * k);
      positions.setXYZ(i * 3 + 1, px - sx * k, py - sy * k, pz - sz * k);
      positions.setXYZ(i * 3 + 2, px - vx[i]! * DART.tail, py, pz - vz[i]! * DART.tail);
      const c = layerColor("winds", speed[i]!, 0, dark)!;
      const { r, g, b } = this.color.setRGB(c.r / 255, c.g / 255, c.b / 255, THREE.SRGBColorSpace);
      const fast = layerShare("winds", speed[i]!, 0)!;
      const a = alpha[i]! * (VOLUME_ALPHA.calm + (VOLUME_ALPHA.fast - VOLUME_ALPHA.calm) * fast) * layerEdge(Math.hypot(px, pz), area.radiusKm);
      colours.setXYZW(i * 3, r, g, b, a);
      colours.setXYZW(i * 3 + 1, r, g, b, a);
      colours.setXYZW(i * 3 + 2, r, g, b, 0);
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
      // Turned to its heading, then pitched, then banked about its own nose (YXZ).
      const tilt = attitude(p);
      o.rotation.set(tilt.pitch, headingRotation(p.heading), tilt.roll, "YXZ");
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
      o.rotation.set(0, 0, 0, "XYZ");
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
    const distance = drawnDistance(orbit, width, height);
    // The camera orbits the open aircraft, so it stays in the middle as it flies, or else the centre,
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
    // Moved over the ground by a pan (panOrbit()), at once: it follows the pointer, not the glide.
    const target = this.target.clone();
    target.x += orbit.pan?.x ?? 0;
    target.z += orbit.pan?.z ?? 0;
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
    this.beyond.set(this.worldMap?.sea ?? colors.bg);
    this.sky.update(area, camera, this.beyond, colors.dark, s);
    // The winds' streaks move on by the time since the last frame (none with reduced motion; a long pause doesn't make them jump).
    if (this.weather) {
      const now = performance.now();
      const dt = this.blowing && this.weather.drawnAt !== null ? Math.min(0.1, (now - this.weather.drawnAt) / 1000) : 0;
      if (dt > 0 || this.weather.hPa === null) this.blow(dt, { width, height });
      this.weather.drawnAt = now;
      // The motes' size, in the canvas's own pixels: smaller in a narrow view, as the streaks are; puffs grow as the camera nears, so a cloud stays filled in.
      const { lines, layer } = this.weather;
      const look = MOTES[layer];
      if (look && lines instanceof THREE.Points) {
        const near = look.soft ? Math.min(PUFF_GROWTH, Math.max(1, HOME_ORBIT.distance / distance)) : 1;
        (lines.material as THREE.PointsMaterial).size = look.px * s * near * Math.min(1, Math.max(0.6, width / MOTE_FULL_WIDTH));
      }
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
    let scaleInside = false;
    for (let ft = SCALE_STEP_FT; ft <= SCALE_TOP_FT; ft += SCALE_STEP_FT) {
      const p = toScreen(-r * 1.04, feetHeight(ft, area.exaggeration), 0);
      if (!p) continue;
      const label = `${(ft / 1000).toLocaleString("en")}k ft`;
      if (p.x - 2 - ctx.measureText(label).width >= 2) text(label, p.x - 2, p.y, colors.muted, "right");
      else {
        scaleInside = true;
        text(label, p.x + 4, p.y, colors.muted);
      }
    }
    // A layer's level, on the scale's far side ("FL340 winds").
    const shownLayer = this.weather && layerInfo(this.weather.layer);
    const levelShown = this.weather?.hPa ?? null;
    const windLevel = shownLayer?.byLevel && levelShown !== null ? levelOf(levelShown) : undefined;
    if (windLevel) {
      const p = toScreen(-r * 0.96, sceneHeight(windLevel.altitudeM, area.exaggeration), 0);
      if (p) {
        ctx.font = `600 ${LABEL_FONT}`;
        text(`FL${windLevel.flightLevel} ${shownLayer!.name.toLowerCase()}`, p.x + 2, p.y, colors.text);
        ctx.font = LABEL_FONT;
      }
    }

    // A layer at every height: each level's name, from the highest down, unless it would run into
    // the last. None where the scale's own labels are on that side.
    if (shownLayer && levelShown === null && !scaleInside) {
      let last = -Infinity;
      for (const level of [...WEATHER_LEVELS].reverse()) {
        const p = toScreen(-r * 0.96, sceneHeight(level.altitudeM, area.exaggeration), 0);
        if (!p || p.y - last < LEVEL_LABEL_ROOM) continue;
        last = p.y;
        text(`FL${level.flightLevel}`, p.x + 2, p.y, colors.text);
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
    this.setWeather(null, null, 0);
    this.sky.dispose();
    this.puff?.dispose();
    this.speck?.dispose();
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

/** What a weather layer's slab, haze and darts are drawn with: their vertices' colours, over what's under them. */
const weatherMaterial = () => new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide });

/** A round white mote on nothing, solid out to `solid` of its radius, then fading to its edge: its colour is each point's own. */
function moteTexture(solid: number): THREE.Texture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const fade = ctx.createRadialGradient(32, 32, 32 * solid, 32, 32, 32);
    // Eased at both ends, so a puff has no visible rim.
    for (const [at, a] of [
      [0, 1],
      [0.25, 0.84],
      [0.5, 0.5],
      [0.75, 0.16],
      [1, 0],
    ] as const)
      fade.addColorStop(at, `rgba(255, 255, 255, ${a})`);
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, 64, 64);
  }
  return new THREE.CanvasTexture(canvas);
}

/** Room for `count` streaks at every height, a triangle each, laid out by FlightScene.layDarts(). */
function streakDarts(count: number): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 9), 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(count * 12), 4));
  return new THREE.Mesh(geometry, weatherMaterial());
}

/** Room for `count` streaks at one height, a line each, laid out by FlightScene.blow(). */
function streakLines(count: number): THREE.LineSegments {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 6), 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(count * 8), 4));
  return new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
}

const sameArea = (a: SceneArea, b: SceneArea) => a.lat === b.lat && a.lon === b.lon && a.radiusKm === b.radiusKm && a.exaggeration === b.exaggeration;

function disposeGroup(group: THREE.Group): void {
  group.traverse((o) => {
    const object = o as THREE.Mesh;
    object.geometry?.dispose();
    if (object.material) for (const m of [object.material].flat()) m.dispose();
  });
}
