/*
 * The two sides of an imported card, from its note type's templates (ADR 0003). A side is what the template
 * shows, in order: the field values after the filters, and the template's own words as escaped text. No markup,
 * attribute, style, script or comment of the template goes into the result, so a template cannot bring a script
 * or a remote file with it.
 * Filter rules and the Anki source are in research section 13.
 */
import { decodeEntities, stripSounds } from "./apkg/media";
import type { CardKind } from "./card-kind";
import { clozeAnswer, clozeNumbers, revealCloze, unwrapClozes } from "./cloze";
import type { NoteKind } from "./import/note-kind";
import { cardNumbers, faceShapes, readMasks, type FaceShapes } from "./occlusion";
import { IMAGE_OCCLUSION_KIND, occlusionFields } from "./occlusion-type";
import { ankiMathjax, latexCannotShow, plainMaths } from "./maths";
import { fieldIsEmpty, parseTemplate, templateIsEmpty, type TemplateNode } from "./template";
import { textSizes, type TextSizes } from "./text-size";

/** What banki needs of a note type to make the sides of its cards. */
export interface SideType {
  cloze: boolean;
  fields: string[];
  templates: { front: string; back: string }[];
  originalStockKind: number;
  /** Only for the size of the lines of a front. */
  css?: string;
}

export interface Sides {
  /** False: banki cannot show this card. `front` is then its plain text and `back` is empty. */
  shown: boolean;
  front: string;
  back: string;
  /** The field an edit of each side changes (an index into the note's fields). null: the side is read-only. */
  edit: { front: number | null; back: number | null };
  /** What a typed answer is compared with, for a card with a type box or a cloze (see `compare-answer.ts`). */
  typed?: TypedAnswer;
  /** Set for an image occlusion card. `front` is then the words above the picture and `back` the ones under it. */
  occlusion?: CardPicture;
  /** A picture card or a cloze card: the fields of its two sides, for find and replace. Their editors write them. */
  words?: { front: number | null; back: number | null };
}

/** `answer` is card text. `asked`: the front has a type box. `nc`: accents do not count. */
export type TypedAnswer = { answer: string; asked: boolean; nc: boolean };

/** The picture of an image occlusion card and what is drawn over it. */
export type CardPicture = FaceShapes & {
  /** The `<img>` tag of the Image field, as stored: it is cleaned as all card text is. */
  image: string;
  /** This card's box among the boxes of the picture, from 1, and how many there are. */
  place: number;
  count: number;
};

const IMG_TAG = /<img\b(?:"[^"]*"|'[^']*'|[^<>"'])*>/i;

