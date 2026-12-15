// Writes the 3D model library, public/models/<id>.glb: one glTF 2.0 binary file for each model in
// MODEL_ASSETS (src/shared/modelLibrary.ts), built with three.js's geometries. Each file holds one
// mesh (positions, normals and indices) and one material in the model's colour and finish, centred
// and scaled to fit a sphere of radius 1.5, upright (y up). Run with `npm run model-assets` after
// adding or changing a model; the files are committed. `--check` only says whether they're current.
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { MODEL_ASSETS } from "../src/shared/modelLibrary.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "public", "models");
/** The radius each model is scaled to fit. */
const RADIUS = 1.5;

/** A turned (lathe) shape from a profile of [radius, height] points, bottom to top, smoothed with a spline. */
function turned(profile, segments = 64) {
  const curve = new THREE.SplineCurve(profile.map(([r, y]) => new THREE.Vector2(r, y)));
  return new THREE.LatheGeometry(curve.getPoints(48), segments);
}

/** A flat outline (a THREE.Shape) given depth, with rounded edges. */
function extruded(shape, depth, bevel = 0.08, curveSegments = 24) {
  const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments });
  geometry.translate(0, 0, -depth / 2);
  return geometry;
}

/** A curve from a function of t in [0, 1], for tubes. */
function curve(fn) {
  const c = new THREE.Curve();
  c.getPoint = (t, target = new THREE.Vector3()) => target.copy(fn(t));
  return c;
}

/** A (p, q) torus knot's curve: it winds p times around the axis and q times through the hole. */
const knot = (p, q, R = 1, r = 0.42) =>
  curve((t) => {
    const a = t * Math.PI * 2;
    const k = R + r * Math.cos(q * a);
    return new THREE.Vector3(k * Math.cos(p * a), k * Math.sin(p * a), r * Math.sin(q * a));
  });

