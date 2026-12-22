---
title: 3D models
sidebar_label: 3D models
---

# 3D models

Add 3D shapes to a canvas from the **model library**: simple shapes such as a cube, sphere and cone, more interesting ones such as knots, a Möbius strip, a gear, a seashell and a crystal cluster, and furniture such as an armchair, a sofa and a dining table. Or [upload your own](#upload-your-own-model). Models stand still: turn them to face whichever way you like. Change a model's colour and finish (or, for furniture, what each part is made of), stretch it, pinch it, twist it, or swap it for another shape. You can pin comments to a model like to anything else on the canvas.

![A torus knot on a canvas, selected, with its editor open beside it: colours, finishes, a Wireframe switch, and a turning pad with X, Y and Z sliders, and sliders for width, height, depth, pinch, bulge and twist](img/3d-models.jpg)

## Add a model

1. Select **3D model** in the toolbar, or press **O**.
2. Choose which model in the button in the bar that opens: it shows the one you'll add, **Cube** to start with. The **model library** opens.
3. Pick a model, then click where it should go.

Or drag **3D model** from the toolbar and drop it where it should go. To add one in the centre of the view without the mouse, press **O** twice.

## The model library

The library has 50 models in six groups:

- **Basic shapes**: cube, rounded cube, sphere, hemisphere, cone, cylinder, capsule, torus (a ring), pipe, pyramid, and triangular and hexagonal prisms.
- **Polyhedra**: solids with flat faces, from the four-sided tetrahedron to the twenty-sided icosahedron, a geodesic sphere, a cut gem, a crystal cluster and a spiky star.
- **Knots and curves**: knots, a Möbius strip, a spring, a double helix, a twisted column and a Klein bottle.
- **Objects**: a gear, a star, a heart, an arrow, a chess pawn, two vases, a bowl and a ringed planet.
- **Furniture**: an armchair, a sofa, a dining chair, a bar stool, a dining table, a coffee table, a floor lamp and a bed. Each is made of parts you can give their own material (see [Furniture materials](#furniture-materials)).
- **Organic**: a seashell, a mushroom, a ripple, a lumpy blob and an egg.

Type in **Find a model** to search by name or by what it looks like (**ring**, **dice**, **planet**), or choose a group at the top. Press **Esc**, or click outside the library, to close it without choosing.

The models are standard glTF files, the open format most 3D apps use, so you can download them and open them elsewhere: the link at the bottom of the library downloads the model shown as chosen.

## Upload your own model

To add a 3D model from a file on your computer or phone, drop the file on the canvas where it should go. Or use the library:

1. Select **3D model** in the toolbar, then the button with the model's name. The **model library** opens.
2. Select **Upload** and choose one or more files. They're added in the centre of the view.

To put your file in the place of a model that's already there, select that model first, then its name in the toolbar, then **Upload**.

![The model library with the Upload button beside the search box, and the kinds of file it takes](img/3d-upload-library.jpg)

| File | What to know |
|---|---|
| **.glb** | The best choice: colours, textures and shape in one file. Most 3D apps can save one. |
| **.gltf** | Works if everything is inside the one file. If it came with a **.bin** file or pictures beside it, save it as **.glb** instead. |
| **.stl** | For 3D printing. It has no colours, so it starts in grey, and you choose its **Colour** and **Finish** in the editor. |
| **.obj** | You choose its **Colour** and **Finish** too, unless the colours are saved in the shape itself. Its **.mtl** file and textures aren't read. |

A file can be at most **25 MB** and have at most 500,000 triangles, and counts towards the **100 MB** of new files each person can add a day. Compressed files work too: shapes compressed with Draco or Meshopt, and KTX2 textures.

An uploaded model works like the others: move it, resize it, turn it, stretch it, explode it, copy it, comment on it. One with its own colours keeps them, so its editor has no **Colour** or **Finish**. The editor also has a link to download the file. If it was animated, it stands still. Anyone who can open the canvas can see the model and download its file.

## Have a new model made

If the library doesn't have what you need, the [AI assistant](ai-assistant-widget.md#have-a-3d-model-made) can have a new one made from a description: "Create an elephant-shaped teapot". It takes a few minutes. Until it's ready, a dashed box holds its place and shows how far along it is.

A model made this way works like the others: move it, resize it, turn it, stretch it, twist it, copy it, comment on it. Two things differ:

- **It keeps its own colours and materials.** Its editor shows the description it was made from in place of **Colour** and **Finish**. For another colour or design, ask the assistant for a new one.
- **Its file is yours to download.** Select **Download the .glb file** in its editor to open it in another 3D app.

## Change a model

Select it with the **Select** tool (press **V**), then:

- **Change its colour, finish, materials, wireframe, explosion, orientation or shape:** select **Edit model** in the toolbar (the sliders), press **Enter**, or double-click the model. Its editor opens at the top left of the canvas, beside the toolbar (at the bottom on a phone):
  - **Colour:** pick one of the colours, or **+** for any colour.
  - **Finish:** **Glossy**, **Matte**, **Faceted** (flat faces, like a cut stone), **Metal** or **Glow** (lit from within).
  - **Materials** (furniture only, in place of **Colour** and **Finish**): what each part is made of. See [Furniture materials](#furniture-materials).
  - **Wireframe:** turn it on to show only the edges of the triangles the model is made of, like a see-through drawing of its structure, in the same colours. Turn it off to make it solid again.
  - **Explode:** drag **Distance** to pull the model apart into its pieces, like the drawings in assembly instructions: from **0%** (together, as made) to **100%** (furthest apart). Its pieces are its parts (a chair's frame, legs and seat cushion) and any bits of a part that don't touch (each of its four legs); the number of pieces shows beside **Explode**. A model made in one piece, such as the cube, the sphere or a knot, comes apart into its faces instead: a cube into its six sides, a dodecahedron into its twelve pentagons, a curved shape into patches of its surface, each showing its inside as it moves away. Each piece moves straight out from the middle, so the furthest go furthest; pieces in the very middle, such as a planet inside its ring, move up and down instead. The pieces stay the size they were together, so an exploded model spreads beyond its frame. The frame stays where it was: select, move or resize the model by its frame, not by the pieces outside it.
  - **Orientation:** which way the model faces. Drag in the square **turning pad** to turn it like a ball under your finger: left and right turn it around its upright axis, up and down tip it towards or away from you. With the pad selected, the arrow keys turn it 15° at a time. The lines in the pad show where its **X** (red), **Y** (green) and **Z** (blue) axes point; a dashed line points away from you. For exact angles, the **X**, **Y** and **Z** sliders turn it around each axis, from −180° to 180°. **Reset** puts back the way models face when they're added.
  - **Shape:** **Width**, **Height** and **Depth** stretch it, from a quarter of its size to four times. **Pinch** narrows the top and widens the bottom (or the other way, below 0). **Bulge** swells the middle (or narrows it, below 0). **Twist** turns the top against the bottom, up to a full turn either way. The model always fits its frame, so stretching changes its proportions, not how much room it takes.
  - **Reset shape** puts back the library's own shape. **Change model…** opens the library.

  Changes show at once, for everyone. Close the editor with its **×** or by pressing **Esc**.
- **Swap it for another model:** select the button with the model's name in the toolbar and pick another. It keeps its colour, finish, orientation and shape. Furniture keeps the material of any part the new piece also has (an armchair's legs become the sofa's legs); its other parts start in the library's materials. A part you've [taken out](#take-furniture-apart) can be swapped for a whole model too, and **Undo** brings the part back.
- **Move it:** drag it. Comments pinned to the model move with it.
- **Resize it:** drag the square at its bottom right corner. Models stay square.
- **Copy it:** press **⌘ + C** (Mac) or **Ctrl + C**, then **⌘ + V** or **Ctrl + V** to paste a copy a little down and to the right.
- **Delete it:** select **Delete model** in the toolbar, or press **Delete**.
- **Put it in front of or behind other things:** select **Arrange** in the toolbar (see [Which is on top](sticky-notes.md#which-is-on-top)).

Anyone who can comment on a canvas can add, change or delete models. History shows who did what, and you can [undo](conversations.md#undo-and-redo) your own changes: a run of changes to one slider or colour is undone in one go.

## Furniture materials

Each piece of furniture is made of two or three parts, and each part can be made of a different material:

| Furniture | Parts |
|---|---|
| Armchair, Sofa | **Frame**, **Cushions**, **Legs** |
| Dining chair | **Frame**, **Legs**, **Seat cushion** |
| Bar stool | **Seat**, **Legs**, **Footrest** |
| Dining table | **Top**, **Legs** |
| Coffee table | **Top**, **Base** |
| Floor lamp | **Shade**, **Stand**, **Base** |
| Bed | **Frame**, **Bedding**, **Pillows** |

![Four pieces of furniture on a canvas: a sage sofa, a floor lamp, a dining chair and a leather armchair, selected, with its editor open: under Materials, Frame and Cushions in cognac leather and Legs in brass, open to show every material by group](img/3d-furniture.jpg)

To change one, open the model's editor (double-click it). Under **Materials**, each part shows what it's made of now, such as **Legs · Walnut**. Select a part to see every material, in five groups, and pick one; point at a swatch to see its name:

- **Wood:** **Oak**, **Pale ash**, **Walnut**, **Cherry**, **Ebonised wood**.
- **Metal:** **Black steel**, **Brushed steel**, **Chrome**, **Brass**, **Copper**.
- **Fabric:** **Natural linen**, **Charcoal wool**, **Navy**, **Sage velvet**, **Mustard velvet**, **Terracotta**, **Blush pink**.
- **Leather:** **Tan leather**, **Cognac leather**, **Black leather**.
- **Stone and lacquer:** **White lacquer**, **Black lacquer**, **White marble**, **Grey stone**.

Any part can be any material: velvet legs are allowed. Changes show at once, for everyone, and trying several materials in a row is undone in one go.

## Take furniture apart

You can split a piece of furniture into a separate model for each of its parts: a bar stool into its seat, its legs and its footrest. Open its editor (double-click it), and under **Parts** select **Extract parts**.

The furniture is replaced by its parts, side by side where it was. Each part keeps the size and height it had, and its material, shape and the way it was turned. They're models like any other: move, resize, turn, reshape or explode each on its own. A part's name says what it came from, such as **Bar stool seat**, and its editor shows only its own material.

Some parts are made of several separate pieces: a stool's legs, a sofa's cushions. Open the part's editor and, under **Pieces**, select **Extract pieces** to split it again, into a separate model for each piece: the bar stool's legs into its four legs and the round plate under the seat. Pieces are named by number, such as **Bar stool legs, piece 2**. If the row of pieces would land on other models, it goes below them instead. Wherever they land, the canvas moves to show all the new parts or pieces, zooming out if it needs to.

Changed your mind? **Undo** puts things back together, one step at a time.

## Good to know

- **Models don't turn by themselves.** They stay the way you've turned them, for everyone.
- **A model has no background**, so what's behind it shows through around it. Its name shows above it when you point at it or select it.
- **At most 100 models** fit on one canvas. Taking furniture apart adds one model for each part or piece, so it needs room for them.
- **On a locked canvas**, only the canvas's owner can change them.