/** An image occlusion card (ADR 0009). Its templates draw with a script, so banki reads the fields itself. */
function occlusionSides(type: SideType, ord: number, values: string[]): Sides {
  const fields = occlusionFields(type);
  const masks = readMasks(values[fields.occlusion] ?? "");
  const face = faceShapes(masks, ord + 1);
  const numbers = cardNumbers(masks);
  const image = IMG_TAG.exec(values[fields.image] ?? "")?.[0];
  if (!image || !numbers.includes(ord + 1) || face.asked.length === 0) return cannotShow(values);
  const join = (at: number[]) => {
    const lines = at.map((i) => values[i] ?? "").filter((v) => !fieldIsEmpty(v));
    return lines.length > 1 ? lines.map((l) => `<div>${l}</div>`).join("") : (lines[0] ?? "");
  };
  const [front, back] = [join(fields.header), join(fields.extra)];
  if (needsLatex(front, back)) return cannotShow(values);
  const only = (at: number[]) => (at.length === 1 ? at[0] : null);
  const words = { front: only(fields.header), back: only(fields.extra) };
  return { shown: true, front, back, edit: { front: null, back: null }, words, occlusion: { ...face, image, place: numbers.indexOf(ord + 1) + 1, count: numbers.length } };
}
/** Fields Anki fills in itself (`notetype/render.rs`, `add_special_fields`). A note field with the same name wins. banki does not show them. */
const SPECIAL = new Set(["Tags", "Type", "Deck", "Subdeck", "CardFlag", "Card", "CardID"]);
const CLOZE_NUMBER = /^c\d+$/;
/** Options of the typed comparison. They change nothing on the sides (`compare-answer.ts` reads `nc`). */
const TYPE_OPTIONS = new Set(["cloze", "nc", "ci"]);
const TYPE_FILTERS = new Set(["type", "type-nc", "type-cloze"]);
const PLAIN_FILTERS = new Set(["", "text", "furigana", "kanji", "kana", "hint"]);
/** Scripts, and Anki's marks for text to speech. */
const TEMPLATE_NEEDS_MORE = /<script|\[anki:/i;

/**
 * The maths rule of "cannot show" (research section 13.1): a `[latex]` block that needs more than maths. All other
 * maths shows, drawn or as its source. A change here changes which cards banki can show.
 */
const needsLatex = (...sides: string[]) => sides.some(latexCannotShow);

const stripHtml = (html: string) => html.replace(/<!--[\s\S]*?-->|<(style|script)\b[\s\S]*?<\/\1>|<[^<>]*>/gi, "");

/** `日本語[にほんご]`: Anki's pattern (`template_filters.rs`). A `[sound:...]` mark is left as it is. */
const ruby = (html: string, to: (base: string, reading: string) => string) =>
  html.replace(/&nbsp;/g, " ").replace(/ ?([^ >]+?)\[(.+?)\]/g, (all, base: string, reading: string) => (reading.startsWith("sound:") ? all : to(base, reading)));

const isType = (filters: string[]) => TYPE_FILTERS.has(filters.at(-1) ?? "");

/** Can banki apply these filters? `filters` are in the order they run. */
const canApply = (filters: string[], cloze: boolean) =>
  isType(filters)
    ? filters.slice(0, -1).every((f) => TYPE_OPTIONS.has(f))
    : filters.every((f) => PLAIN_FILTERS.has(f) || (f === "cloze" && cloze));

/** `size`: how big the template shows it (`text-size.ts`). */
type Piece = { field: number; html: string; hint: boolean; cloze: boolean; size: number };

/** Part of a line of a side: words of the template, a field value, or the place of something that is not shown. */
type Part = { words: string } | Piece | { gone: true };
type Line = Part[];

const isPiece = (part: Part): part is Piece => "field" in part;
const piecesOf = (lines: Line[]): Piece[] => lines.flat().filter(isPiece);

type Template = { front: TemplateNode[]; back: TemplateNode[]; /** The fields each side names, in any branch. */ names: { front: Set<number>; back: Set<number> } };

/** The template of one card, or null when banki cannot read it. */
function readTemplate(type: SideType, template: { front: string; back: string } | undefined): Template | null {
  if (!template || TEMPLATE_NEEDS_MORE.test(template.front) || TEMPLATE_NEEDS_MORE.test(template.back)) return null;
  const front = parseTemplate(ankiMathjax(template.front));
  const back = parseTemplate(ankiMathjax(template.back));
  if (!front || !back) return null;
  const names = { front: new Set<number>(), back: new Set<number>() };
  // Anki shows an error for a field it does not know, also inside a conditional that is off.
  const known = (nodes: TemplateNode[], side: Set<number>): boolean =>
    nodes.every((node) => {
      if (node.type === "text") return true;
      const at = type.fields.indexOf(node.name);
      if (node.type === "if") return (at >= 0 || SPECIAL.has(node.name) || CLOZE_NUMBER.test(node.name)) && known(node.children, side);
      if (node.name === "FrontSide") return true;
      if (!canApply(node.filters, type.cloze)) return false;
      if (at >= 0) side.add(at);
      return at >= 0 || SPECIAL.has(node.name);
    });
  return known(front, names.front) && known(back, names.back) ? { front, back, names } : null;
}

const sizes = new WeakMap<SideType, TextSizes>();
function sizesOf(type: SideType): TextSizes {
  let found = sizes.get(type);
  if (!found) sizes.set(type, (found = textSizes(type.css ?? "")));
  return found;
}

const cache = new WeakMap<SideType, Map<number, Template | null>>();

/** Card `ord` of a cloze type uses its one template; card N has cloze N+1. */
function templateOf(type: SideType, ord: number): Template | null {
  let byOrd = cache.get(type);
  if (!byOrd) cache.set(type, (byOrd = new Map()));
  const at = type.cloze ? 0 : ord;
  let template = byOrd.get(at);
  if (template === undefined) byOrd.set(at, (template = readTemplate(type, type.templates[at])));
  return template;
}

/** The fields card `ord` can show. */
export function fieldsOfCard(type: SideType, ord: number): Set<number> {
  const template = templateOf(type, ord);
  return new Set(template ? [...template.names.front, ...template.names.back] : []);
}

type Context = { type: SideType; ord: number; values: string[]; hasTags: boolean };

const nonEmpty = ({ type, ord, values, hasTags }: Context) => (name: string): boolean => {
  const at = type.fields.indexOf(name);
  if (at >= 0) return !fieldIsEmpty(values[at] ?? "");
  if (name === "Tags") return hasTags;
  return SPECIAL.has(name) || name === `c${ord + 1}`;
};

/** The value of one `{{...}}` after its filters. */
function filtered(value: string, filters: string[], ord: number, question: boolean): { html: string; hint: boolean; cloze: boolean } {
  const cloze = filters.includes("cloze") || filters.includes("type-cloze");
  // A type box has nothing on the question. On the answer it shows the right answer, which is the field.
  if (isType(filters)) return { html: question ? "" : cloze ? revealCloze(value, ord + 1, false) : value, hint: false, cloze };
  let html = value;
  for (const filter of filters) {
    if (filter === "cloze") html = revealCloze(html, ord + 1, question);
    else if (filter === "text") html = stripHtml(html);
    else if (filter === "furigana") html = ruby(html, (base, reading) => `<ruby><rb>${base}</rb><rt>${reading}</rt></ruby>`);
    else if (filter === "kanji") html = ruby(html, (base) => base);
    else if (filter === "kana") html = ruby(html, (_, reading) => reading);
  }
  return { html, hint: filters.includes("hint"), cloze };
}

/** Tags that start a new line. A table cell only puts a space. */
const BLOCK = new Set("address article aside blockquote br caption center dd details dialog div dl dt figcaption figure footer h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section summary table tbody tfoot thead tr ul".split(" "));
/** Elements with no end tag. */
const VOID = new Set(["br", "hr", "img", "input", "wbr", "link", "meta"]);
/** Elements whose text is not on the screen. */
const UNSEEN = new Set(["style", "title", "template"]);

/**
 * The lines one side shows. null when the template puts a field where its value is not text to show: as the
 * address of a file (`src="{{Image}}"`, `[sound:{{Audio}}]`). A field in any other attribute, such as a link's
 * `href`, or in a `<style>`, is left out. `frontSide` is what `{{FrontSide}}` stands for.
 */
function linesOf(nodes: TemplateNode[], context: Context, question: boolean, frontSide: Line[]): Line[] | null {
  const lines: Line[] = [[]];
  const add = (part: Part) => lines[lines.length - 1].push(part);
  const newLine = () => lines.push([]);
  const has = nonEmpty(context);
  /** The tag that is open in the template text so far, or null between tags. */
  let tag: string | null = null;
  let quote = "";
  /** The element whose text is skipped, or null. */
  let unseen: string | null = null;
  const { base, inside } = sizesOf(context.type);
  /** The elements that are open, with the size of their text. */
  const open: { name: string; size: number }[] = [];
  const size = () => open.at(-1)?.size ?? base;
  /** The end of the text between tags, to see an open `[sound:`. */
  let tail = "";

  const closeTag = (text: string) => {
    const [, slash, name = ""] = /^<(\/?)([a-z0-9-]*)/i.exec(text)!;
    const element = name.toLowerCase();
    if (slash) {
      const at = open.map((o) => o.name).lastIndexOf(element);
      if (at >= 0) open.length = at;
    } else if (!VOID.has(element) && !text.endsWith("/")) open.push({ name: element, size: inside(text, size()) });
    if (unseen) {
      if (slash && element === unseen) unseen = null;
    } else if (!slash && UNSEEN.has(element)) unseen = element;
    else if (BLOCK.has(element)) newLine();
    else if (element === "td" || element === "th") add({ words: " " });
  };

  const read = (text: string) => {
    let words = "";
    const flush = () => {
      if (words !== "") add({ words });
      words = "";
    };
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (tag === null) {
        if (c === "<" && /[a-z/!]/i.test(text[i + 1] ?? "")) {
          flush();
          tag = "<";
        } else {
          tail = (tail + c).slice(-200);
          if (!unseen) words += c;
        }
        continue;
      }
      if (quote) {
        if (c === quote) quote = "";
      } else if (c === '"' || c === "'") quote = c;
      else if (c === ">") {
        closeTag(tag);
        tag = null;
        continue;
      }
      tag += c;
    }
    flush();
  };

  const walk = (list: TemplateNode[]): boolean =>
    list.every((node) => {
      if (node.type === "text") {
        read(node.text);
        return true;
      }
      if (node.type === "if") return has(node.name) === node.negated || walk(node.children);
      if (node.name === "FrontSide") {
        add({ gone: true });
        // A cloze answer takes the place of its front, so it brings the other lines of the front with it.
        for (const line of frontSide) lines.push([...line]);
        if (frontSide.length > 0) newLine();
        return true;
      }
      const field = context.type.fields.indexOf(node.name);
      if (tag !== null) return field < 0 || !/(?:^|\s)(?:src|data)\s*=\s*(?:"[^"]*|'[^']*|[^\s"'>]*)$/i.test(tag);
      if (field >= 0 && /\[sound:[^\]]*$/i.test(tail)) return false;
      if (unseen) return true;
      if (field < 0) {
        add({ gone: true });
        return true;
      }
      const piece = { field, ...filtered(context.values[field] ?? "", node.filters, context.ord, question), size: size() };
      if (!fieldIsEmpty(piece.html)) add(piece);
      // An empty hint and a type box show nothing, so the words that point at them go too.
      else if (piece.hint || (question && isType(node.filters))) add({ gone: true });
      return true;
    });

  return walk(nodes) ? lines : null;
}