/** A surface from a function of (u, v) in [0, 1]², as an indexed grid. */
function parametric(fn, slices = 128, stacks = 64) {
  const positions = [];
  const indices = [];
  const p = new THREE.Vector3();
  for (let j = 0; j <= stacks; j++) {
    for (let i = 0; i <= slices; i++) {
      fn(i / slices, j / stacks, p);
      positions.push(p.x, p.y, p.z);
    }
  }
  const row = slices + 1;
  for (let j = 0; j < stacks; j++) {
    for (let i = 0; i < slices; i++) {
      const a = j * row + i;
      const b = a + row;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  return geometry;
}

/** Several geometries as one: positions and normals, indexed. */
function merged(parts) {
  const positions = [];
  const normals = [];
  const indices = [];
  for (const part of parts) {
    const g = part;
    if (!g.getAttribute("normal")) g.computeVertexNormals();
    const offset = positions.length / 3;
    positions.push(...g.getAttribute("position").array);
    normals.push(...g.getAttribute("normal").array);
    if (g.index) for (const i of g.index.array) indices.push(i + offset);
    else for (let i = 0; i < g.getAttribute("position").count; i++) indices.push(i + offset);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  return geometry;
}

/** A star's or gear's outline: `points` tips alternating between two radii. */
function starShape(points, outer, inner) {
  const shape = new THREE.Shape();
  for (let i = 0; i < points * 2; i++) {
    const a = (i / (points * 2)) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 === 0 ? outer : inner;
    if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  shape.closePath();
  return shape;
}

/** Makes a sphere lumpy with a few waves, deterministically. */
function lumpy(geometry, waves) {
  const pos = geometry.getAttribute("position");
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = v.clone().normalize();
    let k = 1;
    for (const [ax, ay, az, f, amp] of waves) k += amp * Math.sin(f * (n.x * ax + n.y * ay + n.z * az));
    v.multiplyScalar(k);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

const BUILDERS = {
  cube: () => new THREE.BoxGeometry(1.5, 1.5, 1.5),
  "rounded-cube": () => {
    // A sphere pushed towards a cube: each point's distance follows a superellipsoid.
    const g = new THREE.SphereGeometry(1, 64, 48);
    const pos = g.getAttribute("position");
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const e = 8;
      const d = (Math.abs(v.x) ** e + Math.abs(v.y) ** e + Math.abs(v.z) ** e) ** (1 / e);
      v.divideScalar(d);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    return g;
  },
  sphere: () => new THREE.SphereGeometry(1.25, 64, 32),
  hemisphere: () => {
    const dome = new THREE.SphereGeometry(1.2, 64, 24, 0, Math.PI * 2, 0, Math.PI / 2);
    const base = new THREE.CircleGeometry(1.2, 64).rotateX(Math.PI / 2);
    return merged([dome, base]);
  },
  cone: () => new THREE.ConeGeometry(1.05, 2, 64),
  cylinder: () => new THREE.CylinderGeometry(0.85, 0.85, 1.9, 64),
  capsule: () => new THREE.CapsuleGeometry(0.6, 1.3, 16, 48),
  torus: () => new THREE.TorusGeometry(0.95, 0.38, 32, 96),
  pipe: () => {
    const ring = new THREE.Shape();
    ring.absarc(0, 0, 0.9, 0, Math.PI * 2, false);
    const hole = new THREE.Path();
    hole.absarc(0, 0, 0.6, 0, Math.PI * 2, true);
    ring.holes.push(hole);
    return extruded(ring, 1.8, 0.04, 48).rotateX(Math.PI / 2);
  },
  pyramid: () => new THREE.ConeGeometry(1.2, 1.7, 4, 1).rotateY(Math.PI / 4),
  "triangular-prism": () => new THREE.CylinderGeometry(1, 1, 1.6, 3, 1).rotateZ(Math.PI / 2),
  "hexagonal-prism": () => new THREE.CylinderGeometry(0.75, 0.75, 2, 6, 1),
  tetrahedron: () => new THREE.TetrahedronGeometry(1.4, 0),
  octahedron: () => new THREE.OctahedronGeometry(1.35, 0),
  dodecahedron: () => new THREE.DodecahedronGeometry(1.3, 0),
  icosahedron: () => new THREE.IcosahedronGeometry(1.3, 0),
  geodesic: () => new THREE.IcosahedronGeometry(1.3, 2),
  gem: () =>
    // A brilliant cut: a flat table, a crown and a deep pavilion, in eight facets around.
    new THREE.LatheGeometry(
      [
        [0, -1.1],
        [1.1, 0.15],
        [1.1, 0.3],
        [0.6, 0.75],
        [0, 0.75],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
      8,
    ),
  "crystal-cluster": () => {
    const crystal = (h, r, tiltX, tiltZ, x, z) => {
      const shaft = new THREE.CylinderGeometry(r, r, h, 6, 1).translate(0, h / 2, 0);
      const tip = new THREE.ConeGeometry(r, r * 1.6, 6, 1).translate(0, h + r * 0.8, 0);
      return [shaft, tip].map((g) => g.rotateX(tiltX).rotateZ(tiltZ).translate(x, -0.9, z));
    };
    const base = new THREE.IcosahedronGeometry(0.75, 1).scale(1.3, 0.45, 1.1).translate(0, -0.95, 0);
    return merged([
      base,
      ...crystal(1.7, 0.28, 0, 0, 0, 0),
      ...crystal(1.2, 0.22, 0.35, 0.3, 0.35, 0.2),
      ...crystal(1.1, 0.2, -0.3, -0.45, -0.4, -0.1),
      ...crystal(0.8, 0.17, 0.5, -0.2, -0.15, 0.45),
      ...crystal(0.9, 0.18, -0.55, 0.5, 0.3, -0.4),
    ]);
  },
  stellated: () => {
    // An icosahedron with a pyramid raised on each face.
    const ico = new THREE.IcosahedronGeometry(1, 0).toNonIndexed();
    const pos = ico.getAttribute("position");
    const out = [];
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    for (let i = 0; i < pos.count; i += 3) {
      a.fromBufferAttribute(pos, i);
      b.fromBufferAttribute(pos, i + 1);
      c.fromBufferAttribute(pos, i + 2);
      const tip = a.clone().add(b).add(c).divideScalar(3).normalize().multiplyScalar(1.75);
      for (const [p, q] of [
        [a, b],
        [b, c],
        [c, a],
      ])
        out.push(p.x, p.y, p.z, q.x, q.y, q.z, tip.x, tip.y, tip.z);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(out, 3));
    return g;
  },
  "torus-knot": () => new THREE.TorusKnotGeometry(0.9, 0.3, 160, 24),
  trefoil: () => new THREE.TubeGeometry(knot(2, 3), 240, 0.24, 20, true),
  cinquefoil: () => new THREE.TubeGeometry(knot(2, 5, 1, 0.38), 320, 0.18, 16, true),
  mobius: () => {
    const width = 0.55;
    const g = parametric(
      (u, v, p) => {
        const a = u * Math.PI * 2;
        const s = (v - 0.5) * 2 * width;
        const k = 1 + s * Math.cos(a / 2);
        p.set(k * Math.cos(a), k * Math.sin(a), s * Math.sin(a / 2));
      },
      160,
      12,
    );
    return g;
  },
  spring: () =>
    new THREE.TubeGeometry(
      curve((t) => {
        const a = t * Math.PI * 2 * 6;
        return new THREE.Vector3(Math.cos(a) * 0.8, (t - 0.5) * 2.6, Math.sin(a) * 0.8);
      }),
      480,
      0.12,
      12,
      false,
    ),
  "double-helix": () => {
    const turns = 2;
    const strand = (phase) =>
      new THREE.TubeGeometry(
        curve((t) => {
          const a = t * Math.PI * 2 * turns + phase;
          return new THREE.Vector3(Math.cos(a) * 0.7, (t - 0.5) * 2.8, Math.sin(a) * 0.7);
        }),
        200,
        0.1,
        10,
        false,
      );
    const rungs = [];
    for (let i = 1; i < 18; i++) {
      const t = i / 18;
      const a = t * Math.PI * 2 * turns;
      const from = new THREE.Vector3(Math.cos(a) * 0.7, (t - 0.5) * 2.8, Math.sin(a) * 0.7);
      const to = new THREE.Vector3(Math.cos(a + Math.PI) * 0.7, (t - 0.5) * 2.8, Math.sin(a + Math.PI) * 0.7);
      const rung = new THREE.CylinderGeometry(0.05, 0.05, from.distanceTo(to), 8);
      rung
        .rotateZ(Math.PI / 2)
        .rotateY(-a)
        .translate(0, (t - 0.5) * 2.8, 0);
      rungs.push(rung);
    }
    return merged([strand(0), strand(Math.PI), ...rungs]);
  },
  "twisted-column": () => {
    const g = new THREE.BoxGeometry(0.9, 2.6, 0.9, 1, 80, 1);
    const pos = g.getAttribute("position");
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const a = ((v.y + 1.3) / 2.6) * Math.PI;
      v.set(v.x * Math.cos(a) - v.z * Math.sin(a), v.y, v.x * Math.sin(a) + v.z * Math.cos(a));
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    return g;
  },
  "klein-bottle": () =>
    // The "figure 8" immersion, which doesn't cross itself along a line as the bottle shape does.
    parametric(
      (u, v, p) => {
        const a = u * Math.PI * 2;
        const b = v * Math.PI * 2;
        const r = 1;
        const w = r + Math.cos(a / 2) * Math.sin(b) - Math.sin(a / 2) * Math.sin(2 * b);
        p.set(w * Math.cos(a), w * Math.sin(a), Math.sin(a / 2) * Math.sin(b) + Math.cos(a / 2) * Math.sin(2 * b));
      },
      120,
      60,
    ),
  gear: () => {
    const teeth = 12;
    const shape = new THREE.Shape();
    const steps = teeth * 4;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const r = i % 4 === 1 || i % 4 === 2 ? 1.3 : 1.05;
      if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    const hole = new THREE.Path();
    hole.absarc(0, 0, 0.35, 0, Math.PI * 2, true);
    shape.holes.push(hole);
    return extruded(shape, 0.45, 0.05, 12);
  },
  star: () => extruded(starShape(5, 1.3, 0.55), 0.45, 0.12),
  heart: () => {
    const s = new THREE.Shape();
    s.moveTo(0, -1.05);
    s.bezierCurveTo(-0.3, -0.75, -1.3, -0.2, -1.3, 0.35);
    s.bezierCurveTo(-1.3, 0.95, -0.55, 1.15, 0, 0.6);
    s.bezierCurveTo(0.55, 1.15, 1.3, 0.95, 1.3, 0.35);
    s.bezierCurveTo(1.3, -0.2, 0.3, -0.75, 0, -1.05);
    return extruded(s, 0.5, 0.22, 20);
  },
  arrow: () => {
    const s = new THREE.Shape();
    for (const [x, y] of [
      [-0.35, -1.3],
      [0.35, -1.3],
      [0.35, 0.1],
      [0.9, 0.1],
      [0, 1.3],
      [-0.9, 0.1],
      [-0.35, 0.1],
    ])
      s.lineTo(x, y);
    s.closePath();
    return extruded(s, 0.4, 0.06);
  },
  "chess-pawn": () =>
    merged([
      turned([
        [0, 0],
        [0.75, 0],
        [0.75, 0.15],
        [0.6, 0.25],
        [0.62, 0.35],
        [0.38, 0.5],
        [0.24, 1.2],
        [0.42, 1.3],
        [0.42, 1.36],
        [0.2, 1.42],
        [0, 1.42],
      ]),
      new THREE.SphereGeometry(0.38, 48, 24).translate(0, 1.72, 0),
    ]),
  "tall-vase": () =>
    turned([
      [0, 0],
      [0.55, 0],
      [0.62, 0.15],
      [0.75, 0.7],
      [0.6, 1.5],
      [0.32, 2.1],
      [0.36, 2.4],
      [0.3, 2.4],
    ]),
  "round-vase": () =>
    turned([
      [0, 0],
      [0.5, 0],
      [0.95, 0.5],
      [1.05, 0.95],
      [0.8, 1.55],
      [0.38, 1.85],
      [0.42, 2.05],
      [0.36, 2.05],
    ]),
  bowl: () =>
    turned([
      [0, 0],
      [0.55, 0],
      [0.6, 0.08],
      [1.05, 0.5],
      [1.35, 1.05],
      [1.3, 1.05],
      [0.98, 0.55],
      [0, 0.2],
    ]),
  "ringed-planet": () => {
    const ring = new THREE.RingGeometry(1.05, 1.75, 128, 2).rotateX(-Math.PI / 2);
    // Both sides of the ring: a glTF material is one-sided unless doubleSided, and the planet isn't.
    const under = new THREE.RingGeometry(1.05, 1.75, 128, 2).rotateX(Math.PI / 2);
    return merged([new THREE.SphereGeometry(0.8, 64, 32), ring, under])
      .rotateZ(0.35)
      .rotateX(0.2);
  },
  seashell: () =>
    // A spiral shell: a tube whose distance from the axis, thickness and drop all grow by the same
    // factor each turn, so each whorl sits just below the last, from the tip at the top.
    parametric(
      (u0, v0, p) => {
        const u = u0 * Math.PI * 2 * 3.5;
        const v = v0 * Math.PI * 2;
        const R = Math.exp(0.12 * u);
        const t = 0.62 * R;
        p.set((R + t * Math.cos(v)) * Math.cos(u), -1.45 * R + t * Math.sin(v), (R + t * Math.cos(v)) * Math.sin(u));
      },
      280,
      40,
    ),
  mushroom: () =>
    merged([
      turned([
        [0, 0],
        [0.32, 0],
        [0.28, 0.4],
        [0.25, 0.9],
        [0.3, 1.1],
        [0, 1.1],
      ]),
      turned([
        [0, 0.95],
        [0.6, 0.98],
        [1.2, 1.05],
        [1.3, 1.25],
        [1.1, 1.65],
        [0.6, 1.95],
        [0, 2.02],
      ]),
    ]),
  ripple: () =>
    parametric(
      (u, v, p) => {
        const r = u * 1.5;
        const a = v * Math.PI * 2;
        p.set(r * Math.cos(a), (0.22 * Math.cos(r * 9)) / (1 + r * 1.5), r * Math.sin(a));
      },
      64,
      96,
    ),
  blob: () =>
    // Shared corners first, so the lumps shade smoothly.
    lumpy(mergeVertices(new THREE.IcosahedronGeometry(1.1, 12).deleteAttribute("normal").deleteAttribute("uv")), [
      [1, 0.3, 0, 3, 0.12],
      [0, 1, 0.4, 4, 0.08],
      [0.5, 0, 1, 5, 0.06],
      [0.7, -0.7, 0.2, 2, 0.1],
    ]),
  egg: () =>
    turned(
      Array.from({ length: 33 }, (_, i) => {
        const t = (i / 32) * Math.PI;
        return [Math.sin(t) * 0.9 * (1 - 0.18 * Math.cos(t)), -Math.cos(t) * 1.3];
      }),
    ),
};

/** Faceted models show their faces: each face gets its own corners, so its normal is flat. */
const FLAT = new Set(MODEL_ASSETS.filter((a) => a.finish === "faceted").map((a) => a.id));
/** Open surfaces (a Möbius strip, a bowl) are seen from both sides. */
const DOUBLE_SIDED = new Set(["mobius", "bowl", "klein-bottle", "ripple", "seashell", "ringed-planet", "hemisphere"]);

const FINISH_PBR = {
  glossy: { roughness: 0.25, metallic: 0.2 },
  matte: { roughness: 0.85, metallic: 0 },
  faceted: { roughness: 0.45, metallic: 0.05 },
  metal: { roughness: 0.3, metallic: 0.9 },
  glow: { roughness: 1, metallic: 0 },
};

/** The geometry ready to write: indexed (or flat), with normals, centred and scaled to fit RADIUS. */
function prepare(id, geometry) {
  let g = geometry;
  if (FLAT.has(id)) {
    g = g.index ? g.toNonIndexed() : g;
    g.deleteAttribute("normal");
    g.computeVertexNormals();
  } else {
    if (!g.getAttribute("normal")) g.computeVertexNormals();
    // Corners repeated with the same position and normal (an extrusion's) are kept once.
    if (!g.index) {
      g.deleteAttribute("uv");
      g = mergeVertices(g);
    }
  }
  g.computeBoundingBox();
  const center = g.boundingBox.getCenter(new THREE.Vector3());
  g.translate(-center.x, -center.y, -center.z);
  g.computeBoundingSphere();
  const s = RADIUS / g.boundingSphere.radius;
  g.scale(s, s, s);
  return g;
}

const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** A glTF 2.0 binary (.glb) of one mesh with positions, normals and indices, and one material. */
export function toGlb(name, geometry, color, finish, doubleSided) {
  const position = geometry.getAttribute("position").array;
  const normal = geometry.getAttribute("normal").array;
  const count = position.length / 3;
  const index = geometry.index ? Array.from(geometry.index.array) : Array.from({ length: count }, (_, i) => i);
  const indices = count > 65535 ? new Uint32Array(index) : new Uint16Array(index);
  const pad4 = (n) => Math.ceil(n / 4) * 4;

  const positions = Float32Array.from(position);
  const normals = Float32Array.from(normal);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], positions[i * 3 + k]);
      max[k] = Math.max(max[k], positions[i * 3 + k]);
    }
  }
  const views = [positions, normals, indices];
  const offsets = [];
  let length = 0;
  for (const view of views) {
    offsets.push(length);
    length += pad4(view.byteLength);
  }
  const bin = Buffer.alloc(length);
  views.forEach((view, i) => Buffer.from(view.buffer, view.byteOffset, view.byteLength).copy(bin, offsets[i]));

  const rgb = new THREE.Color(color);
  const pbr = FINISH_PBR[finish];
  const gltf = {
    asset: { version: "2.0", generator: "Canvas Comments model library (scripts/model-assets.mjs)" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name }],
    meshes: [{ name, primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0, mode: 4 }] }],
    materials: [
      {
        name: finish,
        pbrMetallicRoughness: {
          baseColorFactor: [srgbToLinear(rgb.r), srgbToLinear(rgb.g), srgbToLinear(rgb.b), 1].map((c) => Math.round(c * 10000) / 10000),
          metallicFactor: pbr.metallic,
          roughnessFactor: pbr.roughness,
        },
        ...(finish === "glow" ? { emissiveFactor: [rgb.r, rgb.g, rgb.b].map((c) => Math.round(c * 10000) / 10000) } : {}),
        ...(doubleSided ? { doubleSided: true } : {}),
      },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count, type: "VEC3", min, max },
      { bufferView: 1, componentType: 5126, count, type: "VEC3" },
      { bufferView: 2, componentType: indices instanceof Uint32Array ? 5125 : 5123, count: indices.length, type: "SCALAR" },
    ],
    bufferViews: views.map((view, i) => ({ buffer: 0, byteOffset: offsets[i], byteLength: view.byteLength, target: i < 2 ? 34962 : 34963 })),
    buffers: [{ byteLength: length }],
  };
  let json = Buffer.from(JSON.stringify(gltf));
  json = Buffer.concat([json, Buffer.alloc(pad4(json.length) - json.length, 0x20)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // "glTF"
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + json.length + 8 + bin.length, 8);
  const chunk = (type, data) => {
    const head = Buffer.alloc(8);
    head.writeUInt32LE(data.length, 0);
    head.writeUInt32LE(type, 4);
    return Buffer.concat([head, data]);
  };
  return Buffer.concat([header, chunk(0x4e4f534a, json), chunk(0x004e4942, bin)]);
}

