/**
 * Sets `data-more` on a box that scrolls while there is more under what it shows. The style gives its bottom edge a
 * soft fade (`base.css`). The web and the phone app's card face use it. Returns how to stop.
 */
export function watchMore(box: HTMLElement): () => void {
  // Room under the last line is nothing to read: a box that hides only its own padding does not fade.
  const read = () => box.toggleAttribute("data-more", box.scrollHeight - box.scrollTop - box.clientHeight > 1 + parseFloat(getComputedStyle(box).paddingBottom));
  const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(read);
  const watch = () => {
    sizes?.disconnect();
    for (const el of [box, ...box.children]) sizes?.observe(el);
    read();
  };
  const content = new MutationObserver(watch);
  content.observe(box, { childList: true, subtree: true });
  box.addEventListener("scroll", read, { passive: true });
  watch();
  return () => {
    sizes?.disconnect();
    content.disconnect();
    box.removeEventListener("scroll", read);
  };
}
