/** How long to wait for a page's styles and pictures before going on with those that came. */
const LOAD_MS = 12_000;

/**
 * Lays a document out in a frame nobody sees, to measure what's in it, and takes the frame away again. It's of the same origin,
 * so it can be read, and runs no scripts, so nothing in it can read this app. What it may load is up to the document's own policy.
 */
export async function inHiddenFrame<T>(
  doc: Document,
  width: number,
  read: (doc: Document, view: Window & typeof globalThis, frame: HTMLIFrameElement) => T | Promise<T>,
): Promise<T> {
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-same-origin");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = `position: fixed; left: 0; top: 0; width: ${width}px; height: 900px; border: 0; opacity: 0; pointer-events: none; z-index: -1;`;
  frame.srcdoc = `<!doctype html>${doc.documentElement.outerHTML}`;
  const loaded = new Promise<void>((done) => {
    frame.addEventListener("load", () => done(), { once: true });
    setTimeout(done, LOAD_MS);
  });
  document.body.append(frame);
  try {
    await loaded;
    const [inner, view] = [frame.contentDocument, frame.contentWindow];
    if (!inner?.body || !view) throw new Error("That page couldn't be opened.");
    return await read(inner, view as Window & typeof globalThis, frame);
  } finally {
    frame.remove();
  }
}
