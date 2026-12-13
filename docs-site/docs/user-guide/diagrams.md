---
title: Diagrams
sidebar_label: Diagrams
---

# Diagrams

Anyone who can comment on a canvas can add diagrams to it: flowcharts, sequence diagrams, mind maps, pie charts and more. You write a diagram as short text in **Mermaid**, a widely used way to describe diagrams, and the canvas draws it. Everyone sees diagrams appear, change and move as it happens.

Diagrams use the same text as `.mmd` files, so you can bring in diagrams from elsewhere and take them out again.

![A flowchart with decision diamonds on the canvas, and the diagram editor with the Mermaid text on the left and the drawing on the right](img/diagrams.jpg)

## Add a diagram

1. Select **Diagram** in the toolbar, or press **D**.
2. Click where the diagram should go. It appears there with an example flowchart, and the editor opens.
3. Change the text on the left. The drawing on the right updates as you type, and your changes are saved as you go.
4. Select **×** or press **Escape** when you're done.

Or drag **Diagram** from the toolbar and drop it where the diagram should go. To add one in the centre of the view without the mouse, press **D** twice.

The diagram's frame on the canvas takes the size of its drawing.

### Start from a sample

In the editor, select **Start from a sample…** at the top right. A menu shows a small picture of each sample: flowchart shapes, flowchart lines, decisions, and one of each common type (sequence, class, state, entity relationship, Gantt, pie, mind map). Choose one to use it. **Escape** closes the menu without changing anything. It replaces the text, so it's a quick way to begin. If you replaced something by mistake, [undo](conversations.md#undo-and-redo) brings it back.

### Copy the text

Point at the text, or click in it, and a copy button appears at its top right. Select it to copy the diagram's Mermaid text, for pasting into a document, an issue or a chat. It shows a tick once copied.

## Bring in a diagram

- **Paste:** copy Mermaid text from anywhere, click the canvas so you're not typing in a box, and paste (**⌘ V** on a Mac, **Ctrl V** elsewhere). The diagram appears in the centre of the view. Other text you paste is left alone.
- **Drop a file:** drag a `.mmd` file from your computer onto the canvas. The diagram appears where you drop it.

## Change a diagram

- **Edit it:** double-click it, or select it and press **Enter**, or select **Edit diagram** in the toolbar.
- **Move it:** drag it to where you want it. Comments pinned to the diagram move with it.
- **Copy it:** with the **Select** tool, select it and press **⌘ + C** (Mac) or **Ctrl + C**, then **⌘ + V** or **Ctrl + V** to paste a copy of the same size a little down and to the right. Paste again for another, each a step further. You can paste it on another canvas too. Its Mermaid text is copied for other apps as well.
- **Copy its text:** open it, then select the copy button at the top right of the text.
- **Download it:** select it, then select **Download .mmd** in the toolbar, or in the editor. You get its text as a `.mmd` file, named after its title.
- **Delete it:** select it, then select **Delete diagram** in the toolbar, or press **Delete**. You can also select **Delete diagram** in the editor.
- **Put it in front of or behind notes and other diagrams:** select it, then select **Arrange** in the toolbar (see [Which is on top](sticky-notes.md#which-is-on-top)).

Anyone can change, move or delete any diagram. History shows who did what, and you can [undo](conversations.md#undo-and-redo) your own changes: undo takes back a whole editing session at once, and brings back a diagram you deleted.

## Writing Mermaid

A diagram starts with its type, then describes its parts. This flowchart has a box, a decision diamond and labelled arrows:

```
flowchart TD
  A[Start] --> B{Does it work?}
  B -->|Yes| C([Ship it])
  B -->|No| D[Fix it]
  D --> B
```

A few things to know:

- **Shapes** come from the brackets: `[box]`, `(rounded)`, `([stadium])`, `{diamond}`, `{{hexagon}}`, `((circle))`, `[(database)]`. Triangles and other shapes use `@{ shape: tri }`.
- **Lines:** `-->` is an arrow, `---` a plain line, `-.->` dotted, `==>` thick. Add a label with `-->|text|`.
- **Name a diagram** with a title, so it's easy to find on the canvas and in History:

  ```
  ---
  title: Review process
  ---
  flowchart TD
  ```

- **Other types:** `sequenceDiagram`, `classDiagram`, `stateDiagram-v2`, `erDiagram`, `gantt`, `pie`, `mindmap`, `timeline` and more. See the [Mermaid syntax reference](https://mermaid.js.org/intro/syntax-reference.html).

If the text has a mistake, the diagram shows **Can't draw this diagram** with what Mermaid found wrong, until you fix it. Nothing is lost.

The repository has [sample diagrams](https://github.com/ollydell-cloud/canvas-comments/tree/main/samples/mermaid) covering every flowchart shape and line, and one of each common type, to try.

## Comment on a diagram

With the **Comment** tool, click a diagram to add a comment pinned to it. The comment moves with the diagram.

## Light and dark

Diagrams are drawn in the colours of the theme you're using, so they're readable in both.

## Locked canvases

On a [locked canvas](canvases.md#lock-a-canvas), only its owner can add or change diagrams. Everyone else can open a diagram to read its text and download it.
