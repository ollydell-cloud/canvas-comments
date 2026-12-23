import dns from "node:dns/promises";
import type { ClientRequest, IncomingMessage, RequestOptions } from "node:http";
import https from "node:https";
import net from "node:net";
import { type ImageFileType, LIMITS } from "../shared/protocol.js";
import { type ImageSize, imageSize } from "./imageInfo.js";
import { imageFileType } from "./images.js";
import { UserError } from "./threads.js";

/**
 * Fetches a picture from a link someone else chose (an assistant's add_item), so the server must not be talked into
 * reaching what only it can: its own services, the host's private network or its metadata address. Only https links to
 * public addresses, on the usual port, and every address a name has is checked as it's connected to, on each redirect
 * too, so a name can't be public when it's checked and private a moment later. Nothing about the server or the person
 * is sent along. See DECISIONS.md (166).
 */

/** How long a picture may take, redirects included, and how many of those there may be. */
const TIMEOUT_MS = 15_000;
const REDIRECTS_MAX = 3;
const LINK_MAX = 2000;
/** The longest side a fetched picture can have, in pixels. The browser makes people's own pictures smaller (imageEdgeMax); the server can't, and a huge one is slow for everyone. */
export const PICTURE_EDGE_MAX = 4096;

const RESERVED = new net.BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3], // multicast, reserved and broadcast
] as const)
  RESERVED.addSubnet(address, prefix, "ipv4");
/** Within 2000::/3, what isn't an ordinary public address: protocol assignments and Teredo, examples, and 6to4, which wraps an IPv4 address. */
for (const [address, prefix] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
] as const)
  RESERVED.addSubnet(address, prefix, "ipv6");
const GLOBAL_V6 = new net.BlockList();
GLOBAL_V6.addSubnet("2000::", 3, "ipv6");

/** Whether an IP address is an ordinary one on the public internet. An IPv4 address written as IPv6 isn't: nobody needs that. */
export function isPublicAddress(address: string): boolean {
  if (net.isIPv4(address)) return !RESERVED.check(address, "ipv4");
  return net.isIPv6(address) && GLOBAL_V6.check(address, "ipv6") && !RESERVED.check(address, "ipv6");
}

/** What the fetch needs from outside, replaceable in tests. */
export interface PictureNet {
  resolve(hostname: string): Promise<{ address: string; family: number }[]>;
  request(options: RequestOptions, answered: (response: IncomingMessage) => void): ClientRequest;
}

const INTERNET: PictureNet = {
  resolve: (hostname) => dns.lookup(hostname, { all: true }),
  request: (options, answered) => https.request(options, answered),
};

const NOT_PUBLIC = "That link doesn't go to a public website, so the picture can't be fetched.";

/** A picture's link, checked as far as can be without opening it. */
export function cleanPictureLink(link: string): URL {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    throw new UserError("A picture needs a full link, starting with https://.");
  }
  if (url.href.length > LINK_MAX) throw new UserError(`A picture's link can be at most ${LINK_MAX} characters.`);
  if (url.protocol !== "https:") throw new UserError("A picture's link must start with https://.");
  if (url.username || url.password || url.port) throw new UserError("A picture's link can't have a name, password or port in it.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host) && !isPublicAddress(host)) throw new UserError(NOT_PUBLIC); // an address isn't looked up, so it's checked here
  return url;
}

export interface FetchedPicture extends ImageSize {
  data: Buffer;
  type: ImageFileType;
}

/** The picture at a link, checked to be one the app can show, or a UserError that says why not. */
export async function fetchPicture(link: string, internet: PictureNet = INTERNET, timeoutMs = TIMEOUT_MS): Promise<FetchedPicture> {
  const signal = AbortSignal.timeout(timeoutMs);
  let url = cleanPictureLink(link);
  try {
    for (let redirects = 0; ; redirects++) {
      const response = await open(url, internet, signal);
      const { statusCode: status = 0, headers } = response;
      if (status >= 300 && status < 400 && headers.location) {
        response.destroy();
        if (redirects === REDIRECTS_MAX) throw new UserError("That link leads from one address to another too many times.");
        url = cleanPictureLink(new URL(headers.location, url).href);
        continue;
      }
      if (status !== 200) {
        response.destroy();
        throw new UserError(`That link didn't give a picture: the website answered ${status}.`);
      }
      return checkedPicture(await bodyOf(response), headers["content-type"]);
    }
  } catch (err) {
    if (err instanceof UserError) throw err;
    if (signal.aborted) throw new UserError("That website took too long to send the picture.");
    throw new UserError("That link couldn't be opened. Check the address.");
  }
}

/** Asks for a page, connecting only to public addresses. */
function open(url: URL, { resolve, request }: PictureNet, signal: AbortSignal): Promise<IncomingMessage> {
  return new Promise((answered, failed) => {
    const lookup: RequestOptions["lookup"] = (hostname, options, found) => {
      resolve(hostname).then(
        (addresses) => {
          const [first] = addresses;
          // One that isn't public is enough: which would be used is up to chance.
          if (!first || !addresses.every((a) => isPublicAddress(a.address))) return found(new UserError(NOT_PUBLIC), "", 0);
          if (options.all) return found(null, addresses);
          found(null, first.address, first.family);
        },
        (err: Error) => found(err as NodeJS.ErrnoException, "", 0),
      );
    };
    const options: RequestOptions = {
      hostname: url.hostname.replace(/^\[|\]$/g, ""),
      path: url.pathname + url.search,
      headers: { host: url.host, accept: "image/webp,image/png,image/jpeg,image/gif", "accept-encoding": "identity", "user-agent": "canvas-comments" },
      agent: false,
      lookup,
      signal,
    };
    request(options, answered).on("error", failed).end();
  });
}

/** An answer's bytes, given up on as soon as there are too many. */
async function bodyOf(response: IncomingMessage): Promise<Buffer> {
  const tooBig = () => new UserError(`That picture is too big: pictures can be at most ${LIMITS.imageBytesMax / 1024 / 1024} MB.`);
  const chunks: Buffer[] = [];
  let size = 0;
  if (Number(response.headers["content-length"]) > LIMITS.imageBytesMax) {
    response.destroy();
    throw tooBig();
  }
  for await (const chunk of response as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > LIMITS.imageBytesMax) throw tooBig(); // leaving the loop closes the connection
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** The file as a picture the app can show: by its bytes, whatever the website says it is. */
export function checkedPicture(data: Buffer, contentType = ""): FetchedPicture {
  const type = imageFileType(data);
  if (!type)
    throw new UserError(
      /^text\/html\b/i.test(contentType)
        ? "That link goes to a web page, not a picture: use the picture's own address."
        : "That isn't a picture this app can show: use a PNG, JPEG, GIF or WebP.",
    );
  const size = imageSize(data, type);
  if (!size) throw new UserError("That picture's file is broken.");
  const edge = Math.max(size.width, size.height);
  if (edge > PICTURE_EDGE_MAX)
    throw new UserError(`That picture is ${edge} pixels on its longest side, and can be at most ${PICTURE_EDGE_MAX}. Use a smaller version.`);
  return { data, type, ...size };
}

/** What to call a picture when nobody says: its file's name in the link, without the extension. */
export function nameFromLink(url: URL): string {
  const last = url.pathname.split("/").pop() ?? "";
  try {
    return decodeURIComponent(last)
      .replace(/\.[a-z0-9]{2,5}$/i, "")
      .replace(/[-_]+/g, " ");
  } catch {
    return "";
  }
}
