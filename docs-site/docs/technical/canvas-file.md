---
title: Canvas files
sidebar_label: Canvas files
---

# Canvas files

**Download as a file** saves a whole canvas as one file, and **Open a file…** on the dashboard makes a new canvas from one. This page describes the file, and what's checked when one is opened. Why it's like this: `DECISIONS.md`, 167.

## The format

Readable JSON, named `<canvas name>.canvas.json` (`src/shared/canvasFile.ts`):

```json
{
  "format": "canvas-comments-canvas",
  "version": 1,
  "name": "Workshop prices",
  "canvas": {
    "template": "blank",
    "background": "default",
    "wallpaper": null,
    "grid": "dots",
    "snap": true
  },
  "items": [
    {"id":"card","kind":"shape","type":"frame","x":0,"y":0,"w":264,"h":300,"text":"Price card","component":true},
    {"id":"house","kind":"image","x":24,"y":24,"w":216,"h":135,"file":"3f…a1.jpeg","name":"A red house"}
  ],
  "files": {
    "3f…a1.jpeg": "<the picture, as base64>"
  }
}
```

| Part | What it is |
|---|---|
| `format`, `version` | Always `canvas-comments-canvas`, and `1`, `2` for a canvas with [named colours](canvas.md#named-colours), `3` when a frame has values of its own for them, `4` when a shape is see-through (`fillOpacity`), `5` when a freeform shape has holes (`starts`) or a frame no background (`fillOpacity` 0), `6` when a frame resizes what's in it (`scales`), `7` when a fill fades (`fade`), or `8` when a frame cuts off what sticks out (`clips`) |
| `name` | The canvas's name |
| `canvas` | Its type and options, with the values of [a canvas](data-model.md), and its named colours as `colours`, if it has any: `[{"id":"brand","name":"Brand","value":"#c2410c"}]` |
| `items` | From the lowest layer up, so there's no `z`. Each has an `id`, a `kind`, `hidden` or `locked` when it is, and the fields in `FILE_FIELDS`, which mean what they do in [the data model](data-model.md) |
| `files` | The uploaded pictures and 3D models that the items and the background use, by name: the SHA-256 of what's in them, and their type |

- **Ids** are only for items to point to each other: `ownSizes` (with an empty `{}` for an item the frame keeps where another frame lies too), `copyOf` and `parts` of a frame. In a file written by hand they can be any words of letters, digits, `-` and `_`.
- **Fields that are off** (`null` or `false`, such as `layout` or `component`) are left out. A file written by hand can also leave out what a new item has a default for.
- **A stroke's** `points` are from its corner, `x` and `y`. **A checklist's** tasks are `text` and `done`.
- **For Git:** each item is a line, the fields have a fixed order, and there's no date. Saving a canvas twice gives the same file. Opening one gives everything new ids, so a file saved from the new canvas differs in those.

**Not in it:** comments, history, conversations with the assistant, who made what, robot users, whether the canvas is locked, and 3D models still being made. An item whose uploaded file is gone from the server is left out. A linked copy whose component was deleted is an ordinary frame.

## Downloading

`GET /api/canvases/<id>/file` (`sendCanvasFile()` in `index.ts`, `writeCanvasFile()` in `src/server/canvasFiles.ts`). Anyone who can open the canvas can download it. The items are copied between two changes, and then the file is sent one picture or 3D model at a time, so the server never holds all of it.

A file is at most 100 MB (`LIMITS.canvasFileBytesMax`), and 20 MB without its pictures and 3D models (`canvasDocumentBytesMax`). A canvas over that is refused, with the reason. Base64 makes files a third larger, so that's about 75 MB of pictures.

## Opening

1. **The browser takes the file apart** (`src/client/canvasFile.ts`). Each picture and 3D model that something shows goes up by itself, unless the server has it: `POST /api/images?for=canvas-file` or `/api/models?for=canvas-file`. They're checked as any upload is, and count towards what a person can add in a day. A file whose contents don't match its name is refused.
2. **The rest goes to** `POST /api/canvas-files`, which checks all of it (`readCanvasFile()`) and answers `{ "openId": "…" }`. Nothing is made yet.
3. **`canvas.open`** with that id makes the canvas, over the WebSocket, since only a connection knows who someone is who typed a name. An id works once, within 5 minutes. They're kept in memory (`ReadFiles`), so a restart forgets them.

Someone may have changed the file, or made it to cause harm, so nothing in it is trusted:

- **Each item is made as a new one is,** by `makeItem()`, with the same rules and limits.
- **Fields the app doesn't know are refused,** so nothing disappears silently.
- **Links go only to items in the file,** and a shape's `fillName`, `strokeName` and `textColorName`, and a frame's `ownColours`, only to its `colours`. A linked copy's parts are of the right kind and in no other copy, and no component is inside itself.
- **All or nothing.** The message names the item: "Item 7 in the file (note): That's not a place on the canvas."

The new canvas belongs to whoever opened it. It starts with `canvas.opened` in its history, and its layouts and linked copies are put right as after any change (`withLayouts()`), in case the file was changed by hand.

**An assistant** sends a file whole, to an address made for it, and the canvas belongs to the person it acts for: [MCP endpoint, Canvas files](mcp.md#canvas-files). The same checks apply.

## Changing the format

- **A new field or kind of item** goes in `FILE_FIELDS`, and is written from then on. A test fails for a field that's neither there nor left out on purpose.
- **Raise `CANVAS_FILE_VERSION`** with it, for files that have it, so that an app without the field says the file is from a newer version, rather than that it has something unknown.
- **Older files must keep opening.** Give a new field a default when it's missing. `src/server/fixtures/` has a file of each version, which the tests open: add one, and never change the others.
