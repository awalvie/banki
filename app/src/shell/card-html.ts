import DOMPurify from "dompurify";

/** A src or href that points at a card's own media (a plain file name) or an inline image. Anything else is remote or active. */
const isLocal = (value: string) => {
  const v = value.trim();
  if (/^data:image\/(png|jpe?g|gif|webp|svg\+xml|avif);/i.test(v)) return true;
  return v !== "" && !v.startsWith("//") && !v.startsWith("/") && !/^[a-z][a-z0-9+.-]*:/i.test(v);
};

const purify = DOMPurify();
purify.addHook("afterSanitizeAttributes", (node) => {
  for (const attr of ["src", "href"]) {
    const value = node.getAttribute(attr);
    if (value !== null && !isLocal(value)) node.removeAttribute(attr);
  }
});

/** Card text is HTML from an Anki deck. This keeps the text and the plain markup, and drops scripts, event handlers, frames, forms, styles and remote content. */
export const cleanCardHtml = (html: string): string =>
  purify.sanitize(html, {
    FORBID_TAGS: ["script", "iframe", "form", "style", "object", "embed", "link", "meta", "base", "input", "button", "textarea", "select"],
    FORBID_ATTR: ["style", "srcset", "action", "formaction"],
    ALLOW_DATA_ATTR: false,
  });
