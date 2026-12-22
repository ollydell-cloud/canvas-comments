import { memo, use, useRef, useState } from "react";
import { LIMITS, type Video } from "../../shared/protocol.js";
import { parseVideoLink, type VideoSource, videoEmbed, videoName, videoPoster } from "../../shared/video.js";
import { useDragCursor } from "../dragCursor.js";
import { Tooltip } from "../Tooltip.js";
import type { CanvasItem } from "./items.js";
import type { Tool } from "./Notes.js";
import { WorldContext } from "./world.js";

/** The title bar's height, in world units: VIDEO_DEFAULT_SIZE is a 16:9 picture under it. */
export const VIDEO_HEADER = 32;
/** A press that moves less than this many screen pixels is a click, not a drag. */
const CLICK_SLOP = 4;

/** Videos as items, for the map, the canvas's bounds, the thumbnail and pinning comments to them. */
export function videoItems(videos: readonly Video[]): CanvasItem[] {
  return videos.map((v) => ({ id: v.id, kind: "video", label: videoLabel(v), url: v.url, x: v.x, y: v.y, w: v.w, h: v.h }));
}

/** "YouTube video": its name above the picture and to screen readers. */
export function videoLabel(video: { url: string }): string {
  const source = parseVideoLink(video.url);
  return source ? videoName(source) : "Video";
}

export interface VideoHandlers {
  onSelect: (id: string | null) => void;
  /** Moves or resizes a video; resolves once the server has answered. */
  onMove: (id: string, x: number, y: number) => Promise<unknown> | null;
  onResize: (id: string, w: number, h: number) => Promise<unknown> | null;
  /** A click on a video with the comment tool: comment on it there. */
  onComment: (at: { x: number; y: number; zoom: number }) => void;
}

interface LayerProps extends VideoHandlers {
  videos: readonly Video[];
  tool: Tool;
  selectedId: string | null;
  /** Locked by someone else, or not connected: videos can't be changed (they can still be played). */
  readOnly: boolean;
  /** Items locked in the layers panel: not changed here. */
  lockedIds: ReadonlySet<string>;
  /** Each item's place in the stack (layerRanks()), its z-index. */
  layers: ReadonlyMap<string, number>;
}

/** The canvas's videos, in world space, stacked with the other items by `layers`. */
export function VideosLayer({ videos, selectedId, layers, lockedIds, ...rest }: LayerProps) {
  return (
    <>
      {videos.map((video) => (
        <VideoFrame
          key={video.id}
          video={video}
          layer={layers.get(video.id) ?? 0}
          selected={video.id === selectedId}
          {...rest}
          readOnly={rest.readOnly || lockedIds.has(video.id)}
        />
      ))}
    </>
  );
}

interface FrameProps extends VideoHandlers {
  video: Video;
  layer: number;
  selected: boolean;
  tool: Tool;
  readOnly: boolean;
}

