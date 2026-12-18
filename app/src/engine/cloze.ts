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
 * Differences: the blank is "•••" and not "[...]". The hint shows in the blank without brackets. Anki's MathJax
 * rule (L131-L185: a `}}` inside `\( \)` or `\[ \]` does not close a cloze) is not here: banki does not show maths yet.
 * The wrapper spans are banki's own classes. Anki's `cloze-inactive` span is not needed.
 *
 * Which field holds the cloze, and which fields show under the answer, come from the note type's templates:
 * see `clozeLayout`.
 */

type Node = string | Cloze;
type Cloze = { numbers: number[]; nodes: Node[]; hint: string | null };

const MAX_OPEN = 10;
const IMAGE_OCCLUSION = "image-occlusion:";

const parseNumbers = (list: string): number[] =>
  [...new Set(list.split(",").flatMap((s) => (/^\d+$/.test(s) ? [Number(s)] : [])))].sort((a, b) => a - b);

/** Anki's `parse_text_with_clozes`. */
function parse(text: string): Node[] {
  const out: Node[] = [];
  const open: Cloze[] = [];
  const addText = (chunk: string) => {
    if (chunk === "") return;
    const cloze = open[open.length - 1];
    if (!cloze) return void out.push(chunk);
    if (!chunk.startsWith(IMAGE_OCCLUSION)) {
      const cut = chunk.indexOf("::");
      if (cut >= 0) {
        cloze.hint = chunk.slice(cut + 2);
        chunk = chunk.slice(0, cut);
      }
    }
    cloze.nodes.push(chunk);
  };
  // Opening marks and `}}`, in order. `lastIndex` is where the next search starts.
  const marks = /\{\{c([\d,]*)::|\}\}/g;
  let from = 0;
  for (let mark = marks.exec(text); mark; mark = marks.exec(text)) {
    const numbers = mark[0] === "}}" ? [] : parseNumbers(mark[1]);
    if (mark[0] !== "}}" && numbers.length === 0) continue;
    addText(text.slice(from, mark.index));
    from = marks.lastIndex;
    if (mark[0] !== "}}") {
      if (open.length < MAX_OPEN) open.push({ numbers, nodes: [], hint: null });
      continue;
    }
    const done = open.pop();
    if (!done) out.push("}}");
    else (open[open.length - 1]?.nodes ?? out).push(done);
  }
  addText(text.slice(from));
  return out;
}

const BLANK = "•••";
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
    return { html: `<span class="cloze cloze-blank" role="img" aria-label="${label}">${hint ?? BLANK}</span>`, active };
  }
  const inside = parts.map((p) => p.html).join("");
  return { html: own ? `<span class="cloze">${inside}</span>` : inside, active };
}

/** The HTML of a cloze field for card `number` (1 is the first). `question` is the front. Empty when no cloze has the number. */
export function revealCloze(text: string, number: number, question: boolean): string {
  const parts = parse(text).map((n): Shown => (typeof n === "string" ? { html: n, active: false } : render(n, number, question)));
  return parts.some((p) => p.active) ? parts.map((p) => p.html).join("") : "";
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

/**
 * The text of a field with its clozes taken out and their words kept, for a card banki cannot show.
 * Like Anki's `strip_clozes` (`cloze.rs` L542-L544), but it reads nested clozes. An image occlusion shape has no words.
 */
export function unwrapClozes(text: string): string {
  const isShape = (n: Cloze) => typeof n.nodes[0] === "string" && n.nodes[0].startsWith(IMAGE_OCCLUSION);
  const words = (nodes: Node[]): string => nodes.map((n) => (typeof n === "string" ? n : isShape(n) ? "" : words(n.nodes))).join("");
  return words(parse(text));
}

/** Where a cloze note keeps its text, and which fields show under the answer. Indexes into the note's fields. */
export type ClozeLayout = { text: number; extras: number[] };

/**
 * Anki shows a cloze with `{{cloze:Field}}` in the template (`template_filters.rs` L91: the `cloze` filter, and
 * `template.rs` L214-L219: a replacement is `filters:field`, and the field is the last part). So the cloze field
 * is the one that tag names, not the first field. The back template then shows other fields with a plain `{{Field}}`
 * (the stock type shows `Back Extra` that way: `notetype/stock.rs` L182-L183). Those are the extras, in the order the
 * back template has them. With no such tag banki reads the first field and shows no extras.
 */
export function clozeLayout(front: string, back: string, fieldNames: string[]): ClozeLayout {
  const replacements = (template: string) =>
    [...template.matchAll(/\{\{([^{}]*)\}\}/g)].flatMap(([, handle]) => {
      const start = handle.trim();
      if (/^[#/^!]/.test(start)) return [];
      const parts = start.split(":");
      return [{ key: parts[parts.length - 1], filters: parts.slice(0, -1) }];
    });
  const named = [...replacements(front), ...replacements(back)].find((r) => r.filters.includes("cloze"));
  const text = named ? fieldNames.indexOf(named.key) : -1;
  if (text < 0) return { text: 0, extras: [] };
  const extras = replacements(back)
    .filter((r) => r.filters.length === 0)
    .map((r) => fieldNames.indexOf(r.key))
    .filter((at, i, all) => at >= 0 && at !== text && all.indexOf(at) === i);
  return { text, extras };
}
