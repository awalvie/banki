/*
 * A pronunciation on a card, "/ˈhʉːs/" or "[hʉːs]", shows as in a dictionary: smaller than the word, and in one font
 * that has every sign. The fonts of banki miss some of them, so the device would fill in others, one by one.
 */

/** Between slashes or square brackets, with no other text against it. */
const SPOKEN = /(?<![^\s(,;])(?:\/[^/\n]{1,80}\/|\[[^[\]\n]{1,80}\])(?![^\s),;.])/gu;
/** Signs that only a pronunciation has: the phonetic letters, the length and stress marks. So "/etc/" and "[1]" are plain text. */
const PHONETIC = /[\u0250-\u02af\u02c8\u02cc\u02d0\u02d1\u03b8\u03b2\u03c7]/u;

/** The pronunciations in a text, as [start, end]. */
export const pronunciations = (text: string): [number, number][] =>
  [...text.matchAll(SPOKEN)].filter(([said]) => PHONETIC.test(said)).map((m) => [m.index, m.index + m[0].length]);

/** The tone of a word at the start, 1 or 2, is a small raised number (Norwegian and Swedish), also when it was typed as a plain one. */
export const raiseTone = (said: string) => said.replace(/^([/[])([12])(?=\p{L}|[\u02c8\u02cc])/u, (_, open: string, tone: string) => open + (tone === "1" ? "¹" : "²"));

const BLOCKS = new Set(["BODY", "DIV", "P", "LI", "TD", "TH", "BLOCKQUOTE", "CENTER"]);

/** The nearest sibling that is not only white space. */
function sibling(node: Node, way: "previousSibling" | "nextSibling"): Node | null {
  let at = node[way];
  while (at?.nodeType === 3 && !at.textContent?.trim()) at = at[way];
  return at;
}

/**
 * A pronunciation with a line of its own is a block. If not, its line is as high as one of the large word, and a card
 * with sounds gets too tall for the window. The line break after it goes: a block ends its own line.
 */
function ownLine(span: HTMLElement) {
  let node: HTMLElement = span;
  while (node.parentElement && !BLOCKS.has(node.parentElement.tagName) && !sibling(node, "previousSibling") && !sibling(node, "nextSibling")) node = node.parentElement;
  if (!node.parentElement || !BLOCKS.has(node.parentElement.tagName)) return;
  const edge = (at: Node | null) => !at || at.nodeName === "BR" || BLOCKS.has(at.nodeName);
  const next = sibling(node, "nextSibling");
  if (!edge(sibling(node, "previousSibling")) || !edge(next)) return;
  span.classList.add("is-line");
  if (next?.nodeName === "BR") (next as HTMLElement).remove();
}

/** Puts each pronunciation of cleaned card markup in a `<span class="bk-say">`. Alone on its side, it is what the card asks, so it stays big. */
export function markPronunciations(body: HTMLElement) {
  const document = body.ownerDocument;
  for (const sup of body.querySelectorAll("sup")) {
    const before = sup.previousSibling?.textContent ?? "";
    if (/^[12]$/.test(sup.textContent) && /[/[]$/.test(before)) sup.replaceWith(sup.textContent === "1" ? "¹" : "²");
  }
  body.normalize();
  const texts: Text[] = [];
  const walker = document.createTreeWalker(body, 4 /* NodeFilter.SHOW_TEXT */);
  while (walker.nextNode()) texts.push(walker.currentNode as Text);
  for (const text of texts) {
    if (text.parentElement?.closest("pre, code, rt")) continue;
    // From the end, so that the places before stay right.
    for (const [from, to] of pronunciations(text.data).reverse()) {
      const said = text.splitText(from);
      said.splitText(to - from);
      const span = document.createElement("span");
      span.className = said.data.trim() === body.textContent.trim() ? "bk-say is-alone" : "bk-say";
      span.textContent = raiseTone(said.data);
      said.replaceWith(span);
    }
  }
  for (const span of body.querySelectorAll<HTMLElement>(".bk-say:not(.is-alone)")) ownLine(span);
}
