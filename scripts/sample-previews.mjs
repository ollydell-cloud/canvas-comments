// Thumbnails of the sample diagrams in samples/mermaid/, for the diagram editor's "Start from a sample" menu.
//
//   npm run sample-previews
//
// Draws each sample with the installed Mermaid (light theme, strict security, SVG labels: as the
// app draws them) in the system Chrome, and saves a WebP per sample in public/samples/mermaid/,
// named like the sample (03-decisions.mmd -> 03-decisions.webp). The invalid sample is skipped:
// the menu doesn't offer it. Rerun after adding or changing a sample, or updating Mermaid.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { chromium } from "playwright-core";

const SAMPLES = "samples/mermaid";
const OUT = "public/samples/mermaid";
/** The picture's size, in pixels: the menu shows it at half this, so it stays sharp on high-density screens. */
const SIZE = { width: 320, height: 200 };
const PADDING = 12;
const QUALITY = 0.82;

const files = readdirSync(SAMPLES)
  .filter((f) => f.endsWith(".mmd") && !f.includes("invalid"))
  .sort();
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
page.on("pageerror", (e) => console.error(e.message));
await page.setContent("<!doctype html><html><body></body></html>");
await page.addScriptTag({ path: "node_modules/mermaid/dist/mermaid.min.js" });
await page.evaluate(() =>
  window.mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    theme: "default",
    fontFamily: "ui-sans-serif, system-ui, sans-serif",
  }),
);

for (const file of files) {
  const source = readFileSync(join(SAMPLES, file), "utf8");
  const dataUrl = await page.evaluate(
    async ({ source, size, padding, quality, id }) => {
      const { svg } = await window.mermaid.render(id, source);
      // Size the SVG to its viewBox, so it draws at its own size in an <img>.
      const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
      const root = doc.documentElement;
      const [, , w, h] = root
        .getAttribute("viewBox")
        .split(/[\s,]+/)
        .map(Number);
      root.setAttribute("width", String(w));
      root.setAttribute("height", String(h));
      // Its style holds Mermaid's colours as CSS variables, so keep it, without its max-width.
      root.style.removeProperty("max-width");
      const img = new Image();
      img.src = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(root)], { type: "image/svg+xml" }));
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, size.width, size.height);
      // Fit inside the padding, centred. A drawing more than 3 times taller or wider than the card's
      // shape would be a sliver, so it's zoomed in up to 2.5 times more and cropped, keeping its top (where it starts).
      // Never enlarged past twice its size.
      const sx = (size.width - padding * 2) / w;
      const sy = (size.height - padding * 2) / h;
      const contain = Math.min(sx, sy);
      const sliver = Math.max(sx, sy) / contain > 3;
      const scale = Math.min(sliver ? Math.min(Math.max(sx, sy), contain * 2.5) : contain, 2);
      const dw = w * scale;
      const dh = h * scale;
      const y = dh > size.height - padding * 2 ? padding : (size.height - dh) / 2;
      ctx.drawImage(img, (size.width - dw) / 2, y, dw, dh);
      return canvas.toDataURL("image/webp", quality);
    },
    { source, size: SIZE, padding: PADDING, quality: QUALITY, id: `sample-${basename(file, ".mmd")}` },
  );
  if (!dataUrl.startsWith("data:image/webp")) throw new Error(`${file}: Chrome didn't make a WebP`);
  const out = join(OUT, `${basename(file, ".mmd")}.webp`);
  writeFileSync(out, Buffer.from(dataUrl.split(",")[1], "base64"));
  console.log(`${file}: ${out}`);
}

await browser.close();
