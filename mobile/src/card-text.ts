import { decodeHTML } from "entities";
import { ankiMathjax, plainMaths, signMaths, stripSounds } from "../../app/src/engine";

// The plain text of card HTML. The web gets it from the browser's parser (`previewText` in card-html.ts); a phone has
// no DOM, so this does the same with patterns.

/** The text inside these is not on the screen. */
const UNSEEN = /<!--[\s\S]*?-->|<(script|style|template|noscript|iframe|svg|math)\b[\s\S]*?<\/\1\s*>/gi;
/** A tag. The quotes keep a `>` in an attribute inside it. */
const TAG = /<[a-z/!](?:"[^"<]*"|'[^'<]*'|[^<>"'])*>/gi;

const strip = (html: string, maths = plainMaths) =>
  maths(decodeHTML(stripSounds(ankiMathjax(html)).replace(UNSEEN, "").replace(/<\/?(br|div|p|li|tr|hr|ul|ol)\b[^>]*>/gi, "\n$&").replace(TAG, "")));

/** A side with only a picture still has a name. */
const named = (text: string, html: string) => text || (/<img\b/i.test(html) ? "Picture" : "");

/** The text of card HTML with its lines, for the read-only sheet. */
export const plainText = (html: string): string =>
  named(
    strip(html)
      .split("\n")
      .map((line) => line.replace(/\s+/g, " ").trim())
      .filter((line) => line !== "")
      .join("\n"),
    html,
  );

/** The text on one line, cut to `max` characters with an ellipsis. For the card rows. */
export function previewText(html: string, max = 40): string {
  const text = named(strip(html, signMaths).replace(/\s+/g, " ").trim(), html);
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}
