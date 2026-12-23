import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { fittedSize } from "./card-size";
import { watchMore } from "./more-below";

/** The room that stays under the answer when the card does not need to scroll to show it. */
const UNDER = 8;

/** Every line, formula, picture and button of the question: from where to where each stands in the scroll. */
function boxesOf(face: HTMLElement, question: Element[]): [number, number][] {
  const origin = face.getBoundingClientRect().top - face.scrollTop;
  const boxes: [number, number][] = [];
  const range = document.createRange();
  const add = (node: Node) => {
    // A formula is one box, as a picture is: a cut between its rows would cut it.
    if (node instanceof Element && (node.localName === "math" || node.matches("img, video, button, .bk-occ"))) {
      const r = node.getBoundingClientRect();
      boxes.push([r.top - origin, r.bottom - origin]);
    } else if (node instanceof Text && node.data.trim() && !node.parentElement!.closest("math, button")) {
      // A line is as tall as its line height, not as the rectangle of its letters.
      const style = getComputedStyle(node.parentElement!);
      const size = parseFloat(style.fontSize);
      const line = parseFloat(style.lineHeight);
      // In tight lines the letters hang under the line box.
      const hang = line < 1.2 * size ? 0.1 * size : 0;
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) {
        const middle = (r.top + r.bottom) / 2 - origin + hang;
        boxes.push([middle - (line || r.height) / 2, middle + (line || r.height) / 2]);
      }
    }
  };
  for (const part of question) {
    add(part);
    const nodes = document.createTreeWalker(part, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let node = nodes.nextNode(); node; node = nodes.nextNode()) add(node);
  }
  return boxes;
}

/**
 * Where the card scrolls to when the answer of a card that does not fit shows (DESIGN.md, "Cards always fit"):
 * 1. The answer is in view from the start: nowhere.
 * 2. Pictures of the question can give up the room that is missing and keep half their height: they get smaller,
 *    and the card does not move.
 * 3. Else the wavy rule goes to the top, as far as the card scrolls.
 * 4. A line, formula or picture of the question is never cut at the top edge. When it would be, the card stops
 *    over it if the whole answer stays in view, else goes past it, with room added under the answer.
 */
function stopFor(face: HTMLElement, rule: Element): number {
  const style = getComputedStyle(face);
  const max = face.scrollHeight - face.clientHeight;
  const end = face.scrollHeight - parseFloat(style.paddingBottom);
  const least = Math.ceil(end + UNDER - face.clientHeight);
  if (least <= 0) return 0;
  const pictures = [...face.querySelectorAll<HTMLImageElement>(".bk-word img")].map((img) => [img, img.getBoundingClientRect().height] as const);
  const tall = pictures.reduce((sum, [, height]) => sum + height, 0);
  if (least <= tall / 2) {
    for (const [img, height] of pictures) img.style.maxHeight = `${Math.floor(height * (1 - least / tall))}px`;
    return 0;
  }
  const toRule = face.scrollTop + rule.getBoundingClientRect().top - face.getBoundingClientRect().top - parseFloat(style.paddingTop);
  const wanted = Math.min(toRule, max);
  // What stands before the answer's part of the card: the question, its pictures and its buttons.
  const answer = rule.parentElement!;
  const boxes = boxesOf(face, [...face.children].filter((part) => part.compareDocumentPosition(answer) & Node.DOCUMENT_POSITION_FOLLOWING && !part.contains(answer)));
  const cut = (at: number) => boxes.filter(([from, to]) => from < at - 1 && to > at + 1);
  let up = wanted;
  while (cut(up).length > 0) up = Math.floor(Math.min(...cut(up).map(([from]) => from)));
  if (up === wanted || up >= least) return Math.max(0, up);
  let down = wanted;
  while (cut(down).length > 0) down = Math.ceil(Math.max(...cut(down).map(([, to]) => to)));
  return down;
}

/** The smallest a long word makes a side, in rem: the size of a long text, which still reads well. */
const FLOOR_REM = 1.5;

/**
 * No word breaks: each side of the card goes down in size until its longest word fits, and no lower than the floor.
 * The two sides of a cloze card take one size, so the text does not jump on the flip.
 */
