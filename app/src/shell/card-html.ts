import DOMPurify from "dompurify";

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

const SOUND = /\[sound:([^\]]+)\]/g;

/** A media name as the importer stores it: percent codes decoded, Unicode in NFC. */
const mediaName = (raw: string) => {
  let name = raw.trim();
  try {
    name = decodeURIComponent(name);
  } catch {
    // Not valid percent codes: the name is plain text.
  }
  return name.normalize("NFC");
};

/** `[sound:file.mp3]` marks are not markup. This takes them out of the text and lists the file names. */
export const takeSounds = (html: string): { html: string; sounds: string[] } => ({
  html: html.replace(SOUND, ""),
  sounds: soundNames(html),
});

/** The sound file names in card text, in order. */
export const soundNames = (html: string): string[] => [...html.matchAll(SOUND)].map((m) => mediaName(m[1]));

const parse = (clean: string) => new DOMParser().parseFromString(clean, "text/html").body;

/** The stored files that cleaned card text shows as images: local names, not remote or inline ones. */
export const imageNames = (clean: string): string[] =>
  [...parse(clean).querySelectorAll("img[src]")].flatMap((img) => {
    const src = img.getAttribute("src") ?? "";
    return src.startsWith("data:") ? [] : [mediaName(src)];
  });

/** Cleaned card text with each stored image name swapped for its object URL. An image that is not stored loses its source, so the browser fetches nothing. */
export function withMedia(clean: string, urls: Map<string, string>): string {
  const body = parse(clean);
  for (const img of body.querySelectorAll("img[src]")) {
    const src = img.getAttribute("src") ?? "";
    if (src.startsWith("data:")) continue;
    const url = urls.get(mediaName(src));
    if (url) img.setAttribute("src", url);
    else img.removeAttribute("src");
  }
  return body.innerHTML;
}

/** The plain text of card text, on one line, cut to `max` characters with an ellipsis. For toasts and labels. */
export function previewText(html: string, max = 40): string {
  const root = purify.sanitize(html.replace(SOUND, ""), { ALLOWED_TAGS: [], RETURN_DOM: true });
  const text = (root?.textContent ?? "").replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}