const VideoFrame = memo(function VideoFrame({ video, layer, selected, tool, readOnly, onSelect, onMove, onResize, onComment }: FrameProps) {
  const world = use(WorldContext);
  /** Where and how big it's shown while dragged or resized, and until the server has the change. */
  const [dragAt, setDragAt] = useState<{ x: number; y: number } | null>(null);
  const [sizing, setSizing] = useState<{ w: number; h: number } | null>(null);
  /** Playing here: each person plays a video on their own. The link it was started for, so a new link stops it. */
  const [playing, setPlaying] = useState<string | null>(null);
  const press = useRef<{ start: { x: number; y: number }; grab: { x: number; y: number }; at: { x: number; y: number } | null } | null>(null);
  const resize = useRef<{ start: { x: number; y: number }; size: { w: number; h: number } | null } | null>(null);
  const dragCursor = useDragCursor();
  const x = dragAt?.x ?? video.x;
  const y = dragAt?.y ?? video.y;
  const w = sizing?.w ?? video.w;
  const h = sizing?.h ?? video.h;
  const source = parseVideoLink(video.url);
  const label = source ? videoName(source) : "Video";
  const isPlaying = playing === video.url && source !== null;
  // The player takes clicks only with the Select tool, and not while the frame is dragged or resized:
  // otherwise a click comments, and a drag that passes over it keeps going.
  const playerTakesPointer = tool === "select" && !dragAt && !sizing;

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as Element).closest("a, button, video, [data-resize]")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const grab = world.toWorld(e.clientX, e.clientY);
    press.current = { start: { x: e.clientX, y: e.clientY }, grab: { x: grab.x - video.x, y: grab.y - video.y }, at: null };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (!p || readOnly) return;
    if (!p.at && Math.hypot(e.clientX - p.start.x, e.clientY - p.start.y) <= CLICK_SLOP) return;
    if (!p.at) dragCursor("grabbing");
    const at = world.toWorld(e.clientX, e.clientY);
    p.at = world.place(at.x - p.grab.x, at.y - p.grab.y);
    setDragAt(p.at);
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    press.current = null;
    if (!p) return;
    dragCursor(null);
    if (p.at) {
      const sent = onMove(video.id, p.at.x, p.at.y);
      if (!sent) return setDragAt(null);
      void sent.finally(() => setDragAt(null));
      onSelect(video.id);
      return;
    }
    if (e.type !== "pointerup") return;
    if (tool === "comment") onComment({ ...world.toWorld(e.clientX, e.clientY), zoom: world.zoom() });
    else onSelect(video.id);
  };

  // The corner handle: drag to resize, within the limits.
  const onResizeDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    resize.current = { start: world.toWorld(e.clientX, e.clientY), size: null };
  };
  const onResizeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = resize.current;
    if (!r) return;
    const at = world.toWorld(e.clientX, e.clientY);
    const clamp = (v: number) => world.size(v, LIMITS.videoSizeMin, LIMITS.videoSizeMax);
    r.size = { w: clamp(video.w + at.x - r.start.x), h: clamp(video.h + at.y - r.start.y) };
    setSizing(r.size);
  };
  const onResizeUp = () => {
    const r = resize.current;
    resize.current = null;
    if (!r?.size) return;
    const sent = onResize(video.id, r.size.w, r.size.h);
    if (!sent) return setSizing(null);
    void sent.finally(() => setSizing(null));
  };

  return (
    <div
      data-no-pan
      data-video={video.id}
      role="group"
      aria-label={label}
      tabIndex={0}
      className={`absolute top-0 left-0 flex touch-none flex-col overflow-hidden rounded-xl border border-line bg-card shadow-sm outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent ${
        selected ? "ring-2 ring-accent" : ""
      } ${dragAt ? "shadow-xl" : ""} ${readOnly ? "cursor-default" : tool === "comment" ? "cursor-crosshair" : "cursor-grab"}`}
      style={{ width: w, height: h, transform: `translate(${x}px, ${y}px)`, zIndex: layer }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      // Keyboard: Tab selects a video (Delete then deletes it); Tab again reaches its play button.
      onFocus={(e) => e.target === e.currentTarget && e.currentTarget.matches(":focus-visible") && onSelect(video.id)}
    >
      {/* The title bar: where a playing video is dragged from, since the player takes the pointer. */}
      <div className="flex shrink-0 items-center gap-2 border-b border-line pr-1 pl-3 text-xs" style={{ height: VIDEO_HEADER }}>
        <svg className="size-3.5 shrink-0 text-muted" viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M10 9v6l5-3z" fill="currentColor" />
        </svg>
        <span className="min-w-0 flex-1 truncate font-medium">{label}</span>
        {isPlaying && (
          <Tooltip label="Stop" detail="Back to its picture">
            <button
              type="button"
              className="grid size-6 cursor-pointer place-items-center rounded-md text-muted hover:bg-bg hover:text-fg"
              onClick={() => setPlaying(null)}
              aria-label={`Stop ${label}`}
            >
              <svg className="size-3.5" viewBox="0 0 24 24" aria-hidden="true">
                <rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor" />
              </svg>
            </button>
          </Tooltip>
        )}
        <Tooltip
          label="Open"
          detail={source ? `On ${source.provider === "file" ? new URL(source.url).hostname : label.replace(/ video$/, "")}, in a new tab` : undefined}
        >
          <a
            href={video.url}
            target="_blank"
            rel="noopener noreferrer"
            className="grid size-6 place-items-center rounded-md text-muted hover:bg-bg hover:text-fg"
            aria-label={`Open ${label} in a new tab`}
          >
            <svg className="size-3.5" viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </a>
        </Tooltip>
      </div>
      <div className="relative min-h-0 flex-1 bg-black">
        {!source ? (
          <p className="grid size-full place-items-center p-3 text-center text-sm text-white/70">This link can't be played here.</p>
        ) : isPlaying ? (
          <Player source={source} label={label} takesPointer={playerTakesPointer} />
        ) : (
          <Poster key={video.url} source={source} label={label} commenting={tool === "comment"} onPlay={() => setPlaying(video.url)} />
        )}
      </div>
      {selected && !readOnly && (
        <div
          data-resize
          aria-hidden="true"
          className="absolute right-0 bottom-0 size-4 cursor-nwse-resize rounded-tl-sm border-t-2 border-l-2 border-accent bg-card"
          onPointerDown={onResizeDown}
          onPointerMove={onResizeMove}
          onPointerUp={onResizeUp}
          onPointerCancel={onResizeUp}
        />
      )}
    </div>
  );
});

