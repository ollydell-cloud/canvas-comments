// The background pictures a canvas can show (CANVAS_WALLPAPERS in src/shared/protocol.ts), drawn
// here as SVG landscapes and skies: no photos, so nothing to license, and each a few kilobytes.
//
//   npm run wallpapers
//
// Writes public/wallpapers/<id>.svg; commit them. Each is drawn from a fixed seed, so running it
// again gives the same files. To add one, add a function to PICTURES and an entry to
// CANVAS_WALLPAPERS (with `dark` when the grid and captions need to be light on it).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const OUT = "public/wallpapers";
const W = 1920;
const H = 1200;

/** A seeded random number generator (mulberry32), so every run draws the same pictures. */
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const r1 = (n) => Math.round(n * 10) / 10;

/** A vertical gradient: [offset 0–1, colour] stops. */
function linear(id, stops, { x2 = 0, y2 = 1 } = {}) {
  return `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">${stops
    .map(([o, c, op = 1]) => `<stop offset="${o}" stop-color="${c}"${op < 1 ? ` stop-opacity="${op}"` : ""}/>`)
    .join("")}</linearGradient>`;
}

/** A soft round glow: a colour fading to nothing. */
function glow(id, color, opacity = 1) {
  return `<radialGradient id="${id}"><stop offset="0" stop-color="${color}" stop-opacity="${opacity}"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>`;
}

/**
 * A mountain ridge from x = 0 to W: midpoint displacement from `base` (its height, from the top),
 * `rough` as high at first and halving each step, filled down to the bottom.
 */
function ridge(rand, base, rough, { steps = 7, bottom = H, smooth = false } = {}) {
  let pts = [base + (rand() - 0.5) * rough, base + (rand() - 0.5) * rough];
  let amp = rough;
  for (let s = 0; s < steps; s++) {
    const next = [];
    for (let i = 0; i < pts.length - 1; i++) next.push(pts[i], (pts[i] + pts[i + 1]) / 2 + (rand() - 0.5) * amp);
    next.push(pts.at(-1));
    pts = next;
    amp *= 0.52;
  }
  const dx = W / (pts.length - 1);
  if (smooth) {
    let d = `M0 ${bottom} L0 ${r1(pts[0])}`;
    for (let i = 1; i < pts.length; i++) {
      const x0 = (i - 1) * dx;
      const x1 = i * dx;
      d += ` C${r1(x0 + dx / 2)} ${r1(pts[i - 1])} ${r1(x1 - dx / 2)} ${r1(pts[i])} ${r1(x1)} ${r1(pts[i])}`;
    }
    return `${d} L${W} ${bottom}Z`;
  }
  return `M0 ${bottom} ${pts.map((y, i) => `L${r1(i * dx)} ${r1(y)}`).join(" ")} L${W} ${bottom}Z`;
}

/** Stars: `n` small dots, brighter near the top. */
function stars(rand, n, maxY, color = "#ffffff") {
  let out = "";
  for (let i = 0; i < n; i++) {
    const y = Math.pow(rand(), 1.6) * maxY;
    const size = rand() < 0.06 ? 1.8 + rand() * 1.2 : 0.5 + rand() * 1.1;
    out += `<circle cx="${r1(rand() * W)}" cy="${r1(y)}" r="${r1(size)}" fill="${color}" opacity="${r1(0.35 + rand() * 0.65)}"/>`;
  }
  return out;
}

