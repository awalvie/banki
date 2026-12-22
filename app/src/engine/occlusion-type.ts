/*
 * Anki's own "Image Occlusion" note type, and which of its fields is what. From ankitects/anki at fd8bcb46cefe:
 * `rslib/src/image_occlusion/notetype.rs` and `notetype.css`, `ftl/core/notetypes.ftl` (the English names),
 * `rslib/src/notetype/stock.rs` (stock kind 6) and `proto/anki/notetypes.proto` `ImageOcclusionField` (the tags).
 * The templates and CSS are Anki's, AGPL-3.0-or-later. banki stores and exports them; it never runs the script.
 */
import type { KeptNoteType } from "./kept-note-type";
import { parseTemplate, type TemplateNode } from "./template";

export const IMAGE_OCCLUSION_KIND = 6;

const FIELDS = ["Occlusion", "Image", "Header", "Back Extra", "Comments"];

const FRONT = `{{#Header}}<div>{{Header}}</div>{{/Header}}
<div style="display: none">{{cloze:Occlusion}}</div>
<div id="err"></div>
<div id="image-occlusion-container">
    {{Image}}
    <canvas id="image-occlusion-canvas"></canvas>
</div>
<script>
try {
    anki.imageOcclusion.setup();
} catch (exc) {
    document.getElementById("err").innerHTML = \`Error loading image occlusion. Is your Anki version up to date?<br><br>\${exc}\`;
}
</script>
`;

const BACK = `${FRONT}
<div><button id="toggle">Toggle Masks</button></div>
{{#Back Extra}}<div>{{Back Extra}}</div>{{/Back Extra}}
`;

const CSS = `#image-occlusion-canvas {
    --inactive-shape-color: #ffeba2;
    --active-shape-color: #ff8e8e;
    --inactive-shape-border: 1px #212121;
    --active-shape-border: 1px #212121;
    --highlight-shape-color: #ff8e8e00;
    --highlight-shape-border: 1px #ff8e8e;
}

.card {
    font-family: arial;
    font-size: 20px;
    text-align: center;
    color: black;
    background-color: white;
}
`;

/** The note type of a picture card made in banki. */
export const OCCLUSION_TYPE: KeptNoteType = {
  id: 1_700_000_000_003,
  name: "Image Occlusion",
  kind: "cloze",
  fields: FIELDS,
  templates: [{ name: "Image Occlusion", front: FRONT, back: BACK }],
  css: CSS,
  originalStockKind: IMAGE_OCCLUSION_KIND,
  config: new Uint8Array(),
};

export type OcclusionFields = {
  occlusion: number;
  image: number;
  /** The fields above the picture, on both sides. */
  header: number[];
  /** The fields under it, on the answer only. */
  extra: number[];
};

type FieldNode = Extract<TemplateNode, { type: "field" }>;

/** The fields a template shows, in order, each with "is it after the picture's box". */
function shown(source: string): { node: FieldNode; inPicture: boolean }[] {
  const out: { node: FieldNode; inPicture: boolean }[] = [];
  let inPicture = false;
  const walk = (nodes: TemplateNode[]) => {
    for (const node of nodes) {
      if (node.type === "text") inPicture ||= node.text.includes("image-occlusion-container");
      else if (node.type === "if") walk(node.children);
      else out.push({ node, inPicture });
    }
  };
  walk(parseTemplate(source) ?? []);
  return out;
}

/**
 * Which field is what, read from the templates, so renamed and moved fields are found. Anki uses a tag per
 * field, which banki does not keep for an imported type. A field no template shows ("Comments") is not shown.
 */
export function occlusionFields(type: { fields: string[]; templates: { front: string; back: string }[] }): OcclusionFields {
  const at = (node: FieldNode) => type.fields.indexOf(node.name);
  const front = shown(type.templates[0]?.front ?? "").filter((f) => at(f.node) >= 0);
  const back = shown(type.templates[0]?.back ?? "").filter((f) => at(f.node) >= 0);
  const cloze = front.find((f) => f.node.filters.includes("cloze"));
  const picture = front.find((f) => f.inPicture && !f.node.filters.includes("cloze"));
  const occlusion = cloze ? at(cloze.node) : 0;
  const image = picture ? at(picture.node) : 1;
  const others = (list: typeof front, not: number[]) => [...new Set(list.map((f) => at(f.node)))].filter((i) => i !== occlusion && i !== image && !not.includes(i));
  const header = others(front, []);
  return { occlusion, image, header, extra: others(back, header) };
}