/**
 * The words of a line with something that is not shown go too: all of them from the field before it to the field
 * after it. So a label ("Hint:") is not left alone. A hint counts as not shown with `dropHints`; its run of words
 * is then given back in `hinted`, for the answer.
 */
function withoutLabels(line: Line, dropHints: boolean, hinted: Line[]): Line {
  const out: Line = [];
  let run: Line = [];
  const end = () => {
    if (run.some((p) => !("words" in p))) {
      if (run.some(isPiece)) hinted.push(run.filter((p) => !("gone" in p)));
    } else out.push(...run);
    run = [];
  };
  for (const part of line) {
    if (isPiece(part) && !(dropHints && part.hint)) {
      end();
      out.push(part);
    } else run.push(part);
  }
  end();
  return out;
}

/** Template text as it is safe to put in HTML. Entities stay, and nothing can start a tag. */
const escapeWords = (words: string) => words.replace(/&(?!#\d+;|#x[\da-f]+;|[a-z][a-z\d]*;)/gi, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** A line as HTML. White space between words is one space, as a browser shows it. */
function render(line: Line): string {
  let html = "";
  let words = "";
  const flush = () => {
    if (words !== "") html += escapeWords(stripSounds(words).replace(/[ \t\r\n\f]+/g, " "));
    words = "";
  };
  for (const part of line) {
    if ("words" in part) words += part.words;
    else if (isPiece(part)) {
      flush();
      html += part.html;
    }
  }
  flush();
  // Only the white space of the template at the ends of the line goes, not that of a field.
  if (line.length > 0 && "words" in line[0]) html = html.replace(/^ /, "");
  if (line.length > 0 && "words" in line[line.length - 1]) html = html.replace(/ $/, "");
  return html;
}

/** Does the line say anything of its own, more than spaces and punctuation? */
const hasWords = (line: Line) =>
  line.some((p) => "words" in p && p.words.replace(/&[#\w]+;/g, "").replace(/[\s!-/:-@[-`{-~\u00a0\u2010-\u2027\u3000-\u303f\uff01-\uff0f\uff1a-\uff20]/g, "") !== "");

const same = (a: Piece) => (b: Piece) => a.field === b.field && a.html === b.html;

/**
 * The lines of one side without repeats. A line with words is read as a whole, so it goes only when the same line
 * was said before. A line of fields only loses each value that was said before. `said` holds what counts as said.
 */
function unique(lines: Line[], said: { lines: Set<string>; pieces: Piece[] } = { lines: new Set(), pieces: [] }): Line[] {
  return lines.flatMap((line) => {
    const words = hasWords(line);
    let kept = line;
    if (!words) {
      kept = line.filter((part) => {
        if (!isPiece(part)) return true;
        if (said.pieces.some(same(part))) return false;
        said.pieces.push(part);
        return true;
      });
      if (!kept.some(isPiece) && line.some(isPiece)) return [];
    }
    // A line of fields only repeats by its values, taken above: two fields can have the same text.
    if (words || !kept.some(isPiece)) {
      const html = render(kept);
      if (html === "" || said.lines.has(html)) return [];
      said.lines.add(html);
    }
    said.pieces.push(...kept.filter(isPiece));
    return [kept];
  });
}

/** The size of a line's largest text. 0: it has only sounds, or words of the template. */
const lineSize = (line: Line) => Math.max(0, ...line.filter(isPiece).filter((p) => stripSounds(p.html).trim() !== "").map((p) => p.size));

/** A front of more lines, where the template shows some clearly smaller than the largest: those are labels, such as "verb". */
function joinFront(lines: Line[]): string {
  const largest = Math.max(...lines.map(lineSize));
  const small = (line: Line) => lineSize(line) > 0 && lineSize(line) <= largest * 0.85;
  if (!lines.some(small)) return join(lines);
  return lines.map((line) => `<div${small(line) ? ' class="card-small"' : ""}>${render(line)}</div>`).join("");
}

/**
 * One line is bare, more lines get a block each. A cloze side keeps the line of the cloze sentence bare, and the
 * lines after it are "extra".
 */
function join(lines: Line[]): string {
  if (lines.length === 1) return render(lines[0]);
  const isCloze = (line: Line) => line.some((p) => isPiece(p) && p.cloze);
  const first = lines.findIndex(isCloze);
  return lines
    .map((line, i) => {
      if (first < 0 || i < first) return `<div>${render(line)}</div>`;
      if (isCloze(line)) return first === 0 ? render(line) : `<div>${render(line)}</div>`;
      return `<div class="cloze-extra">${render(line).trim()}</div>`;
    })
    .join("");
}

/** The field with words that comes first, as plain text with no tags (an image is not text), for a card banki cannot show. */
const plainText = (values: string[]) =>
  values.map((f) => unwrapClozes(f).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()).find((f) => f !== "") ?? "";

export const cannotShow = (values: string[]): Sides => ({ shown: false, front: plainText(values), back: "", edit: { front: null, back: null } });

/** The field a side edits: its one value when that is the field as stored. With nothing to show, the one field the side names. */
function editable(lines: Line[], named: number[], values: string[]): number | null {
  const shown = piecesOf(lines).filter((piece, i, all) => all.findIndex(same(piece)) === i);
  if (shown.length === 1) return shown[0].html === values[shown[0].field] ? shown[0].field : null;
  return shown.length === 0 && named.length === 1 && fieldIsEmpty(values[named[0]] ?? "") ? named[0] : null;
}

type FieldNode = Extract<TemplateNode, { type: "field" }>;

/** The first type box that the front shows. Anki takes that one (`reviewer.py`, `typeAnsQuestionFilter`, L707-L756). */
function typeBox(nodes: TemplateNode[], has: (name: string) => boolean): FieldNode | undefined {
  for (const node of nodes) {
    if (node.type === "field" && isType(node.filters)) return node;
    const inside = node.type === "if" && has(node.name) !== node.negated ? typeBox(node.children, has) : undefined;
    if (inside) return inside;
  }
}

/** The field of the type box, or the words of the blank of a cloze card. */
function typedAnswer(context: Context, front: TemplateNode[], asks: Piece[]): TypedAnswer | undefined {
  const { type, ord, values } = context;
  const box = typeBox(front, nonEmpty(context));
  const at = box ? type.fields.indexOf(box.name) : (asks.find((p) => type.cloze && p.cloze)?.field ?? -1);
  if (at < 0) return undefined;
  const cloze = !box || box.filters.some((f) => f === "cloze" || f === "type-cloze");
  const value = values[at] ?? "";
  return { answer: cloze ? clozeAnswer(value, ord + 1) : value, asked: !!box, nc: !!box?.filters.some((f) => f === "nc" || f === "type-nc") };
}

/** The field with the blank, and the one other field of the answer. With no other, the answer is the text again. */
function clozeWords(asks: Piece[], answers: Piece[]): { front: number | null; back: number | null } {
  const front = asks.find((p) => p.cloze)?.field ?? null;
  const others = [...new Set(answers.filter((p) => !p.cloze && p.field !== front).map((p) => p.field))];
  return { front, back: others.length === 0 ? front : others.length === 1 ? others[0] : null };
}

/** The sides of card `ord` of a note with these field values. */
export function cardSides(type: SideType, ord: number, values: string[], hasTags: boolean): Sides {
  if (type.originalStockKind === IMAGE_OCCLUSION_KIND) return type.cloze ? occlusionSides(type, ord, values) : cannotShow(values);
  const template = templateOf(type, ord);
  if (!template) return cannotShow(values);
  const context = { type, ord, values, hasTags };
  // No card in Anki: its front is blank, or no field has this cloze number.
  const blank = type.cloze ? !values.some((v) => clozeNumbers(v).has(ord + 1)) : templateIsEmpty(template.front, nonEmpty(context));
  const asked = blank ? null : linesOf(template.front, context, true, []);
  if (!asked) return cannotShow(values);
  // A hint is for when you ask. banki has no button for it, so it waits for the answer, unless it is all the front has.
  const dropHints = piecesOf(asked).some((p) => !p.hint);
  const hinted: Line[] = [];
  const front = unique(asked.map((line) => withoutLabels(line, dropHints, hinted)));
  const answered = linesOf(template.back, context, false, type.cloze ? front.filter((line) => !line.some((p) => isPiece(p) && p.cloze)) : []);
  const asks = piecesOf(front);
  if (!answered || asks.length === 0 || (type.cloze && !asks.some((p) => p.cloze))) return cannotShow(values);
  const answer = answered.map((line) => withoutLabels(line, false, []));
  // A hint that the answer does not show comes after it, with its words.
  const late = hinted.filter((line) => !line.some((p) => isPiece(p) && piecesOf(answer).some(same(p))));
  const lines = [...answer, ...late.map((line) => line.map((p) => (isPiece(p) ? { ...p, hint: false } : p)))];
  // Anything else shows under its front, so what the front says is not said again.
  const said = type.cloze ? undefined : { lines: new Set(front.filter(hasWords).map(render)), pieces: [...asks] };
  const back = unique(lines, said);

  const edit = { front: null as number | null, back: null as number | null };
  if (!type.cloze) {
    edit.front = editable(front, [...template.names.front], values);
    edit.back = editable(back, [...template.names.back].filter((at) => !template.names.front.has(at)), values);
    if (edit.front === edit.back) edit.front = edit.back = null;
  }
  const typed = typedAnswer(context, template.front, asks);
  const sides = { shown: true, front: type.cloze ? join(front) : joinFront(front), back: join(back), edit, ...(typed && { typed }), ...(type.cloze && { words: clozeWords(asks, piecesOf(back)) }) };
  return needsLatex(sides.front, sides.back) ? cannotShow(values) : sides;
}

/** What the store gives for one card, to make its sides. */
export type SideRow = {
  ord: number;
  /** The note's kind, as the import stored it. */
  kind: NoteKind;
  fields: string;
  field_names: string;
  tags: string;
  /** `[kind, originalStockKind, templates]` of Anki's note type, as JSON. null for a note that banki made. */
  note_type: string | null;
  /** The CSS of the note type, when the size of the lines matters (a card on the screen). */
  css?: string | null;
  /** The numbers of all cards of the note, "0,1". */
  ords: string;
};

/** The note types read so far, by their text. There are only a few, and many cards share one. */
const types = new Map<string, SideType>();

function typeOf(noteType: string, fieldNames: string, css = ""): SideType {
  const key = noteType + fieldNames + css;
  let type = types.get(key);
  if (!type) {
    const [kind, originalStockKind, templates] = JSON.parse(noteType);
    types.set(key, (type = { cloze: kind === "cloze", originalStockKind, templates, fields: JSON.parse(fieldNames), css }));
  }
  return type;
}

/** Can banki show this card? The stored answer is `card.shows` (`shows.ts`). */
export const canShowRow = (r: Omit<SideRow, "ords">): boolean =>
  r.note_type === null ? r.kind !== "other" : cardSides(typeOf(r.note_type, r.field_names), r.ord, JSON.parse(r.fields), r.tags !== "[]").shown;

/** The sides of a stored card, what it can do, and whether an edit of it changes another card. */
export function readSides(r: SideRow): Sides & { cardKind: CardKind; cardsChanged: number } {
  const values: string[] = JSON.parse(r.fields);
  const ords = String(r.ords).split(",").map(Number);
  if (r.note_type === null) {
    // A note banki made: field 1 is the front, field 2 the back. Card 2 of a two-way note swaps them.
    const front = r.kind === "reversed" && r.ord === 1 ? 1 : 0;
    const edit = r.kind === "cloze" ? { front: null, back: null } : { front, back: 1 - front };
    const sides = r.kind === "other" ? cannotShow(values) : { shown: true, front: values[front] ?? "", back: values[1 - front] ?? "", edit };
    return { ...sides, cardKind: r.kind, cardsChanged: ords.length };
  }
  const type = typeOf(r.note_type, r.field_names, r.css ?? "");
  const sides = cardSides(type, r.ord, values, r.tags !== "[]");
  const cardKind = !sides.shown ? "other" : sides.occlusion ? "occlusion" : type.cloze ? "cloze" : r.kind === "reversed" ? "reversed" : "basic";
  // Another card changes too when it shows a field that an edit of this one changes. All cloze cards share their text.
  let cardsChanged = ords.length;
  if (cardsChanged > 1 && !type.cloze) {
    const edited = [sides.edit.front, sides.edit.back].filter((at) => at !== null);
    const mine = edited.length > 0 ? edited : [...fieldsOfCard(type, r.ord)];
    cardsChanged = 1 + ords.filter((ord) => {
      if (ord === r.ord) return false;
      const theirs = fieldsOfCard(type, ord);
      return mine.some((at) => theirs.has(at));
    }).length;
  }
  return { ...sides, cardKind, cardsChanged };
}

/** The words a side shows, in lower case, for search: no tags, no sound marks, entities as their letters. */
export const shownText = (html: string): string =>
  plainMaths(
    decodeEntities(
      stripSounds(ankiMathjax(html))
        .replace(/<\/?(?:br|div|p|li|tr|hr|ul|ol)\b[^<>]*>/gi, " ")
        .replace(/<[a-z/!](?:"[^"<]*"|[^<>"])*>/gi, "")
        .replace(/&nbsp;/g, " "),
    ),
  )
    .replace(/\s+/g, " ")
    .toLowerCase();
