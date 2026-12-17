// Writes the 3D model library, public/models/<id>.glb: one glTF 2.0 binary file for each model in
// MODEL_ASSETS (src/shared/modelLibrary.ts), built with three.js's geometries. Each file holds one
// mesh (positions, normals and indices) and one material in the model's colour and finish, centred
// and scaled to fit a sphere of radius 1.5, upright (y up). A model with parts (furniture) has one
// primitive per part instead, each with a material named by the part's id, in its default material. Run with `npm run model-assets` after
// adding or changing a model; the files are committed. `--check` only says whether they're current.
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { MODEL_ASSETS, modelMaterial } from "../src/shared/modelLibrary.ts";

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

// ---------- Furniture: each part a list of pieces. Front faces +z; sizes roughly in metres. ----------

/** A box with rounded edges, centred at (x, y, z). */
const rbox = (w, h, d, r, x = 0, y = 0, z = 0) =>
  new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001)).translate(x, y, z);

/** A round rod from one point to another, `r1` thick at the start and `r2` at the end. */
function rod(from, to, r1, r2 = r1, segments = 20) {
  const a = new THREE.Vector3(...from);
  const b = new THREE.Vector3(...to);
  const g = new THREE.CylinderGeometry(r2, r1, a.distanceTo(b), segments, 1);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
  return g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}

/** A turned shape from a profile of [radius, height] points, straight between them (no smoothing). */
const lathe = (profile, segments = 64) =>
  new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    segments,
  );

/** Four legs, one under each corner, `inset` in from a w × d footprint, tapering towards the floor. */
const fourLegs = (w, d, height, top, bottom, inset = 0.08) =>
  [-1, 1].flatMap((sx) =>
    [-1, 1].map((sz) => rod([sx * (w / 2 - inset), 0, sz * (d / 2 - inset)], [sx * (w / 2 - inset), height, sz * (d / 2 - inset)], bottom, top)),
  );

/** An upholstered seat, `width` wide, with arms, a back and `seats` cushions in a row: an armchair or a sofa. */
function upholstered(width, seats, legs) {
  const depth = 1.5;
  const arm = 0.26;
  const inner = width - arm * 2;
  const each = inner / seats;
  const base = 0.24;
  return {
    frame: [
      rbox(inner, 0.34, depth - 0.28, 0.05, 0, base + 0.17, 0.14),
      rbox(arm, 0.82, depth, 0.1, -(width - arm) / 2, base + 0.41, 0),
      rbox(arm, 0.82, depth, 0.1, (width - arm) / 2, base + 0.41, 0),
      rbox(width, 1.26, 0.28, 0.1, 0, base + 0.63, -(depth - 0.28) / 2),
    ],
    cushions: Array.from({ length: seats }, (_, i) => {
      const x = -inner / 2 + each * (i + 0.5);
      return [rbox(each - 0.02, 0.24, depth - 0.34, 0.09, x, base + 0.46, 0.15), rbox(each - 0.04, 0.72, 0.24, 0.1, x, base + 0.95, -0.42)];
    }).flat(),
    legs: legs(width, depth, base),
  };
}

