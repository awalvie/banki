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
 */

type Node = string | Cloze;
type Cloze = { numbers: number[]; nodes: Node[]; hint: string | null };

const MAX_OPEN = 10;
const OPEN = /^\{\{c([\d,]*)::/;

const parseNumbers = (list: string): number[] =>
  [...new Set(list.split(",").flatMap((s) => (/^\d+$/.test(s) ? [Number(s)] : [])))].sort((a, b) => a - b);

/** Anki's `parse_text_with_clozes`. */
function parse(text: string): Node[] {
  const out: Node[] = [];
  const open: Cloze[] = [];
  const add = (node: Node) => (open.length ? open[open.length - 1].nodes : out).push(node);
  const addText = (chunk: string) => {
    if (chunk === "") return;
    const cloze = open[open.length - 1];
    if (!cloze) return void out.push(chunk);
    if (!chunk.startsWith("image-occlusion:")) {
      const cut = chunk.indexOf("::");
      if (cut >= 0) {
        cloze.hint = chunk.slice(cut + 2);
        chunk = chunk.slice(0, cut);
      }
    }
    cloze.nodes.push(chunk);
  };
  let i = 0;
  let from = 0;
  const flush = () => {
    addText(text.slice(from, i));
    from = i;
  };
  while (i < text.length) {
    const rest = text.slice(i);
    const opening = OPEN.exec(rest);
    const numbers = opening ? parseNumbers(opening[1]) : [];
    if (opening && numbers.length > 0) {
      flush();
      if (open.length < MAX_OPEN) open.push({ numbers, nodes: [], hint: null });
      i += opening[0].length;
      from = i;
    } else if (rest.startsWith("}}")) {
      flush();
      const done = open.pop();
      if (done) add(done);
      else out.push("}}");
      i += 2;
      from = i;
    } else i += 1;
  }
  flush();
  return out;
}

const BLANK = "•••";

/** Anki's `reveal_cloze`, with `question` for the front. */
function render(cloze: Cloze, number: number, question: boolean, found: { active: boolean }): string {
  const active = cloze.numbers.includes(number);
  found.active ||= active;
  if (active && question) {
    // The blank hides everything inside, but an inner cloze still counts as found.
    cloze.nodes.forEach((n) => typeof n !== "string" && render(n, number, question, found));
    return `<span class="cloze cloze-blank">${cloze.hint ?? BLANK}</span>`;
  }
  const inside = cloze.nodes.map((n) => (typeof n === "string" ? n : render(n, number, question, found))).join("");
  return active ? `<span class="cloze">${inside}</span>` : inside;
}

/** The HTML of a cloze field for card `number` (1 is the first). `question` is the front. Empty when no cloze has the number. */
export function revealCloze(text: string, number: number, question: boolean): string {
  const found = { active: false };
  const html = parse(text).map((n) => (typeof n === "string" ? n : render(n, number, question, found))).join("");
  return found.active ? html : "";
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
 * Anki's `strip_clozes` (L542-L544, with the regex at L28). An image occlusion shape has no words.
 */
export function unwrapClozes(text: string): string {
  return text
    .replace(/\{\{c[\d,]+::image-occlusion:.*?\}\}/gs, "")
    .replace(/\{\{c[\d,]+::(.*?)(::.*?)?\}\}/gs, "$1");
}
