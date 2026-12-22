import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * A scroll position near `top` that cuts no line, picture or button of the question at the top edge of the face.
 * It goes past the cut one, even a little past the end of the scroll (`max`): the caller then makes that room.
 * If that takes more than `spare`, as for a large picture, `top` stays: the answer must not go out of view.
 */
function clearTop(face: HTMLElement, question: Element, top: number, max: number, spare: number): number {
  const origin = face.getBoundingClientRect().top - face.scrollTop;
  const boxes: [number, number][] = [];
  const range = document.createRange();
  const nodes = document.createTreeWalker(question, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
    // A formula is one box, as a picture is: a cut between its rows would cut it.
    if (node instanceof Element && node.localName === "math") {
      const r = node.getBoundingClientRect();
      boxes.push([r.top - origin, r.bottom - origin]);
    } else if (node instanceof Text && node.data.trim() && !node.parentElement!.closest("math")) {
      // A line is as tall as its line height, not as the rectangle of its letters.
      const line = parseFloat(getComputedStyle(node.parentElement!).lineHeight);
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) {
        const middle = (r.top + r.bottom) / 2 - origin;
        boxes.push([middle - (line || r.height) / 2, middle + (line || r.height) / 2]);
      }
    } else if (node instanceof HTMLImageElement || node instanceof HTMLVideoElement || node instanceof HTMLButtonElement) {
      const r = node.getBoundingClientRect();
      boxes.push([r.top - origin, r.bottom - origin]);
    }
  }
  const cut = (at: number) => boxes.filter(([from, to]) => from < at - 1 && to > at + 1);
  let down = top;
  while (cut(down).length > 0) down = Math.ceil(Math.max(...cut(down).map(([, to]) => to)));
  return down <= max + spare ? down : top;
}

/**
 * Keeps the card face in step with its content. On a wide window, code, a table or a formula that does not fit widens the panel.
 * The answer's room is held only when question and answer both fit; if not, the face gets `bk-tall` and starts at the top.
 * On the flip of a tall card the wavy rule scrolls into view. On a wide window that scroll cuts no line of the question.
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
    // The window turns, a picture loads, the editor changes the text.
    const sizes = new ResizeObserver(() => fit(face));
    const watch = () => {
      sizes.disconnect();
      for (const el of [face, ...face.querySelectorAll(".bk-word, .bk-answer, img, video")]) sizes.observe(el);
    };
    watch();
    const content = new MutationObserver(watch);
    content.observe(face, { childList: true, subtree: true });
    return () => {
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
    const style = getComputedStyle(face);
    let top = face.scrollTop + rule.getBoundingClientRect().top - face.getBoundingClientRect().top - parseFloat(style.paddingTop);
    // --face-max is set on wide windows only (review.css).
    const question = face.querySelector(".bk-word");
    if (question && style.getPropertyValue("--face-max")) {
      const max = face.scrollHeight - face.clientHeight;
      const padding = parseFloat(style.paddingTop);
      top = clearTop(face, question, Math.min(top, max), max, 2 * padding);
      const room = Math.ceil(top - max);
      if (room > 0) {
        face.style.paddingBottom = `${parseFloat(style.paddingBottom) + room}px`;
        face.dataset.room = String(room);
      }
    }
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    face.scrollTo({ top, behavior: still ? "auto" : "smooth" });
  }, [face, card, flipped, fit]);

  return setFace;
}