const FURNITURE = {
  armchair: () => upholstered(1.6, 1, (w, d, h) => fourLegs(w, d, h, 0.05, 0.032, 0.12)),
  sofa: () =>
    upholstered(3, 3, (w, d, h) => [
      ...fourLegs(w, d, h, 0.03, 0.03, 0.14),
      rod([0, 0, d / 2 - 0.14], [0, h, d / 2 - 0.14], 0.03),
      rod([0, 0, -d / 2 + 0.14], [0, h, -d / 2 + 0.14], 0.03),
    ]),
  "dining-chair": () => {
    const s = 0.74;
    const post = (x) => rod([x, 0.74, -s / 2 + 0.04], [x, 1.62, -s / 2 - 0.06], 0.032, 0.028);
    return {
      legs: fourLegs(s, s, 0.7, 0.032, 0.024, 0.04),
      frame: [
        rbox(s, 0.08, s, 0.015, 0, 0.68, 0),
        post(-s / 2 + 0.04),
        post(s / 2 - 0.04),
        rbox(s - 0.02, 0.2, 0.05, 0.02, 0, 1.46, -s / 2 - 0.045),
        rbox(s - 0.06, 0.05, 0.035, 0.015, 0, 1.06, -s / 2 - 0.01),
      ],
      seat: [rbox(s - 0.02, 0.09, s - 0.04, 0.04, 0, 0.765, 0.01)],
    };
  },
  "bar-stool": () => {
    const top = 0.2;
    const foot = 0.38;
    const height = 1.42;
    const legs = [0, 1, 2, 3].map((i) => {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      return rod([Math.cos(a) * foot, 0, Math.sin(a) * foot], [Math.cos(a) * top, height, Math.sin(a) * top], 0.025, 0.025);
    });
    const ring = foot - ((foot - top) * 0.5) / height;
    return {
      seat: [
        lathe([
          [0, height],
          [0.38, height],
          [0.43, height + 0.03],
          [0.45, height + 0.08],
          [0.43, height + 0.13],
          [0.36, height + 0.155],
          [0, height + 0.16],
        ]),
      ],
      legs: [...legs, rod([0, height - 0.04, 0], [0, height, 0], 0.22, 0.22, 48)],
      footrest: [new THREE.TorusGeometry(ring, 0.022, 12, 64).rotateX(Math.PI / 2).translate(0, 0.5, 0)],
    };
  },
  "dining-table": () => ({
    top: [rbox(2.4, 0.06, 1.05, 0.02, 0, 0.75, 0), rbox(2.2, 0.08, 0.85, 0.01, 0, 0.68, 0)],
    legs: fourLegs(2.4, 1.05, 0.72, 0.04, 0.04, 0.17),
  }),
  "coffee-table": () => ({
    top: [
      lathe([
        [0, 0.43],
        [0.66, 0.43],
        [0.7, 0.45],
        [0.7, 0.47],
        [0.66, 0.49],
        [0, 0.49],
      ]),
    ],
    base: [
      lathe([
        [0, 0],
        [0.34, 0],
        [0.36, 0.02],
        [0.3, 0.05],
        [0.1, 0.1],
        [0.07, 0.2],
        [0.07, 0.34],
        [0.2, 0.42],
        [0.2, 0.43],
        [0, 0.43],
      ]),
    ],
  }),
  "floor-lamp": () => ({
    base: [
      lathe([
        [0, 0],
        [0.3, 0],
        [0.32, 0.02],
        [0.32, 0.05],
        [0.29, 0.07],
        [0, 0.07],
      ]),
    ],
    stand: [rod([0, 0.07, 0], [0, 2.7, 0], 0.022), rod([0, 2.64, 0], [0, 2.82, 0], 0.045, 0.04)],
    shade: [new THREE.CylinderGeometry(0.3, 0.46, 0.55, 64, 1, true).translate(0, 2.88, 0)],
  }),
  bed: () => {
    const w = 1.7;
    const l = 2.15;
    return {
      frame: [rbox(w, 0.24, l, 0.03, 0, 0.27, 0.02), rbox(w + 0.1, 1.15, 0.1, 0.04, 0, 0.575, -l / 2 - 0.02), ...fourLegs(w, l, 0.15, 0.04, 0.035, 0.1)],
      bedding: [rbox(w - 0.08, 0.26, l - 0.06, 0.08, 0, 0.52, 0.04), rbox(w - 0.02, 0.1, l * 0.66, 0.05, 0, 0.66, l * 0.17 + 0.05)],
      pillows: [-1, 1].map((sx) =>
        rbox(0.68, 0.16, 0.42, 0.08)
          .rotateX(0.35)
          .translate(sx * 0.39, 0.74, -l / 2 + 0.3),
      ),
    };
  },
};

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
/** Open surfaces (a Möbius strip, a bowl, a lamp's shade) are seen from both sides. */
const DOUBLE_SIDED = new Set(["mobius", "bowl", "klein-bottle", "ripple", "seashell", "ringed-planet", "hemisphere", "floor-lamp"]);

const FINISH_PBR = {
  glossy: { roughness: 0.25, metallic: 0.2 },
  matte: { roughness: 0.85, metallic: 0 },
  faceted: { roughness: 0.45, metallic: 0.05 },
  metal: { roughness: 0.3, metallic: 0.9 },
  glow: { roughness: 1, metallic: 0 },
};

/** A geometry ready to write: indexed (or flat), with normals. */
function finished(id, geometry) {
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
  return g;
}

/** Geometries (a model's, or its parts') centred together and scaled together to fit RADIUS. */
function fit(geometries) {
  const box = new THREE.Box3();
  for (const g of geometries) {
    g.computeBoundingBox();
    box.union(g.boundingBox);
  }
  const center = box.getCenter(new THREE.Vector3());
  let radius = 0;
  for (const g of geometries) {
    g.translate(-center.x, -center.y, -center.z);
    g.computeBoundingSphere();
    radius = Math.max(radius, g.boundingSphere.center.length() + g.boundingSphere.radius);
  }
  // One geometry: its own bounding sphere, as tight as three.js makes it.
  if (geometries.length === 1) radius = geometries[0].boundingSphere.radius;
  const s = RADIUS / radius;
  for (const g of geometries) g.scale(s, s, s);
  return geometries;
}

const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

