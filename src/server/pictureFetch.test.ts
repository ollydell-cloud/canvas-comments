import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LIMITS } from "../shared/protocol.js";
import { imageSize } from "./imageInfo.js";
import { imageFileType } from "./images.js";
import {
  cleanPageLink,
  cleanPictureLink,
  fetchPage,
  fetchPicture,
  fetchPictureOrDrawing,
  isPublicAddress,
  nameFromLink,
  PICTURE_EDGE_MAX,
  type LinkNet,
} from "./pictureFetch.js";

/** Pictures of 37 by 21 pixels, by type. */
const FILES = [
  ["png", "png", "iVBORw0KGgoAAAANSUhEUgAAACUAAAAVCAIAAABOhrD5AAAAJ0lEQVR42mM8EaDBQEfAxEBfMGrfqH2j9o3aN2rfqH2j9o3aRykAAET0AWp0MzlIAAAAAElFTkSuQmCC"],
  ["gif", "gif", "R0lGODdhJQAVAIEAAMhQKAAAAAAAAAAAACwAAAAAJQAVAEAILwABCBxIsKDBgwgTKlzIsKHDhxAjSpxIsaLFixgzatzIsaPHjyBDihxJsqRJkgEBADs="],
  [
    "jpeg",
    "jpeg",
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAAVACUDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAH/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFgEBAQEAAAAAAAAAAAAAAAAAAAEC/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AgCNAAAAAAAAAAP/Z",
  ],
  [
    "progressive jpeg",
    "jpeg",
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wgARCAAVACUDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAH/xAAVAQEBAAAAAAAAAAAAAAAAAAAAAf/aAAwDAQACEAMQAAABglAAAAA//8QAFBABAAAAAAAAAAAAAAAAAAAAMP/aAAgBAQABBQJ//8QAFBEBAAAAAAAAAAAAAAAAAAAAIP/aAAgBAwEBPwFf/8QAFBEBAAAAAAAAAAAAAAAAAAAAIP/aAAgBAgEBPwFf/8QAFBABAAAAAAAAAAAAAAAAAAAAMP/aAAgBAQAGPwJ//8QAFBABAAAAAAAAAAAAAAAAAAAAMP/aAAgBAQABPyF//9oADAMBAAIAAwAAABD777777//EABQRAQAAAAAAAAAAAAAAAAAAACD/2gAIAQMBAT8QX//EABQRAQAAAAAAAAAAAAAAAAAAACD/2gAIAQIBAT8QX//EABQQAQAAAAAAAAAAAAAAAAAAADD/2gAIAQEAAT8Qf//Z",
  ],
  ["webp", "webp", "UklGRj4AAABXRUJQVlA4IDIAAADwAgCdASolABUAP83m7XA/uDIrJWgD8DmJZwAAKUNt8AD+bx+5P1kH+6OfzSAhxQAAAA=="],
  ["lossless webp", "webp", "UklGRh4AAABXRUJQVlA4TBEAAAAvJAAFAAdQqCIXpf+BiOh/AAA="],
  [
    "webp with see-through parts",
    "webp",
    "UklGRlgAAABXRUJQVlA4WAoAAAAQAAAAJAAAFAAAQUxQSAoAAAABB9CxiAhERP8DVlA4ICgAAADwAgCdASolABUAP83m7XA/uDIrJWgD8DmJaQAAKUNt8AD+6WOCgAAA",
  ],
] as const;
/** A photo held upright: stored 37 by 21, shown 21 by 37. */
const TURNED =
  "/9j/4AAQSkZJRgABAQAAAQABAAD/4QAiRXhpZgAATU0AKgAAAAgAAQESAAMAAAABAAYAAAAAAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAAVACUDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAH/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFgEBAQEAAAAAAAAAAAAAAAAAAAEC/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AgCNAAAAAAAAAAP/Z";
const bytes = (base64: string) => Buffer.from(base64, "base64");
const PNG = bytes(FILES[0][2]);

