/*
 * Cloze text, as Anki shows it. This follows `rslib/src/cloze.rs` in ankitects/anki at fd8bcb46cefe:
 * - L58-L83 `open_cloze`: `{{c`, then digits and commas, then `::`. `c1,2` is one cloze for cards 1 and 2.
 *   Repeats go (a set) and `0` or an empty number is not a card (`cloze_numbers_in_string`, L508-L540; the
 *   tests at L929-L945).
 * - L233-L280 `parse_text_with_clozes`: clozes nest. Text inside a cloze is cut at `::`, and the part
 *   after it is the hint. At most 10 clozes are open at once. A `}}` outside a cloze is text.
 *   A cloze that never closes is dropped, with its text.
 * - L302-L382 `reveal_cloze`: on the front the active cloze is its hint (or "..." with none) and all inside
 *   it is hidden. On the back it shows its text. A cloze with other numbers is plain text on both sides.
 * - L437-L458 `reveal_cloze_text`: no active cloze in the field gives an empty text.
 * - L119-L185 `MathJaxState`: a `}}` inside `\( \)` or `\[ \]` closes only a cloze that was opened in the same
 *   formula. An opening mark with no end after it is text.
 * Differences: the blank is "•••" and not "[...]". The brackets of a hint are marks that the card face hides
 * (card.css): the plain text of the card, in lists, search, CSV and print, keeps them.
 * The wrapper spans are banki's own classes. Anki's `cloze-inactive` span is not needed.
 *
 * Which field holds the cloze, and which fields show with it, come from the note type's templates: see `sides.ts`.
 */

type Node = string | Cloze;
/** `from`, `body`, `hintAt` and `end` are places in the text: of the opening mark, after it, of the hint's `::` (-1: none) and of `}}`. */
type Cloze = { numbers: number[]; nodes: Node[]; hint: string | null; from: number; body: number; hintAt: number; end: number };

const MAX_OPEN = 10;
const IMAGE_OCCLUSION = "image-occlusion:";

const parseNumbers = (list: string): number[] =>
  [...new Set(list.split(",").flatMap((s) => (/^\d+$/.test(s) ? [Number(s)] : [])))].sort((a, b) => a - b);

/** Anki's `parse_text_with_clozes`. `open` holds the clozes that never close. */
function parse(text: string, open: Cloze[] = []): Node[] {
  const out: Node[] = [];
  const addText = (chunk: string, at: number) => {
    if (chunk === "") return;
    const cloze = open[open.length - 1];
    if (!cloze) return void out.push(chunk);
    if (!chunk.startsWith(IMAGE_OCCLUSION)) {
      const cut = chunk.indexOf("::");
      if (cut >= 0) {
        cloze.hint = chunk.slice(cut + 2);
        cloze.hintAt = at + cut;
        chunk = chunk.slice(0, cut);
      }
    }
    cloze.nodes.push(chunk);
  };
  // Opening marks, `}}` and maths marks, in order. `lastIndex` is where the next search starts.
  const marks = /\{\{c([\d,]*)::|\}\}|\\[()[\]]/g;
  let from = 0;
  // The formula that is open, and for each open cloze the formula it was opened in (0: none).
  let formula: { close: string; id: number } | null = null;
  let formulas = 0;
  const openedIn: number[] = [];
  const ends: Record<string, [string, number]> = { "\\(": ["\\)", text.lastIndexOf("\\)")], "\\[": ["\\]", text.lastIndexOf("\\]")] };
  for (let mark = marks.exec(text); mark; mark = marks.exec(text)) {
    if (mark[0][0] === "\\") {
      if (formula) {
        if (mark[0] === formula.close) formula = null;
      } else if (mark[0] in ends) {
        const [close, lastEnd] = ends[mark[0]];
        if (lastEnd >= marks.lastIndex) formula = { close, id: ++formulas };
      }
      continue;
    }
    if (mark[0] === "}}" && formula && openedIn.length > 0 && openedIn[openedIn.length - 1] !== formula.id) {
      // The second brace can start the next `}}`.
      marks.lastIndex = mark.index + 1;
      continue;
    }
    const numbers = mark[0] === "}}" ? [] : parseNumbers(mark[1]);
    if (mark[0] !== "}}" && numbers.length === 0) continue;
    addText(text.slice(from, mark.index), from);
    from = marks.lastIndex;
    if (mark[0] !== "}}") {
      if (open.length < MAX_OPEN) {
        open.push({ numbers, nodes: [], hint: null, from: mark.index, body: marks.lastIndex, hintAt: -1, end: -1 });
        openedIn.push(formula?.id ?? 0);
      }
      continue;
    }
    openedIn.pop();
    const done = open.pop();
    if (!done) out.push("}}");
    else {
      done.end = mark.index;
      (open[open.length - 1]?.nodes ?? out).push(done);
    }
  }
  addText(text.slice(from), from);
  return out;
}

