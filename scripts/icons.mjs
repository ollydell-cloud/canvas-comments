// The app icon in every size, from public/favicon.svg (the source: edit that).
//
//   npm run icons
//
// Renders it in the system Chrome to public/favicon-32.png, apple-touch-icon.png (180 px, square:
// iOS rounds the corners) and icon-512.png, and wraps the 32 px one in favicon.ico. Commit them.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const repo = process.cwd();
const svg = readFileSync(path.join(repo, "public/favicon.svg"), "utf8");
const browser = await chromium.launch({ channel: "chrome" });
const out = {};
for (const [name, size] of [
  ["favicon-32.png", 32],
  ["apple-touch-icon.png", 180],
  ["icon-512.png", 512],
]) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  // The Apple icon is drawn square: iOS rounds its corners itself.
  const body = name === "apple-touch-icon.png" ? svg.replace('rx="14"', 'rx="0"') : svg;
  await page.setContent(`<html><body style="margin:0;background:transparent">${body.replace("<svg ", `<svg width="${size}" height="${size}" `)}</body></html>`);
  out[name] = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  writeFileSync(path.join(repo, "public", name), out[name]);
  await page.close();
}
await browser.close();
// ICO with one PNG image: 6-byte header, 16-byte directory entry, then the PNG.
const png = out["favicon-32.png"];
const ico = Buffer.alloc(22);
ico.writeUInt16LE(0, 0);
ico.writeUInt16LE(1, 2);
ico.writeUInt16LE(1, 4);
ico.writeUInt8(32, 6);
ico.writeUInt8(32, 7);
ico.writeUInt8(0, 8);
ico.writeUInt8(0, 9);
ico.writeUInt16LE(1, 10);
ico.writeUInt16LE(32, 12);
ico.writeUInt32LE(png.length, 14);
ico.writeUInt32LE(22, 18);
writeFileSync(path.join(repo, "public/favicon.ico"), Buffer.concat([ico, png]));
console.log("ok");