describe("a picture's size", () => {
  it.each(FILES)("is read from a %s", (_name, type, base64) => {
    expect(imageFileType(bytes(base64))).toBe(type);
    expect(imageSize(bytes(base64), type)).toEqual({ width: 37, height: 21 });
  });

  it("is as a photo is shown, turned by its camera", () => {
    expect(imageSize(bytes(TURNED), "jpeg")).toEqual({ width: 21, height: 37 });
  });

  it.each(FILES)("of a %s cut off anywhere is right or unknown, never an error", (_name, type, base64) => {
    const data = bytes(base64);
    for (let end = 0; end < data.length; end++) expect([null, { width: 37, height: 21 }]).toContainEqual(imageSize(data.subarray(0, end), type));
  });
});

describe("the addresses a picture can come from", () => {
  it("are those of the public internet", () => {
    for (const address of ["93.184.216.34", "8.8.8.8", "172.15.0.1", "172.32.0.1", "2606:2800:220:1:248:1893:25c8:1946", "2a00:1450:400f:80d::200e"])
      expect(isPublicAddress(address), address).toBe(true);
  });

  it("are not a host's own, a private network's, or ones that wrap those", () => {
    const refused =
      "127.0.0.1 127.9.9.9 0.0.0.0 10.1.2.3 172.16.0.1 172.31.255.255 192.168.1.1 169.254.169.254 100.64.0.1 198.18.0.1 224.0.0.1 240.0.0.1 255.255.255.255 " +
      ":: ::1 fe80::1 fc00::1 fd12:3456::1 ff02::1 ::ffff:127.0.0.1 ::ffff:8.8.8.8 ::127.0.0.1 64:ff9b::7f00:1 2002:7f00:1:: 2001:0:1::1 2001:db8::1 localhost";
    for (const address of refused.split(" ")) expect(isPublicAddress(address), address).toBe(false);
  });

  it("can't be written another way, or on another port", () => {
    for (const link of [
      "https://127.0.0.1/a.png",
      "https://2130706433/a.png",
      "https://0x7f.1/a.png",
      "https://0177.0.0.1/a.png",
      "https://[::1]/a.png",
      "https://[::ffff:7f00:1]/",
      "https://169.254.169.254/latest",
    ])
      expect(() => cleanPictureLink(link), link).toThrow("public website");
    for (const link of ["http://example.com/a.png", "ftp://example.com/a.png", "file:///etc/passwd", "data:image/png;base64,AAAA"])
      expect(() => cleanPictureLink(link), link).toThrow("must start with https://");
    for (const link of ["https://me:secret@example.com/a.png", "https://example.com:8443/a.png"])
      expect(() => cleanPictureLink(link), link).toThrow("can't have a name, password or port");
    expect(() => cleanPictureLink("a.png")).toThrow("full link");
    expect(() => cleanPictureLink(`https://example.com/${"a".repeat(2000)}`)).toThrow("at most 2000");
  });
});

