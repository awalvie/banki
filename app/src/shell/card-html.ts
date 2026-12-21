import DOMPurify from "dompurify";
import { mediaName, mediaRefs, stripSounds } from "../engine";

/** A src or href that points at a card's own media (a plain file name) or an inline image. Anything else is remote or active. */
const isLocal = (value: string) => {
  const v = value.trim();
  if (/^data:image\/(png|jpe?g|gif|webp|avif);/i.test(v)) return true;
  return v !== "" && !v.startsWith("//") && !v.startsWith("/") && !/^[a-z][a-z0-9+.-]*:/i.test(v);
};

/** Every attribute that can hold a URL. Each one passes `isLocal`, or it goes. */
const URL_ATTRS = ["src", "href", "xlink:href", "poster", "background", "data", "action", "formaction", "srcset", "cite", "ping"];

const purify = DOMPurify();
purify.addHook("afterSanitizeAttributes", (node) => {
  for (const attr of URL_ATTRS) {
    const value = node.getAttribute(attr);
    if (value !== null && !isLocal(value)) node.removeAttribute(attr);
  }
});

/**
 * Card text is HTML from an Anki deck. This keeps the text and plain markup, and drops scripts, event handlers, frames, forms, styles,
 * SVG and MathML (they load other files by their own attributes) and any remote content.
 */
export const cleanCardHtml = (html: string): string =>
  purify.sanitize(html, {
    FORBID_TAGS: ["script", "iframe", "form", "style", "object", "embed", "link", "meta", "base", "input", "button", "textarea", "select", "svg", "math"],
    FORBID_ATTR: ["style", "srcset", "action", "formaction", "poster", "background"],
    ALLOW_DATA_ATTR: false,
  });

/** `[sound:file.mp3]` marks are not markup. This takes them out of the text and lists the file names. */
export const takeSounds = (html: string): { html: string; sounds: string[] } => ({ html: stripSounds(html), sounds: soundNames(html) });

/** The sound file names in card text, in order. */
export const soundNames = (html: string): string[] => mediaRefs(html).sounds;

const parse = (clean: string) => new DOMParser().parseFromString(clean, "text/html").body;

/** The stored files that cleaned card text shows as images: local names, not remote or inline ones. */
export const imageNames = (clean: string): string[] =>
  [...parse(clean).querySelectorAll("img[src]")].flatMap((img) => {
    const src = img.getAttribute("src") ?? "";
    return src.startsWith("data:") ? [] : [mediaName(src)];
  });

/** The small picture on the placeholder of a missing image: a frame with a slash. */
const IMAGE_OFF = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="1.5"/><path d="M21 15l-5-5L7 19M3 3l18 18"/></svg>';

/**
 * Cleaned card text with each stored image name swapped for its object URL. A local image that is not stored becomes a
 * small placeholder, "Image missing: " and its alt text or file name, so nothing is fetched. `loaded` is false while the
 * store has not answered yet: such an image only loses its source.
 */
export function withMedia(clean: string, urls: Map<string, string>, loaded = true): string {
  const body = parse(clean);
  for (const img of body.querySelectorAll("img[src]")) {
    const src = img.getAttribute("src") ?? "";
    if (src.startsWith("data:")) continue;
    const name = mediaName(src);
    const url = urls.get(name);
    if (url) img.setAttribute("src", url);
    else if (!loaded) img.removeAttribute("src");
    else {
      const box = body.ownerDocument.createElement("span");
      box.className = "bk-missing";
      box.innerHTML = IMAGE_OFF;
      box.append(`Image missing: ${img.getAttribute("alt")?.trim() || name}`);
      img.replaceWith(box);
    }
  }
  return body.innerHTML;
}

/** The plain text of card text, on one line, cut to `max` characters with an ellipsis. For toasts and labels. */
export function previewText(html: string, max = 40): string {
  // A line break or a new block is a space between words.
  const spaced = stripSounds(html).replace(/<\/?(br|div|p|li|tr|hr|ul|ol)\b[^>]*>/gi, " $&");
  const root = purify.sanitize(spaced, { ALLOWED_TAGS: [], RETURN_DOM: true });
  const text = (root?.textContent ?? "").replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}
