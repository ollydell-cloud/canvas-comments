import { randomUUID } from "node:crypto";
import { CONTROL_CHARS, UserError } from "./threads.js";
import { excerpt } from "./history.js";
import { cleanNoteCoordinate, cleanZ } from "./notes.js";
import { type ItemRules, pairedSize } from "./sharedItems.js";
import { LIMITS, WIDGET_DEFAULT_SIZE, WIDGET_VIEWS, type Widget, type WidgetView, feedInfo, RENAMED_FEEDS, viewsFor } from "../shared/protocol.js";

/** A widget as saved: deleted ones are kept for LIMITS.trashTtlMs, for widget.restore (undo). */
export type StoredWidget = Widget & { deletedAt: string | null; deletedBy: string | null };

/** What a widget.update changed, for History: its feed, view or key ("setup"), place, size or layer. */
export type WidgetChange = "setup" | "position" | "size" | "order";

/** The fields of a widget.create or widget.update, cleaned; only the ones given. */
export interface WidgetFields {
  feedId?: string;
  view?: WidgetView;
  key?: string | null;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  z?: number;
}

/** Points a saved widget at its feed's current id; true if it changed. */
export function upgradeWidget(widget: StoredWidget): boolean {
  const renamed = RENAMED_FEEDS[widget.feedId];
  if (!renamed) return false;
  widget.feedId = renamed;
  return true;
}

export function cleanFeedId(value: unknown): string {
  if (typeof value !== "string" || !feedInfo(value)) throw new UserError("There's no such feed.");
  return value;
}

export function cleanView(value: unknown): WidgetView {
  if (!WIDGET_VIEWS.includes(value as WidgetView)) throw new UserError("Choose a map, chart, table, number or 3D.");
  return value as WidgetView;
}

/** The one key a widget shows (a symbol), or null for all: text without control characters, at most LIMITS.feedKeyMax. */
export function cleanWidgetKey(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== "string") throw new UserError("A widget's key must be text.");
  const key = value.replace(CONTROL_CHARS, "").trim();
  if (key.length > LIMITS.feedKeyMax) throw new UserError(`A widget's key can be at most ${LIMITS.feedKeyMax} characters.`);
  return key || null;
}

/** A width or height: a finite number from LIMITS.widgetSizeMin to widgetSizeMax, rounded to a whole unit. */
export function cleanWidgetSize(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < LIMITS.widgetSizeMin || value > LIMITS.widgetSizeMax) {
    throw new UserError(`A widget's size must be from ${LIMITS.widgetSizeMin} to ${LIMITS.widgetSizeMax}.`);
  }
  return Math.round(value);
}

export function cleanWidgetFields(msg: {
  feedId?: unknown;
  view?: unknown;
  key?: unknown;
  x?: unknown;
  y?: unknown;
  w?: unknown;
  h?: unknown;
  z?: unknown;
}): WidgetFields {
  const fields: WidgetFields = {};
  if (msg.feedId !== undefined) fields.feedId = cleanFeedId(msg.feedId);
  if (msg.view !== undefined) fields.view = cleanView(msg.view);
  if (msg.key !== undefined) fields.key = cleanWidgetKey(msg.key);
  if (msg.z !== undefined) fields.z = cleanZ(msg.z);
  if ((msg.x === undefined) !== (msg.y === undefined)) throw new UserError("Move a widget with both x and y.");
  if (msg.x !== undefined) {
    fields.x = cleanNoteCoordinate(msg.x);
    fields.y = cleanNoteCoordinate(msg.y);
  }
  if ((msg.w === undefined) !== (msg.h === undefined)) throw new UserError("Size a widget with both w and h.");
  if (msg.w !== undefined) {
    fields.w = cleanWidgetSize(msg.w);
    fields.h = cleanWidgetSize(msg.h);
  }
  return fields;
}

/** Refuses a view that can't show the feed (viewsFor()): a map of prices, say, or prices in 3D. */
export function requireCompatible(feedId: string, view: WidgetView): void {
  const feed = feedInfo(feedId);
  if (!feed) throw new UserError("There's no such feed.");
  if (!viewsFor(feedId).includes(view)) {
    throw new UserError(`${feed.name} can't be shown ${view === "3d" ? "in 3D" : `as a ${VIEW_NAMES[view].toLowerCase()}`}.`);
  }
}