describe("fetching a picture", () => {
  /** What the pretend website does for each path, and what it was asked. */
  let site: http.Server;
  const asked: http.IncomingMessage[] = [];
  beforeAll(async () => {
    site = http.createServer((req, res) => {
      asked.push(req);
      const to = (location: string) => void res.writeHead(302, { location }).end();
      const [path] = req.url!.split("?");
      if (path === "/a.png") return void res.writeHead(200, { "content-type": "text/plain" }).end(PNG);
      if (path === "/moved") return to("/a.png");
      if (path === "/round") return to("/round");
      if (path === "/inside") return to("https://private.test/a.png");
      if (path === "/meta") return to("https://169.254.169.254/latest/meta-data");
      if (path === "/plain") return to("http://pictures.test/a.png");
      if (path === "/page") return void res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end("<html>");
      if (path === "/refused") return void res.writeHead(403).end();
      if (path === "/packed") return void res.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" }).end("x");
      if (path === "/page-moved") return to("http://pictures.test/news/page");
      if (path === "/news/page") return void res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end("<h1>Café</h1>");
      if (path === "/old") return void res.writeHead(200, { "content-type": "text/html; charset=iso-8859-1" }).end(Buffer.from("<h1>Café</h1>", "latin1"));
      if (path === "/old-says-so")
        return void res.writeHead(200, { "content-type": "text/html" }).end(Buffer.from('<meta charset="windows-1252"><h1>Café</h1>', "latin1"));
      if (path === "/odd") return void res.writeHead(200, { "content-type": "text/html; charset=nonsense" }).end("<h1>Café</h1>");
      if (path === "/wide") return void res.writeHead(200, { "content-type": "text/html" }).end(Buffer.from("\ufeff<h1>Café</h1>", "utf16le"));
      if (path === "/page-big") return void res.writeHead(200, { "content-type": "text/html", "content-length": LIMITS.pageBytesMax + 1 }).write("x");
      if (path === "/says-svg") return void res.writeHead(200, { "content-type": "image/svg+xml" }).end(PNG);
      if (path === "/svg") return void res.writeHead(200, { "content-type": "image/svg+xml" }).end("<svg/>");
      if (path === "/says-big") return void res.writeHead(200, { "content-length": LIMITS.imageBytesMax + 1 }).write("x");
      if (path === "/endless") {
        const more = (err?: Error | null) => void (!err && !res.destroyed && res.write(Buffer.alloc(1024 * 1024), more));
        res.writeHead(200);
        return more();
      }
      if (path === "/slow") return void res.writeHead(200).write(PNG.subarray(0, 20));
      if (path === "/huge") {
        const huge = Buffer.from(PNG);
        huge.writeUInt32BE(PICTURE_EDGE_MAX + 1, 16);
        return void res.end(huge);
      }
      if (path === "/broken") return void res.end(PNG.subarray(0, 14));
      res.writeHead(404).end();
    });
    await new Promise<void>((ready) => site.listen(0, "127.0.0.1", ready));
  });
  afterAll(() => {
    site.closeAllConnections();
    site.close();
  });

  const ADDRESSES: Record<string, string[]> = { "pictures.test": ["93.184.216.34"], "private.test": ["10.0.0.5"], "both.test": ["93.184.216.34", "127.0.0.1"] };
  /** The names are looked up and checked as ever; only then does the connection go to the pretend website. */
  const internet: LinkNet = {
    async resolve(hostname) {
      const found = ADDRESSES[hostname];
      if (!found) throw new Error("ENOTFOUND");
      return found.map((address) => ({ address, family: 4 }));
    },
    request: ({ lookup, ...options }, answered) =>
      http.request(
        {
          ...options,
          port: (site.address() as AddressInfo).port,
          lookup: (name, given, found) =>
            lookup!(name, given, (err, address) =>
              err ? found(err, address) : found(null, given.all ? [{ address: "127.0.0.1", family: 4 }] : "127.0.0.1", 4),
            ),
        },
        answered,
      ),
  };
  const get = (link: string, ms?: number) => fetchPicture(link, internet, ms);

  it("gives its bytes, what it is and how big, whatever the website calls it", async () => {
    expect(await get("https://pictures.test/a.png?w=1")).toEqual({ data: PNG, type: "png", width: 37, height: 21 });
    expect(await get("https://pictures.test/moved")).toMatchObject({ type: "png" });
  });

  it("tells the website nothing about who asks", async () => {
    asked.length = 0;
    await get("https://pictures.test/a.png");
    expect(Object.keys(asked[0]!.headers).sort()).toEqual(["accept", "accept-encoding", "connection", "host", "user-agent"]);
    expect(asked[0]!.headers).toMatchObject({ host: "pictures.test", "user-agent": "canvas-comments" });
  });

  it("never connects to an address that isn't public, by name or by redirect", async () => {
    asked.length = 0;
    await expect(get("https://private.test/a.png")).rejects.toThrow("public website");
    await expect(get("https://both.test/a.png")).rejects.toThrow("public website");
    expect(asked).toEqual([]);
    await expect(get("https://pictures.test/inside")).rejects.toThrow("public website");
    await expect(get("https://pictures.test/meta")).rejects.toThrow("public website");
    await expect(get("https://pictures.test/plain")).rejects.toThrow("must start with https://");
    expect(asked.map((r) => r.url)).toEqual(["/inside", "/meta", "/plain"]);
  });

  it.each([
    ["/page", "goes to a web page"],
    ["/svg", "use a PNG, JPEG, GIF or WebP"],
    ["/gone", "answered 404"],
    ["/round", "too many times"],
    ["/says-big", "at most 8 MB"],
    ["/endless", "at most 8 MB"],
    ["/huge", "4097 pixels on its longest side"],
    ["/broken", "broken"],
  ])("says why not for %s", async (path, why) => {
    await expect(get(`https://pictures.test${path}`)).rejects.toThrow(why);
  });

  it("can be a drawing for a web page someone adds: its code, only as text, and only when the website says it is one", async () => {
    const drawing = (path: string) => fetchPictureOrDrawing(`https://pictures.test${path}`, internet);
    expect(await drawing("/svg")).toEqual({ svg: "<svg/>" });
    expect(await drawing("/a.png")).toMatchObject({ type: "png" });
    expect(await drawing("/says-svg")).toMatchObject({ type: "png" });
    await expect(drawing("/page")).rejects.toThrow("goes to a web page");
    await expect(drawing("/inside")).rejects.toThrow("public website");
    await expect(drawing("/endless")).rejects.toThrow("at most 8 MB");
  });

  it("gives up on a website that's slow, or isn't there", async () => {
    await expect(get("https://pictures.test/slow", 200)).rejects.toThrow("too long");
    await expect(get("https://nowhere.test/a.png")).rejects.toThrow("couldn't be opened");
  });

  describe("or a web page", () => {
    const page = (link: string, ms?: number) => fetchPage(link, internet, ms);

    it("gives its code, and the address it was at in the end", async () => {
      const news = { url: "https://pictures.test/news/page", html: "<h1>Café</h1>" };
      for (const link of ["https://pictures.test/news/page", "http://pictures.test/news/page", " pictures.test/news/page ", "pictures.test/page-moved"])
        expect(await page(link), link).toEqual(news);
    });

    it("reads its letters as the website or the page says", async () => {
      for (const path of ["old", "old-says-so", "odd", "wide"]) expect((await page(`pictures.test/${path}`)).html, path).toMatch(/<h1>Café<\/h1>$/);
    });

    it("never comes from an address that isn't public", async () => {
      asked.length = 0;
      for (const link of ["private.test", "both.test", "127.0.0.1", "http://169.254.169.254/latest", "https://[::1]/"])
        await expect(page(link), link).rejects.toThrow("public website, so the page");
      expect(asked).toEqual([]);
      for (const path of ["inside", "meta"]) await expect(page(`pictures.test/${path}`), path).rejects.toThrow("public website");
      expect(asked.map((r) => r.url)).toEqual(["/inside", "/meta"]);
    });

    it.each([
      ["/a.png", "isn't a web page"],
      ["/refused", "doesn't let this app read the page"],
      ["/gone", "answered 404"],
      ["/packed", "can't read"],
      ["/round", "too many times"],
      ["/page-big", "at most 5 MB"],
      ["/endless", "at most 5 MB"],
    ])("says why not for %s", async (path, why) => {
      await expect(page(`https://pictures.test${path}`)).rejects.toThrow(why);
    });

    it("needs a link to a website", () => {
      for (const link of ["ftp://example.com", "file:///etc/passwd"]) expect(() => cleanPageLink(link), link).toThrow("must start with https://");
      for (const link of ["", "not a link", "mailto:ada@example.com", "localhost:3000"]) expect(() => cleanPageLink(link), link).toThrow();
    });
  });

  it("names a picture by its file", () => {
    expect(nameFromLink(new URL("https://pictures.test/2026/red%20house_at-night.JPG?w=2"))).toBe("red house at night");
    expect(nameFromLink(new URL("https://pictures.test/"))).toBe("");
    expect(nameFromLink(new URL("https://pictures.test/%E0%A4%A"))).toBe("");
  });
});
