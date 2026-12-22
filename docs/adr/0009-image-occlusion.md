# Image occlusion

Decided 2026-12-22 (issue #38).

A **picture card** hides parts of a picture. banki shows, makes, edits and exports them as Anki's own "Image Occlusion" note type.

## What Anki does

From `ankitects/anki` at `fd8bcb46cefe`:

| What | File |
|---|---|
| Note type: cloze kind, stock kind 6, fields Occlusion, Image, Header, Back Extra, Comments, templates | `rslib/src/image_occlusion/notetype.rs` |
| CSS and the mask colours | `rslib/src/image_occlusion/notetype.css` |
| English names | `ftl/core/notetypes.ftl` |
| A tag per field: Occlusions 0, Image 1, Header 2, Back Extra 3, Comments 4 | `proto/anki/notetypes.proto` |
| `{{c1::image-occlusion:rect:left=.1:top=.1:width=.3:height=.3:oi=1}}` | `rslib/src/image_occlusion/imageocclusion.rs` |
| Card N asks cloze N; cloze 0 is asked on every card; the answer side frames the asked shape | `rslib/src/cloze.rs` `render_image_occlusion` |
| `oi=1` covers the other shapes too ("Hide All, Guess One") | `ts/routes/image-occlusion/review.ts` |
| Places and sizes are parts of the picture; angle in 1/10000 turn; polygon points moved to `left`, `top` | `ts/routes/image-occlusion/shapes/` |
| A new shape takes a missing number, else the next | `ts/routes/image-occlusion/shapes/to-cloze.ts` |

## Decisions

- **No migration.** A picture card made here is a note with Anki's note type in `note.source`, the same as an imported one. Its stored kind is `other`, as an import writes it, so "Update it" matches the two. The card kind `occlusion` is worked out each time.
- **banki draws, the template does not run.** The stock template draws with a script. banki reads the fields itself: the roles from the templates (`engine/occlusion-type.ts`), the shapes from the text (`engine/occlusion.ts`). Other words of the template, its CSS colours and a shape's `fill` are not used.
- **Untrusted text.** A number is a number or the shape is not drawn. Shapes are SVG elements made from numbers, a text shape is an SVG text node, and the fields go through the same cleaning as all card text.
- **One drawing for web and phone** (`shell/occlusion-picture.tsx`): an SVG over the `<img>`, on a grid of the picture's own pixels, so it scales with it. The picture stays unseen until the shapes can cover it.
- **Cards of boxes that stay keep their progress.** A box keeps its number. A new box takes a number that no box has or had at the start of the edit, so it never takes over another box's card. A removed box takes its card with it, with Undo. A card that you deleted does not come back when you edit its picture.
- **A save keeps what banki does not edit**: a shape's text is written back as it was read, except the values you changed.
- **Text shapes show**, black on white. banki cannot make or edit them. A custom fill colour is not used.
- **The editor draws rectangles.** Ellipses and polygons of an imported card can be moved, sized and removed.
- **Nothing to type** (ADR 0012): the card asks for a box, and no field holds its name. **Read aloud** says the title and the note, as they are the two sides. It never says box text or the picture's name.
- **Find and replace** (ADR 0013) changes the title and the note, each when it is one field. It never touches the box data or the picture.
- **CSV** (ADR 0013): a row holds the title and the note. A card with neither has no row. The toast says that pictures are not in the file.
- **Print** (ADR 0013): the left column has the title and the picture with the box hidden, the right one the picture with the box open, and the note.
- **"Already in this deck"** is not in the picture editor.
- **Making on the phone** (2026-12-22, issue #47): a finger draws and moves boxes, as the web does with a pointer. An SVG picture cannot be drawn there, so its card is read-only.
- **Sounds.** A picture card takes no sound in this editor. **Hide parts of a picture** is not there while the card in Add card has a sound or a recording: it is a choice for the start of a card, and the sound would be lost. A sound that is dropped or pasted on the editor is never taken as the picture. Sounds that an imported card has in its title or note stay on save and play in Review.

## Image Occlusion Enhanced (the add-on)

It is a different note type with SVG mask files, and banki does not treat it in a special way (`glutanimate/image-occlusion-enhanced` at `33711026fbbf`, `template.py`).

- Its current templates run a script, so banki keeps and counts the cards but cannot show them. Export keeps them.
- A deck whose templates are older than add-on version 1.30, with no script, shows as any template does: the mask picture and the picture apart, not on top of each other.
