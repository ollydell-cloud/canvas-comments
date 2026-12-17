import { describe, expect, it } from "vitest";
import { type CanvasSummary, DEFAULT_CANVAS_OPTIONS } from "../shared/protocol.js";
import { canvasMeta, escapeHtml, originOf, withPageMeta } from "./pageMeta.js";

const HTML = `<!doctype html>
<html lang="en">
  <head>
    <title>Canvas Comments</title>
  </head>
  <body></body>
</html>`;

const CANVAS: CanvasSummary = {
  id: "00000000-0000-4000-8000-00000000000a",
  name: `Ann's "launch" <review>`,
  template: "demo",
  createdAt: "2026-01-01T00:00:00.000Z",
  createdBy: "Ann",
  locked: false,
  thumbnail: { key: "v1-x", at: "2026-02-01T10:00:00.000Z", type: "webp" },
  robots: 0,
  ...DEFAULT_CANVAS_OPTIONS,
  threads: 12,
  open: 3,
  updatedAt: "2026-02-01T10:00:00.000Z",
  online: [],
};

describe("originOf", () => {
  it("uses the forwarded scheme and host, and refuses odd hosts", () => {
    expect(originOf({ host: "localhost:3001" })).toBe("http://localhost:3001");
    expect(originOf({ host: "app.example", "x-forwarded-proto": "https" })).toBe("https://app.example");
    expect(originOf({ host: "inner", "x-forwarded-host": "app.example, proxy", "x-forwarded-proto": "https,http" })).toBe("https://app.example");
    expect(originOf({ host: 'evil"><script>' })).toBeNull();
    expect(originOf({})).toBeNull();
  });
});

describe("canvasMeta", () => {
  it("describes the canvas, with an absolute thumbnail address", () => {
    expect(canvasMeta(CANVAS, "https://app.example")).toEqual({
      title: `Ann's "launch" <review> · Canvas Comments`,
      description: "A canvas on Canvas Comments. 3 open threads, 12 in all.",
      url: "https://app.example/c/00000000-0000-4000-8000-00000000000a",
      image: "https://app.example/thumbnails/00000000-0000-4000-8000-00000000000a?v=2026-02-01T10%3A00%3A00.000Z",
      large: true,
    });
  });

  it("says when there are no comments or it's locked, and shows the app's icon without a thumbnail", () => {
    const meta = canvasMeta({ ...CANVAS, threads: 0, open: 0, locked: true, thumbnail: null }, "http://localhost");
    expect(meta.description).toBe("A canvas on Canvas Comments. No comments yet. Locked.");
    expect(meta).toMatchObject({ image: "http://localhost/icon-512.png", large: false });
  });
});

describe("withPageMeta", () => {
  it("sets the title and adds escaped preview tags to the head", () => {
    const html = withPageMeta(HTML, canvasMeta(CANVAS, "https://app.example"));
    expect(html).toContain("<title>Ann&#39;s &quot;launch&quot; &lt;review&gt; · Canvas Comments</title>");
    expect(html).toContain('<meta property="og:title" content="Ann&#39;s &quot;launch&quot; &lt;review&gt; · Canvas Comments" />');
    expect(html).toContain('<meta property="og:image" content="https://app.example/thumbnails/');
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image" />');
    expect(html.indexOf("og:title")).toBeLessThan(html.indexOf("</head>"));
    expect(html).not.toContain("<review>");
  });

  it("uses a small card for an icon", () => {
    const html = withPageMeta(HTML, { title: "T", description: "D", url: "http://x/c/demo", image: "http://x/icon-512.png", large: false });
    expect(html).toContain('<meta name="twitter:card" content="summary" />');
    expect(html).toContain('<meta property="og:image" content="http://x/icon-512.png" />');
  });
});

describe("escapeHtml", () => {
  it("escapes the five special characters", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  });
});