/** A row of pine trees along a wavy line at `base`, each `height` high (give or take), in one colour. */
function pines(rand, base, height, color, gap) {
  let d = "";
  for (let x = -20; x < W + 40; x += gap * (0.6 + rand() * 0.8)) {
    const h = height * (0.7 + rand() * 0.6);
    const w = h * (0.28 + rand() * 0.08);
    const y = base + Math.sin(x / 260) * height * 0.15 + rand() * height * 0.1;
    // Three tiers of branches, and a bit of trunk.
    d += `M${r1(x)} ${r1(y - h)}`;
    for (const [t, spread] of [
      [0.38, 0.55],
      [0.68, 0.8],
      [1, 1],
    ])
      d += ` L${r1(x + (w / 2) * spread)} ${r1(y - h + h * t)} L${r1(x + (w / 2) * spread * 0.45)} ${r1(y - h + h * t)}`;
    for (const [t, spread] of [
      [1, 1],
      [0.68, 0.8],
      [0.38, 0.55],
    ])
      d += ` L${r1(x - (w / 2) * spread * 0.45)} ${r1(y - h + h * t)} L${r1(x - (w / 2) * spread)} ${r1(y - h + h * t)}`;
    d += "Z";
  }
  return `<path d="${d}" fill="${color}"/><rect x="0" y="${r1(base + height * 0.05)}" width="${W}" height="${H}" fill="${color}"/>`;
}