const linear = (hex) => {
  const rgb = new THREE.Color(hex);
  return [srgbToLinear(rgb.r), srgbToLinear(rgb.g), srgbToLinear(rgb.b), 1].map((c) => Math.round(c * 10000) / 10000);
};

/** A glTF material for a finish, in a colour. */
function finishMaterial(color, finish, doubleSided) {
  const rgb = new THREE.Color(color);
  const pbr = FINISH_PBR[finish];
  return {
    name: finish,
    pbrMetallicRoughness: { baseColorFactor: linear(color), metallicFactor: pbr.metallic, roughnessFactor: pbr.roughness },
    ...(finish === "glow" ? { emissiveFactor: [rgb.r, rgb.g, rgb.b].map((c) => Math.round(c * 10000) / 10000) } : {}),
    ...(doubleSided ? { doubleSided: true } : {}),
  };
}

/** A glTF material for a part, named by its id, in its default material. */
function partMaterial(part, doubleSided) {
  const m = modelMaterial(part.material);
  if (!m) throw new Error(`No material ${part.material} for part ${part.id}`);
  return {
    name: part.id,
    pbrMetallicRoughness: { baseColorFactor: linear(m.color), metallicFactor: m.metalness, roughnessFactor: m.roughness },
    ...(doubleSided ? { doubleSided: true } : {}),
  };
}

/** A glTF 2.0 binary (.glb) of one mesh: a primitive (positions, normals and indices) for each material. */
export function toGlb(name, primitives) {
  const pad4 = (n) => Math.ceil(n / 4) * 4;
  const views = [];
  const accessors = [];
  for (const { geometry } of primitives) {
    const position = geometry.getAttribute("position").array;
    const normal = geometry.getAttribute("normal").array;
    const count = position.length / 3;
    const index = geometry.index ? Array.from(geometry.index.array) : Array.from({ length: count }, (_, i) => i);
    const indices = count > 65535 ? new Uint32Array(index) : new Uint16Array(index);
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
    const at = views.length;
    views.push(positions, normals, indices);
    accessors.push(
      { bufferView: at, componentType: 5126, count, type: "VEC3", min, max },
      { bufferView: at + 1, componentType: 5126, count, type: "VEC3" },
      { bufferView: at + 2, componentType: indices instanceof Uint32Array ? 5125 : 5123, count: indices.length, type: "SCALAR" },
    );
  }
  const offsets = [];
  let length = 0;
  for (const view of views) {
    offsets.push(length);
    length += pad4(view.byteLength);
  }
  const bin = Buffer.alloc(length);
  views.forEach((view, i) => Buffer.from(view.buffer, view.byteOffset, view.byteLength).copy(bin, offsets[i]));

  const gltf = {
    asset: { version: "2.0", generator: "Canvas Comments model library (scripts/model-assets.mjs)" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name }],
    meshes: [
      { name, primitives: primitives.map((_, i) => ({ attributes: { POSITION: i * 3, NORMAL: i * 3 + 1 }, indices: i * 3 + 2, material: i, mode: 4 })) },
    ],
    materials: primitives.map((p) => p.material),
    accessors,
    bufferViews: views.map((view, i) => ({
      buffer: 0,
      byteOffset: offsets[i],
      byteLength: view.byteLength,
      target: view instanceof Float32Array ? 34962 : 34963,
    })),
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

/** A model's glTF file: one primitive in its colour and finish, or one per part in the part's material. */
function build(asset) {
  const doubleSided = DOUBLE_SIDED.has(asset.id);
  if (!asset.parts) {
    const [geometry] = fit([finished(asset.id, BUILDERS[asset.id]())]);
    return toGlb(asset.name, [{ geometry, material: finishMaterial(asset.color, asset.finish, doubleSided) }]);
  }
  const pieces = FURNITURE[asset.id]();
  const missing = asset.parts.filter((p) => !pieces[p.id]?.length).map((p) => p.id);
  if (missing.length) throw new Error(`${asset.id} has no pieces for ${missing.join(", ")}`);
  const geometries = fit(asset.parts.map((p) => finished(asset.id, merged(pieces[p.id]))));
  return toGlb(
    asset.name,
    asset.parts.map((p, i) => ({ geometry: geometries[i], material: partMaterial(p, doubleSided) })),
  );
}

async function main() {
  const check = process.argv.includes("--check");
  const missing = MODEL_ASSETS.filter((a) => !(a.parts ? FURNITURE : BUILDERS)[a.id]).map((a) => a.id);
  if (missing.length) throw new Error(`No builder for ${missing.join(", ")}`);
  await mkdir(OUT, { recursive: true });
  const stale = [];
  let bytes = 0;
  for (const a of MODEL_ASSETS) {
    const glb = build(a);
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