/** Each view's name, for messages and History. */
export const VIEW_NAMES: Record<WidgetView, string> = { map: "Map", chart: "Chart", table: "Table", kpi: "Number", "3d": "3D" };

export function createWidget(canvasId: string, author: string, fields: WidgetFields, now = new Date()): StoredWidget {
  if (fields.x === undefined || fields.y === undefined || fields.feedId === undefined || fields.view === undefined) {
    throw new UserError("A new widget needs a place, a feed and a view.");
  }
  requireCompatible(fields.feedId, fields.view);
  const at = now.toISOString();
  const size = WIDGET_DEFAULT_SIZE[fields.view];
  return {
    id: randomUUID(),
    canvasId,
    x: fields.x,
    y: fields.y,
    w: fields.w ?? size.w,
    h: fields.h ?? size.h,
    feedId: fields.feedId,
    view: fields.view,
    key: fields.key ?? null,
    z: Date.parse(at), // the server puts a new widget on top (topZ in index.ts)
    createdBy: author,
    createdAt: at,
    updatedBy: author,
    updatedAt: at,
    deletedAt: null,
    deletedBy: null,
  };
}

/**
 * Applies `fields` to the widget, and says what changed (nothing if they were already so). The
 * feed and view it ends up with must suit each other; if not, nothing changes. A new feed without
 * a key forgets the old key, which belonged to the old feed.
 */
export function updateWidget(widget: StoredWidget, fields: WidgetFields, author: string, now = new Date()): WidgetChange[] {
  const feedId = fields.feedId ?? widget.feedId;
  const view = fields.view ?? widget.view;
  requireCompatible(feedId, view);
  const key = fields.key !== undefined ? fields.key : feedId !== widget.feedId ? null : widget.key;
  const changes: WidgetChange[] = [];
  if (feedId !== widget.feedId || view !== widget.view || key !== widget.key) {
    widget.feedId = feedId;
    widget.view = view;
    widget.key = key;
    changes.push("setup");
  }
  if (fields.x !== undefined && fields.y !== undefined && (fields.x !== widget.x || fields.y !== widget.y)) {
    widget.x = fields.x;
    widget.y = fields.y;
    changes.push("position");
  }
  if (fields.w !== undefined && fields.h !== undefined && (fields.w !== widget.w || fields.h !== widget.h)) {
    widget.w = fields.w;
    widget.h = fields.h;
    changes.push("size");
  }
  if (fields.z !== undefined && fields.z !== widget.z) {
    widget.z = fields.z;
    changes.push("order");
  }
  if (changes.length > 0) {
    widget.updatedBy = author;
    widget.updatedAt = now.toISOString();
  }
  return changes;
}

/** A widget as clients see it: without the deleted fields. */
export function publicWidget({ deletedAt: _deletedAt, deletedBy: _deletedBy, ...widget }: StoredWidget): Widget {
  return widget;
}

/** "Prices (simulated) · Chart": what History calls a widget. */
export function widgetSubject(widget: Pick<Widget, "feedId" | "view" | "key">): string {
  const feed = feedInfo(widget.feedId)?.name ?? widget.feedId;
  return `${feed}${widget.key ? ` · ${widget.key}` : ""} · ${VIEW_NAMES[widget.view]}`;
}

/** What's particular to widgets when one is changed, deleted or brought back (sharedItems.ts). Their feeds are looked after in index.ts (widgetsChanged()). */
export const WIDGET_RULES: ItemRules<StoredWidget, WidgetChange> = {
  kind: "widget",
  name: "widget",
  plural: "widgets",
  max: LIMITS.widgetsMax,
  update: (widget, fields, author) => updateWidget(widget, cleanWidgetFields(fields), author),
  // Given only a width or a height, the other stays as it is; another feed keeps the view if it can.
  fromAssistant: (widget, { x, y, w, h, z, feed, view, key }) => ({
    x,
    y,
    z,
    feedId: feed,
    view: view ?? (feed === undefined || !feedInfo(feed) || viewsFor(feed).includes(widget.view) ? undefined : viewsFor(feed)[0]),
    key,
    ...pairedSize(widget, w, h, false),
  }),
  toPublic: publicWidget,
  subject: (widget) => excerpt(widgetSubject(widget)),
  history: { setup: "widget.edited", position: "widget.moved", size: "widget.resized", order: null },
};
