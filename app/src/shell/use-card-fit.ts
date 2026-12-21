import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Keeps the card face in step with its content. The answer's room is held only when question and answer both fit;
 * if not, the face gets `bk-tall` and starts at the top. On the flip of a tall card the wavy rule scrolls into view.
 * `card` names the card on screen. `flipped` is true when its answer shows under the question.
 */
export function useCardFit(card: string, flipped: boolean) {
  const [face, setFace] = useState<HTMLDivElement | null>(null);
  const scrolled = useRef("");

  const fit = useCallback((el: HTMLElement) => {
    // Measure with the answer's room in place.
    el.classList.remove("bk-tall");
    el.classList.toggle("bk-tall", el.scrollHeight > el.clientHeight + 1);
    // What scrolls must be in reach of the keyboard too.
    for (const box of [el, ...el.querySelectorAll<HTMLElement>("pre, table")]) {
      if (box.scrollHeight > box.clientHeight + 1 || box.scrollWidth > box.clientWidth + 1) box.tabIndex = 0;
      else box.removeAttribute("tabindex");
    }
  }, []);

  useEffect(() => {
    if (!face) return;
    fit(face);
    // The window turns, a picture loads, the editor changes the text.
    const sizes = new ResizeObserver(() => fit(face));
    const watch = () => {
      sizes.disconnect();
      for (const el of [face, ...face.querySelectorAll(".bk-word, .bk-answer, img")]) sizes.observe(el);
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
      return;
    }
    fit(face);
    const rule = face.querySelector(".bk-rule");
    if (scrolled.current === card || !rule || !face.classList.contains("bk-tall")) return;
    scrolled.current = card;
    const gap = parseFloat(getComputedStyle(face).paddingTop);
    const top = face.scrollTop + rule.getBoundingClientRect().top - face.getBoundingClientRect().top - gap;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    face.scrollTo({ top, behavior: still ? "auto" : "smooth" });
  }, [face, card, flipped, fit]);

  return setFace;
}
