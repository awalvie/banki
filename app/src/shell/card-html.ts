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

/** The plain text of card text, on one line, cut to `max` characters with an ellipsis. For toasts and labels. */
export function previewText(html: string, max = 40): string {
  const root = purify.sanitize(html, { ALLOWED_TAGS: [], RETURN_DOM: true });
  const text = (root?.textContent ?? "").replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}