const BLANK = "•••";
const mark = (bracket: string) => `<span class="cloze-mark">${bracket}</span>`;
const plain = (html: string) => html.replace(/<[^>]*>/g, "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

type Shown = { html: string; active: boolean };

/** Anki's `reveal_cloze`, with `question` for the front. `active` says that this cloze or one inside it has the number. */
function render(cloze: Cloze, number: number, question: boolean): Shown {
  const own = cloze.numbers.includes(number);
  const parts = cloze.nodes.map((n): Shown => (typeof n === "string" ? { html: n, active: false } : render(n, number, question)));
  const active = own || parts.some((p) => p.active);
  if (own && question) {
    // The blank hides everything inside it. A screen reader hears "blank" and the hint.
    const hint = cloze.hint;
    const label = hint === null ? "blank" : `blank, hint: ${plain(hint)}`;
    return { html: `<span class="cloze cloze-blank" role="img" aria-label="${label}">${hint === null ? BLANK : mark("[") + hint + mark("]")}</span>`, active };
  }
  const inside = parts.map((p) => p.html).join("");
  return { html: own ? `<span class="cloze">${inside}</span>` : inside, active };
}

/** The HTML of a cloze field for card `number` (1 is the first). `question` is the front. Empty when no cloze has the number. */
export function revealCloze(text: string, number: number, question: boolean): string {
  const parts = parse(text).map((n): Shown => (typeof n === "string" ? { html: n, active: false } : render(n, number, question)));
  return parts.some((p) => p.active) ? parts.map((p) => p.html).join("") : "";
}

/**
 * What you type for card `number` of a cloze field, like Anki's `extract_cloze_for_typing` (`cloze.rs` L468-L481):
 * the text of each cloze with the number, ", " between them, and one only when all are the same.
 */
export function clozeAnswer(text: string, number: number): string {
  const found: string[] = [];
  const walk = (nodes: Node[]) =>
    nodes.forEach((n) => {
      if (typeof n === "string") return;
      if (n.numbers.includes(number)) found.push(n.nodes.map((inner) => (typeof inner === "string" ? inner : render(inner, number, false).html)).join(""));
      walk(n.nodes);
    });
  walk(parse(text));
  return new Set(found).size === 1 ? found[0] : found.join(", ");
}

/** The card numbers a field makes, like Anki's `cloze_numbers_in_string`. */
export function clozeNumbers(text: string): Set<number> {
  const numbers = new Set<number>();
  const walk = (nodes: Node[]) =>
    nodes.forEach((n) => {
      if (typeof n === "string") return;
      n.numbers.filter((x) => x > 0).forEach((x) => numbers.add(x));
      walk(n.nodes);
    });
  walk(parse(text));
  return numbers;
}

/** Every cloze of a field that starts with text, at any depth, with its numbers. An image occlusion shape is one such cloze. */
export function clozeTexts(text: string): { numbers: number[]; text: string }[] {
  const out: { numbers: number[]; text: string }[] = [];
  const walk = (nodes: Node[]) =>
    nodes.forEach((n) => {
      if (typeof n === "string") return;
      if (typeof n.nodes[0] === "string") out.push({ numbers: n.numbers, text: n.nodes[0] });
      walk(n.nodes);
    });
  walk(parse(text));
  return out;
}

/**
 * The text of a field with its clozes taken out and their words kept, for a card banki cannot show.
 * Like Anki's `strip_clozes` (`cloze.rs` L542-L544), but it reads nested clozes. An image occlusion shape has no words.
 */
export function unwrapClozes(text: string): string {
  const isShape = (n: Cloze) => typeof n.nodes[0] === "string" && n.nodes[0].startsWith(IMAGE_OCCLUSION);
  const words = (nodes: Node[]): string => nodes.map((n) => (typeof n === "string" ? n : isShape(n) ? "" : words(n.nodes))).join("");
  return words(parse(text));
}

/**
 * One closed cloze and where it is in the text: `from` to `to` is the whole of it, `body` to `bodyEnd` what it
 * hides. `hint` is null with no hint. `tail`: the hint is the last part before `}}`, so it can be changed alone.
 */
export type ClozeSpan = { numbers: number[]; from: number; body: number; bodyEnd: number; to: number; hint: string | null; tail: boolean };

/** The clozes of a text in the order they open, and how many never close (Anki drops those with their text). */
export function clozeSpans(text: string): { spans: ClozeSpan[]; unclosed: number } {
  const open: Cloze[] = [];
  const top = parse(text, open);
  const spans: ClozeSpan[] = [];
  const walk = (nodes: Node[]) =>
    nodes.forEach((n) => {
      if (typeof n === "string") return;
      const { numbers, from, body, hintAt, end, hint } = n;
      const tail = hint === null || hintAt + 2 + hint.length === end;
      spans.push({ numbers, from, body, bodyEnd: hint !== null && tail ? hintAt : end, to: end + 2, hint, tail });
      walk(n.nodes);
    });
  walk(top);
  // Clozes inside one that never closes are dropped with it, as `parse` drops them.
  return { spans: spans.sort((a, b) => a.from - b.from), unclosed: open.length };
}