/**
 * The video's picture, where its site gives one, and a play button. Nothing is loaded from the site
 * until it's pressed (but the picture): a canvas with many videos stays light, and the player,
 * which takes every click and drag on it, is there only while it plays.
 */
function Poster({ source, label, commenting, onPlay }: { source: VideoSource; label: string; commenting: boolean; onPlay: () => void }) {
  const poster = videoPoster(source);
  const [failed, setFailed] = useState(false);
  return (
    <div className="absolute inset-0">
      {poster && !failed && (
        // A broken picture (a private Drive file) leaves the dark background; the copy for the thumbnail waits for it either way.
        <img src={poster} alt="" draggable={false} className="size-full object-cover" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      )}
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-gradient-to-t from-black/50 to-black/10 p-3 text-center">
        <button
          type="button"
          // With the comment tool, a click comments here instead (the frame takes it).
          className={`grid size-14 cursor-pointer place-items-center rounded-full bg-black/60 text-white shadow-lg ring-1 ring-white/30 hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${commenting ? "pointer-events-none" : ""}`}
          onClick={onPlay}
          aria-label={`Play ${label}`}
        >
          <svg className="ml-1 size-6" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M7 4.5v15l12.5-7.5z" fill="currentColor" />
          </svg>
        </button>
        {source.provider === "drive" && <p className="max-w-[90%] text-xs text-white/85 drop-shadow">Plays for people the file is shared with</p>}
        {!poster && source.provider !== "drive" && <p className="text-xs text-white/85">{label}</p>}
      </div>
    </div>
  );
}

/** The site's own player (or the browser's, for a file), playing at once. Each person's own: nothing is shared. */
function Player({ source, label, takesPointer }: { source: VideoSource; label: string; takesPointer: boolean }) {
  const embed = videoEmbed(source);
  const style = takesPointer ? undefined : { pointerEvents: "none" as const };
  if (!embed) {
    return <video src={source.url} className="size-full" style={style} controls autoPlay playsInline aria-label={label} />;
  }
  // The players need their own scripts and storage (allow-scripts with allow-same-origin), and nothing
  // else: no navigating this page, no forms. Together those two let a frame lift its sandbox only when
  // it's this page's own origin; these are always the video sites' (videoEmbed() builds the address).
  return (
    <iframe
      src={embed}
      title={label}
      className="size-full border-0"
      style={style}
      allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
      allowFullScreen
      referrerPolicy="strict-origin-when-cross-origin"
      // oxlint-disable-next-line react/iframe-missing-sandbox
      sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
    />
  );
}
