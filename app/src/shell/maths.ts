/*
 * Finds the maths in cleaned card text that is on the page, and draws it. The marks and their rules are in
 * `engine/maths.ts`; here they are laid over the DOM. A formula keeps its source text until it is drawn, and
 * for good when it cannot be drawn.
 */
import { findMaths, formulaOf, type Formula, type MathsMark } from "../engine";
import { renderMaths, type Temml } from "./maths-render";

/** `\ce` and `\pu` come from mhchem, Temml's add-on for chemistry. */
export const needsChemistry = (tex: string): boolean => /\\(?:ce|pu)(?![a-zA-Z])/.test(tex);

export type Maths = Formula & {
  /** Draws the formula in place of its source. False: the source stays. */
  draw: (temml: Temml) => boolean;
};

// Signs for what is in the way of the text. Private use characters, taken out of card text first.
const OTHER = "\uE000";
const OPEN = "\uE001";
const CLOSE = "\uE002";
const BLANK = "\uE003";
const SIGNS = /[\uE000-\uE003]/g;

/** How `engine/cloze.ts` labels a blank with a hint. */
const HINT = "blank, hint: ";

const BREAKS = new Set(["div", "p"]);
/** MathJax does not look for maths in code. */
const CODE = new Set(["pre", "code"]);

type Flat = {
  text: string;
  /** Where each text node starts in `text`, in order. */
  nodes: { node: Text; at: number }[];
  code: [number, number][];
  /** The hint of each blank, by its place. null: no hint. */
  hints: Map<number, string | null>;
};

/** The card text as one string, with a line break for `br`, and signs for tags and for clozes. */
function flatten(root: Element): Flat {
  const flat: Flat = { text: "", nodes: [], code: [], hints: new Map() };
  const walk = (parent: Node) => {
    for (const node of parent.childNodes) {
      if (node instanceof Text) {
        flat.nodes.push({ node, at: flat.text.length });
        flat.text += node.data.replace(SIGNS, "\uFFFD").replace(/\u00a0/g, " ");
        continue;
      }
      if (!(node instanceof Element)) continue;
      const name = node.localName;
      if (name === "br") flat.text += "\n";
      else if (name === "wbr") continue;
      else if (node.classList.contains("cloze-blank")) {
        const label = node.getAttribute("aria-label") ?? "";
        // From the label: the text of the blank has the brackets of the hint too.
        flat.hints.set(flat.text.length, label.startsWith(HINT) ? label.slice(HINT.length) : null);
        flat.text += BLANK;
      } else if (node.classList.contains("cloze")) {
        flat.text += OPEN;
        walk(node);
        flat.text += CLOSE;
      } else {
        const from = flat.text.length;
        flat.text += BREAKS.has(name) ? `\n${OTHER}` : OTHER;
        walk(node);
        flat.text += BREAKS.has(name) ? `${OTHER}\n` : OTHER;
        if (CODE.has(name)) flat.code.push([from, flat.text.length]);
      }
    }
  };
  walk(root);
  return flat;
}

/** A hint is TeX when it looks like TeX, as in Anki; words are set as words. */
const hintTex = (hint: string | null) => (hint === null ? "\\text{•••}" : /[\\^_{}]/.test(hint) ? hint : `\\text{${hint.replace(/[#$%&~]/g, "\\$&")}}`);

/** The formula of a mark, or null when it stays as text. */
function formula(mark: MathsMark, flat: Flat): Formula | null {
  const [from, body] = [mark.from, mark.body];
  const latex = mark.kind === "latex" || mark.kind === "dollar" || mark.kind === "dollars";
  // MathJax needs its formula in one run of text. Anki reads LaTeX with the tags taken out.
  if (!latex && (body.includes(OTHER) || flat.code.some(([a, b]) => from >= a && from < b))) return null;
  // Each cloze that starts in the formula ends in it.
  let open = 0;
  for (const c of body) {
    if (c === OPEN) open++;
    else if (c === CLOSE && --open < 0) return null;
  }
  if (open !== 0) return null;
  const blanks = (i: number) => hintTex(flat.hints.get(mark.bodyAt + i) ?? null);
  const marked = body.replace(SIGNS, (sign, i: number) =>
    sign === OPEN ? "\\class{cloze}{" : sign === CLOSE ? "}" : sign === BLANK ? `\\class{cloze cloze-blank}{${blanks(i)}}` : "",
  );
  const found = formulaOf({ ...mark, body: marked });
  if (found) return found;
  // A cloze around the `$` of a [latex] block: the block is read without it.
  return formulaOf({ ...mark, body: body.replace(SIGNS, (sign, i: number) => (sign === BLANK ? blanks(i) : "")) });
}

/** The text node and offset of a place in the flat text. The mark's own characters are always in a text node. */
function placeOf(flat: Flat, at: number): [Text, number] {
  let low = 0;
  for (let high = flat.nodes.length - 1; low < high; ) {
    const mid = (low + high + 1) >> 1;
    if (flat.nodes[mid].at <= at) low = mid;
    else high = mid - 1;
  }
  return [flat.nodes[low].node, at - flat.nodes[low].at];
}

/** The signs right after a formula go with it, so that a line does not start with a lone "?". */
function keepPunctuation(host: Element) {
  const after = host.nextSibling;
  const signs = after instanceof Text ? /^[?!.,;:)\]]+/.exec(after.data) : null;
  if (!signs) return;
  (after as Text).deleteData(0, signs[0].length);
  host.append(signs[0]);
  host.classList.add("bk-maths-joined");
}

/** Puts each formula of the card in an element of its own. The source text stays in it until `draw`. */
export function markMaths(root: Element): Maths[] {
  // Most cards have no maths: then the page is not walked at all.
  if (!/\\[([]|\[(\$|latex\])/i.test(root.textContent ?? "")) return [];
  const flat = flatten(root);
  const found: { mark: MathsMark; formula: Formula }[] = [];
  findMaths(flat.text, (mark) => {
    const read = formula(mark, flat);
    if (read) found.push({ mark, formula: read });
    return read !== null;
  });
  const owner = root.ownerDocument;
  // From the last one, so that the places before it stay as they are.
  return found
    .reverse()
    .map(({ mark, formula: { tex, display } }): Maths => {
      const range = owner.createRange();
      // The end first: a split of the start node would move it.
      range.setEnd(...placeOf(flat, mark.to - 1));
      range.setEnd(range.endContainer, range.endOffset + 1);
      range.setStart(...placeOf(flat, mark.from));
      const host = owner.createElement("span");
      host.className = display ? "bk-maths bk-maths-block" : "bk-maths";
      host.append(range.extractContents());
      range.insertNode(host);
      return {
        tex,
        display,
        draw: (temml) => {
          const math = renderMaths(temml, tex, display, owner);
          if (!math) return false;
          host.replaceChildren(math);
          if (!display) keepPunctuation(host);
          return true;
        },
      };
    })
    .reverse();
}