const svg = (defs, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"><defs>${defs}</defs>${body}</svg>\n`;

const PICTURES = {
  /** Layered peaks at sunrise: peach sky, a low sun, ranges fading into the haze. */
  dawn() {
    const rand = random(11);
    const ranges = ["#e7b7c8", "#c99bbd", "#9e7fae", "#6f6294", "#46466f"];
    return svg(
      linear("sky", [
        [0, "#8fa6d8"],
        [0.45, "#f5c3c0"],
        [0.75, "#ffd9b0"],
        [1, "#ffe9c9"],
      ]) + glow("sun", "#fff4dc"),
      `<rect width="${W}" height="${H}" fill="url(#sky)"/>` +
        `<circle cx="1240" cy="640" r="420" fill="url(#sun)" opacity="0.9"/><circle cx="1240" cy="640" r="70" fill="#fff6e6"/>` +
        ranges.map((c, i) => `<path d="${ridge(rand, 560 + i * 120, 360 - i * 50)}" fill="${c}"/>`).join(""),
    );
  },

  /** The sun touching the sea, its light on the water. */
  ocean() {
    const rand = random(23);
    const horizon = 700;
    let streaks = "";
    for (let i = 0; i < 46; i++) {
      const y = horizon + 8 + Math.pow(i / 46, 1.4) * (H - horizon);
      const w = 60 + (i / 46) * 520 * (0.6 + rand() * 0.6);
      streaks += `<rect x="${r1(960 - w / 2 + (rand() - 0.5) * 60)}" y="${r1(y)}" width="${r1(w)}" height="${r1(2 + i / 10)}" rx="2" fill="#ffe2b5" opacity="${r1(0.5 - i / 120)}"/>`;
    }
    let waves = "";
    for (let i = 0; i < 18; i++) {
      const y = horizon + 30 + Math.pow(i / 18, 1.5) * (H - horizon);
      waves += `<path d="M0 ${r1(y)} ${Array.from({ length: 13 }, (_, k) => `Q${k * 160 + 80} ${r1(y - 6 - i / 3)} ${k * 160 + 160} ${r1(y)}`).join(" ")}" fill="none" stroke="#ffffff" stroke-width="${r1(1 + i / 8)}" opacity="0.12"/>`;
    }
    return svg(
      linear("sky", [
        [0, "#3d5a98"],
        [0.4, "#b77fa6"],
        [0.75, "#f5a582"],
        [1, "#ffd59a"],
      ]) +
        linear("sea", [
          [0, "#d98f86"],
          [0.25, "#7a6a9a"],
          [1, "#2c3d6e"],
        ]) +
        glow("sun", "#ffe7c2"),
      `<rect width="${W}" height="${horizon}" fill="url(#sky)"/>` +
        `<circle cx="960" cy="${horizon}" r="480" fill="url(#sun)" opacity="0.8"/><circle cx="960" cy="${horizon}" r="95" fill="#fff1d6"/>` +
        `<rect y="${horizon}" width="${W}" height="${H - horizon}" fill="url(#sea)"/>${streaks}${waves}`,
    );
  },

  /** Smooth dunes in late light, each with a sunlit and a shaded side. */
  dunes() {
    const rand = random(37);
    const layers = [
      ["#f3c58f", "#e2a46c"],
      ["#eeb071", "#d48c52"],
      ["#e39a5b", "#c0723d"],
      ["#d1834a", "#a85d31"],
    ];
    return svg(
      linear("sky", [
        [0, "#f9e2c3"],
        [0.6, "#fbd2a6"],
        [1, "#f6b98a"],
      ]) +
        glow("sun", "#fffaf0") +
        layers
          .map(([light, dark], i) =>
            linear(
              `d${i}`,
              [
                [0, light],
                [1, dark],
              ],
              { x2: 1, y2: 0.4 },
            ),
          )
          .join(""),
      `<rect width="${W}" height="${H}" fill="url(#sky)"/><circle cx="520" cy="360" r="360" fill="url(#sun)"/><circle cx="520" cy="360" r="60" fill="#fffbf2"/>` +
        layers.map((_, i) => `<path d="${ridge(rand, 640 + i * 150, 280 - i * 30, { steps: 3, smooth: true })}" fill="url(#d${i})"/>`).join(""),
    );
  },

  /** Rows of pines going back into the mist. */
  forest() {
    const rand = random(41);
    const rows = [
      [560, 170, "#bdd2c9", 80],
      [700, 220, "#93b4a8", 105],
      [860, 290, "#638e82", 135],
      [1060, 400, "#3a6158", 170],
    ];
    return svg(
      linear("sky", [
        [0, "#dfe9e4"],
        [1, "#c4d8d0"],
      ]) +
        linear("mist", [
          [0, "#eef4f1", 0],
          [0.5, "#eef4f1", 0.75],
          [1, "#eef4f1", 0],
        ]),
      `<rect width="${W}" height="${H}" fill="url(#sky)"/><circle cx="1400" cy="300" r="80" fill="#f6f8f2" opacity="0.8"/>` +
        rows
          .map(
            ([base, h, c, gap], i) =>
              pines(rand, base, h, c, gap) + (i < rows.length - 1 ? `<rect y="${base - 60}" width="${W}" height="150" fill="url(#mist)"/>` : ""),
          )
          .join(""),
    );
  },

  /** Mountains and their reflection in a still lake. */
  lake() {
    const rand = random(53);
    const shore = 720;
    const far = ridge(rand, 470, 420, { bottom: shore });
    const near = ridge(rand, 620, 220, { bottom: shore });
    return svg(
      linear("sky", [
        [0, "#a9c8ea"],
        [0.7, "#dbe8f4"],
        [1, "#f1f4f6"],
      ]) +
        linear("water", [
          [0, "#c4d8ea"],
          [1, "#7ea0c4"],
        ]) +
        linear("snow", [
          [0, "#ffffff"],
          [0.35, "#ffffff", 0],
        ]),
      `<rect width="${W}" height="${shore}" fill="url(#sky)"/>` +
        `<path d="${far}" fill="#7d93b8"/><path d="${far}" fill="url(#snow)" opacity="0.7"/><path d="${near}" fill="#4d6688"/>` +
        `<rect y="${shore}" width="${W}" height="${H - shore}" fill="url(#water)"/>` +
        `<g transform="translate(0 ${shore * 2}) scale(1 -1)" opacity="0.35"><path d="${far}" fill="#7d93b8"/><path d="${near}" fill="#4d6688"/></g>` +
        Array.from(
          { length: 10 },
          (_, i) =>
            `<rect x="${r1(rand() * W * 0.8)}" y="${r1(shore + 20 + i * 45)}" width="${r1(200 + rand() * 400)}" height="2" fill="#ffffff" opacity="0.25"/>`,
        ).join(""),
    );
  },

  /** Soft colours blooming into each other: no scene, just light. */
  bloom() {
    const blobs = [
      [300, 260, 700, "#ffb3c7"],
      [1500, 220, 760, "#b9b3ff"],
      [1050, 900, 820, "#9fd8ff"],
      [200, 1050, 620, "#ffd6a0"],
      [1750, 1000, 560, "#c7a8f0"],
      [900, 420, 520, "#ffc9e8"],
    ];
    return svg(
      blobs.map(([, , , c], i) => glow(`b${i}`, c, 0.9)).join(""),
      `<rect width="${W}" height="${H}" fill="#fbf7fb"/>` + blobs.map(([x, y, r], i) => `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#b${i})"/>`).join(""),
    );
  },

  /** Northern lights over dark hills: curtains of thin rays, brightest at their lower edge. */
  aurora() {
    const rand = random(67);
    const curtain = (base, amp, phase, height, gradient, opacity) => {
      let rays = "";
      for (let x = -20; x <= W + 20; x += 7) {
        const y = base + Math.sin(x / 420 + phase) * amp + Math.sin(x / 150 + phase * 3) * amp * 0.2;
        const h = height * (0.55 + 0.45 * Math.abs(Math.sin(x / 90 + phase)) + rand() * 0.2);
        rays += `<rect x="${x}" y="${r1(y - h)}" width="9" height="${r1(h)}" fill="url(#${gradient})"/>`;
      }
      return `<g opacity="${opacity}">${rays}</g>`;
    };
    return svg(
      linear("sky", [
        [0, "#050a1c"],
        [0.65, "#0b1d30"],
        [1, "#10303b"],
      ]) +
        linear("green", [
          [0, "#5df2b0", 0],
          [0.7, "#5df2b0", 0.22],
          [0.93, "#b9ffd9", 0.55],
          [1, "#5df2b0", 0],
        ]) +
        linear("violet", [
          [0, "#9c6cf0", 0],
          [0.75, "#9c6cf0", 0.2],
          [0.95, "#d9b8ff", 0.4],
          [1, "#9c6cf0", 0],
        ]),
      `<rect width="${W}" height="${H}" fill="url(#sky)"/>${stars(rand, 380, 950)}` +
        curtain(430, 90, 1.7, 300, "violet", 0.8) +
        curtain(560, 120, 0.3, 380, "green", 1) +
        curtain(660, 70, 3.2, 240, "green", 0.6) +
        `<path d="${ridge(rand, 930, 180, { steps: 6 })}" fill="#0b1a24"/><path d="${ridge(rand, 1040, 110, { steps: 6 })}" fill="#050d14"/>`,
    );
  },

  /** Deep space: nebulae and stars. */
  cosmos() {
    const rand = random(79);
    const clouds = [
      [620, 520, 760, "#7b3fd1", 0.55],
      [1300, 700, 820, "#c0367c", 0.45],
      [1000, 380, 520, "#2f6ad8", 0.5],
      [300, 950, 600, "#3a2a9a", 0.5],
      [1650, 260, 480, "#2fb1c9", 0.3],
    ];
    let bright = "";
    for (let i = 0; i < 14; i++) {
      const x = rand() * W;
      const y = rand() * H;
      bright += `<circle cx="${r1(x)}" cy="${r1(y)}" r="16" fill="url(#star)"/><circle cx="${r1(x)}" cy="${r1(y)}" r="2.2" fill="#ffffff"/>`;
    }
    return svg(
      clouds.map(([, , , c, o], i) => glow(`n${i}`, c, o)).join("") + glow("star", "#cfe0ff", 0.7),
      `<rect width="${W}" height="${H}" fill="#070612"/>` +
        clouds.map(([x, y, r], i) => `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#n${i})"/>`).join("") +
        stars(rand, 650, H, "#e9ecff") +
        bright,
    );
  },
};

mkdirSync(OUT, { recursive: true });
for (const [id, draw] of Object.entries(PICTURES)) {
  const text = draw();
  writeFileSync(join(OUT, `${id}.svg`), text);
  console.log(`${OUT}/${id}.svg  ${(text.length / 1024).toFixed(1)} KB`);
}
