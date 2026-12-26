import DOMPurify from "dompurify";
import { ankiMathjax, mediaName, mediaRefs, safeMediaName, signMaths, stripSounds } from "../engine";
import { markPronunciations } from "./pronunciation";

/** An inline image. An `<img>` never runs the scripts of an SVG, and a data: address has no access to banki. */
const INLINE_IMAGE = /^data:image\/(png|jpe?g|gif|webp|avif|svg\+xml)[;,]/i;
/** A host that does not exist. An address that leaves it, or has a scheme of its own, is not a file name. */
const BASE = new URL("https://card.invalid/");

/**
 * The only address banki resolves: the `src` of an image that is inline, or a plain file name of the deck's media.
 * The browser's own URL parser reads the address, so backslashes and line breaks cannot hide another host.
 */
const isOwnImage = (value: string) => {
  const v = value.trim();
  if (INLINE_IMAGE.test(v)) return true;
  // As the URL parser does: no tabs and line breaks anywhere, no spaces and control characters in front.
  if (/^[a-z][a-z0-9+.-]*:/i.test(v.replace(/[\t\n\r]/g, "").replace(/^[\u0000-\u0020]+/, ""))) return false;
  try {
    if (new URL(v, BASE).origin !== BASE.origin) return false;
  } catch {
    return false;
  }
  return safeMediaName(mediaName(v)) !== null;
};

/** Every attribute that can hold a URL. All go, but the `src` of an image of the card. */
const URL_ATTRS = ["src", "href", "xlink:href", "poster", "background", "data", "action", "formaction", "srcset", "lowsrc", "cite", "ping"];

const purify = DOMPurify();
purify.addHook("afterSanitizeAttributes", (node) => {
  for (const attr of URL_ATTRS) {
    const value = node.getAttribute(attr);
    if (value !== null && !(attr === "src" && node.nodeName === "IMG" && isOwnImage(value))) node.removeAttribute(attr);
  }
});

/**
 * Card text is HTML from an Anki deck. This keeps the text and plain markup, and drops scripts, event handlers, frames, forms, styles,
 * SVG and MathML (they load other files by their own attributes) and every address but the card's own images.
 */
export const cleanCardHtml = (html: string): string =>
  purify.sanitize(html, {
    FORBID_TAGS: ["script", "iframe", "form", "style", "object", "embed", "link", "meta", "base", "input", "button", "textarea", "select", "svg", "math"],
    FORBID_ATTR: ["style", "srcset", "action", "formaction", "poster", "background"],
    ALLOW_DATA_ATTR: false,
  });

/** Empty lines and spaces at the end of card text. */
const EMPTY_END = /(?:\s|&nbsp;|<br\s*\/?>)+$/i;

/**
 * `[sound:file.mp3]` marks are not markup. This takes them out of the text and lists the file names. A mark often has
 * a line of its own at the end: that line goes too, or it is a hole over the play button.
 */
export const takeSounds = (html: string): { html: string; sounds: string[] } => {
  const sounds = soundNames(html);
  return { html: sounds.length > 0 ? stripSounds(html).replace(EMPTY_END, "") : html, sounds };
};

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
 * store has not answered yet: such an image only loses its source. Pronunciations are marked too.
 */
export function withMedia(clean: string, urls: Map<string, string>, loaded = true): string {
  const body = parse(clean);
  markPronunciations(body);
  for (const img of body.querySelectorAll("img[src]")) {
    const named = img.getAttribute("alt")?.trim();
    // Anki decks rarely name their pictures. A screen reader still has to hear that one is there.
    if (!img.hasAttribute("alt")) img.setAttribute("alt", "Picture");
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
      box.append(`Image missing: ${named || name}`);
      img.replaceWith(box);
    }
  }
  return body.innerHTML;
}

/**
 * The plain text of card text, on one line, cut to `max` characters with an ellipsis. For rows, toasts and labels.
 * Maths is in plain signs. `plainMaths` as `maths` keeps the source, where the source is what counts (Replace).
 */
export function previewText(html: string, max = 40, maths = signMaths): string {
  // A line break or a new block is a space between words.
  const spaced = stripSounds(ankiMathjax(html)).replace(/<\/?(br|div|p|li|tr|hr|ul|ol)\b[^>]*>/gi, " $&");
  const root = purify.sanitize(spaced, { ALLOWED_TAGS: [], RETURN_DOM: true });
  // A side with only a picture still has a name.
  const text = maths(root?.textContent ?? "").replace(/\s+/g, " ").trim() || (/<img\b/i.test(html) ? "Picture" : "");
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}