function fitWords(face: HTMLElement) {
  const words = [...face.querySelectorAll<HTMLElement>(".bk-word")];
  // The unseen side of a cloze is not displayed on a phone. It is measured too.
  const unseen = [...face.querySelectorAll<HTMLElement>(".bk-stack > .bk-reserve")];
  for (const el of unseen) el.style.display = "block";
  for (const word of words) {
    word.style.removeProperty("font-size");
    word.style.overflowWrap = "normal";
  }
  const floor = FLOOR_REM * parseFloat(getComputedStyle(document.documentElement).fontSize);
  // Large text on an Android phone: a computed size has the phone's factor in it, and a size that is set gets the
  // factor again. Without this the word comes out larger, not smaller.
  let zoom = 1;
  if (words[0]) {
    words[0].style.fontSize = "100px";
    zoom = parseFloat(getComputedStyle(words[0]).fontSize) / 100 || 1;
    words[0].style.removeProperty("font-size");
  }
  let least = Infinity;
  let shrunk = false;
  for (const word of words) {
    if (word.clientWidth === 0) continue;
    const size = parseFloat(getComputedStyle(word).fontSize);
    const fitted = fittedSize(size, word.scrollWidth, word.clientWidth, floor);
    shrunk ||= fitted < size;
    least = Math.min(least, fitted);
  }
  for (const word of words) {
    word.style.removeProperty("overflow-wrap");
    if (shrunk) word.style.fontSize = `${least / zoom}px`;
  }
  for (const el of unseen) el.style.removeProperty("display");
}

/**
 * Keeps the card face in step with its content. On a wide window, code, a table or a formula that does not fit widens the panel.
 * The answer's room is held only when question and answer both fit; if not, the face gets `bk-tall` and starts at the top.
 * On the flip of a tall card the answer scrolls into view (`stopFor`).
 * `card` names the card on screen. `flipped` is true when its answer shows under the question.
 */
export function useCardFit(card: string, flipped: boolean) {
  const [face, setFace] = useState<HTMLDivElement | null>(null);
  const scrolled = useRef("");

  const fit = useCallback((el: HTMLElement) => {
    // Measure with the answer's room in place.
    el.classList.remove("bk-tall");
    // A formula in a line that is wider than the card gets a line of its own, which scrolls.
    for (const host of el.querySelectorAll<HTMLElement>(".bk-maths:not(.bk-maths-block)")) {
      const math = host.querySelector("math");
      const room = host.closest<HTMLElement>(".bk-word, .bk-answer")?.clientWidth ?? 0;
      host.classList.toggle("bk-maths-wide", !!math && math.getBoundingClientRect().width > room + 1);
    }
    // Width first: it changes how tall the text is.
    const panel = el.closest<HTMLElement>(".bk-panel");
    panel?.style.removeProperty("--grow");
    const over = Math.max(0, ...Array.from(el.querySelectorAll("pre, table, .bk-maths-block, .bk-maths-wide"), (box) => box.scrollWidth - box.clientWidth));
    if (over > 0) panel?.style.setProperty("--grow", `${over + 1}px`);
    // Then the size of the words: it too changes how tall the text is.
    fitWords(el);
    // The room that the flip added under the answer (below) is not content.
    const tall = el.scrollHeight - Number(el.dataset.room ?? 0) > el.clientHeight + 1;
    el.classList.toggle("bk-tall", tall);
    // What scrolls must be in reach of the keyboard too.
    for (const box of [el, ...el.querySelectorAll<HTMLElement>("pre, table, .bk-maths-block, .bk-maths-wide")]) {
      if (box.scrollHeight > box.clientHeight + 1 || box.scrollWidth > box.clientWidth + 1) box.tabIndex = 0;
      else box.removeAttribute("tabindex");
    }
  }, []);

  // Before the paint, so a new card does not show at the last card's width first.
  useLayoutEffect(() => {
    if (!face) return;
    fit(face);
    // The fonts can come after the card, and they change how wide a word is.
    void document.fonts?.ready.then(() => face.isConnected && fit(face));
    // The window turns, a picture loads, the editor changes the text.
    const sizes = new ResizeObserver(() => fit(face));
    const watch = () => {
      sizes.disconnect();
      for (const el of [face, ...face.querySelectorAll(".bk-word, .bk-answer, img, video")]) sizes.observe(el);
    };
    watch();
    const content = new MutationObserver(watch);
    content.observe(face, { childList: true, subtree: true });
    // After the observers above, so it reads the card as they leave it: browsers call them in the order they are made.
    const stopWatching = watchMore(face);
    return () => {
      stopWatching();
      sizes.disconnect();
      content.disconnect();
    };
  }, [face, fit]);

  useEffect(() => {
    if (!face) return;
    if (!flipped) {
      scrolled.current = "";
      face.style.removeProperty("padding-bottom");
      delete face.dataset.room;
      return;
    }
    fit(face);
    const rule = face.querySelector(".bk-rule");
    if (scrolled.current === card || !rule || !face.classList.contains("bk-tall")) return;
    scrolled.current = card;
    const top = stopFor(face, rule);
    const room = Math.ceil(top - (face.scrollHeight - face.clientHeight));
    if (room > 0) {
      face.style.paddingBottom = `${parseFloat(getComputedStyle(face).paddingBottom) + room}px`;
      face.dataset.room = String(room);
    }
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    face.scrollTo({ top, behavior: still ? "auto" : "smooth" });
  }, [face, card, flipped, fit]);

  return setFace;
}
