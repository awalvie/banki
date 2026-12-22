/*
 * Anki's own "Cloze" note type, for a fill-the-blank card made in banki (ADR 0016). From ankitects/anki at
 * fd8bcb46cefe: `rslib/src/notetype/stock.rs` `cloze` (stock kind 5) and `cloze_styling.css`,
 * `ftl/core/notetypes.ftl` (the English names). The CSS starts with Anki's card CSS.
 */
import type { KeptNoteType } from "./kept-note-type";

const CSS = `.card {
    font-family: arial;
    font-size: 20px;
    line-height: 1.5;
    text-align: center;
    color: black;
    background-color: white;
}
.cloze {
    font-weight: bold;
    color: blue;
}
.nightMode .cloze {
    color: lightblue;
}
`;

export const CLOZE_TYPE: KeptNoteType = {
  id: 1_700_000_000_004,
  name: "Cloze",
  kind: "cloze",
  fields: ["Text", "Back Extra"],
  templates: [{ name: "Cloze", front: "{{cloze:Text}}", back: "{{cloze:Text}}<br>\n{{Back Extra}}" }],
  css: CSS,
  originalStockKind: 5,
  config: new Uint8Array(),
};