async function main() {
  const check = process.argv.includes("--check");
  const missing = MODEL_ASSETS.filter((a) => !BUILDERS[a.id]).map((a) => a.id);
  if (missing.length) throw new Error(`No builder for ${missing.join(", ")}`);
  await mkdir(OUT, { recursive: true });
  const stale = [];
  let bytes = 0;
  for (const a of MODEL_ASSETS) {
    const geometry = prepare(a.id, BUILDERS[a.id]());
    const glb = toGlb(a.name, geometry, a.color, a.finish, DOUBLE_SIDED.has(a.id));
    bytes += glb.length;
    const file = path.join(OUT, `${a.id}.glb`);
    const old = await readFile(file).catch(() => null);
    if (old && old.equals(glb)) continue;
    stale.push(a.id);
    if (!check) await writeFile(file, glb);
  }
  // Files for models no longer in the library.
  const ids = new Set(MODEL_ASSETS.map((a) => `${a.id}.glb`));
  for (const name of await readdir(OUT)) {
    if (name.endsWith(".glb") && !ids.has(name)) {
      stale.push(name);
      if (!check) await rm(path.join(OUT, name));
    }
  }
  if (check) {
    if (stale.length) {
      console.error(`Out of date: ${stale.join(", ")}. Run npm run model-assets.`);
      process.exit(1);
    }
    console.log(`All ${MODEL_ASSETS.length} models are current.`);
  } else {
    console.log(`Wrote ${stale.length} of ${MODEL_ASSETS.length} models to public/models/ (${(bytes / 1024 / 1024).toFixed(1)} MB in all).`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
