/*
 * One formula to MathML, with Temml. The source is card text, so it is not trusted. Three walls:
 * the source is refused when it defines macros or is too long, Temml trusts no command but banki's own cloze class,
 * and only the elements and attributes in the lists below may come out. Anything else: null, and the card shows
 * the source. See docs/adr/0007-maths.md.
 * No imports of Temml itself: the web app loads it only when a card needs it, the phone app bundles it.
 */
import { MAX_FORMULA } from "../engine";

export type Temml = { render: (tex: string, into: HTMLElement, options: Record<string, unknown>) => void };

/** The classes a cloze inside a formula gets (`maths.ts`). The only thing `\class` may set. */
export const CLOZE_CLASSES = ["cloze", "cloze cloze-blank"];

/** Commands that make macros: one can grow without end in size or time. A formula needs none of them. */
const MAKES_MACROS = /\\(?:def|gdef|edef|xdef|let|futurelet|global|long|newcommand|renewcommand|providecommand|newenvironment|renewenvironment|DeclareMathOperator)(?![a-z])/i;

const ELEMENTS = new Set(
  "math mrow mi mo mn ms mtext mspace msup msub msubsup mfrac msqrt mroot mstyle mover munder munderover mtable mtr mtd mpadded mphantom menclose mmultiscripts mprescripts none semantics span".split(" "),
);
const ATTRIBUTES = new Set(
  "class style display displaystyle scriptlevel mathvariant mathsize mathcolor mathbackground stretchy fence separator form lspace rspace minsize maxsize movablelimits largeop symmetric accent accentunder linethickness width height depth voffset notation columnalign columnspacing columnlines rowalign rowspacing rowlines frame framespacing columnspan rowspan intent arg".split(
    " ",
  ),
);

/** True when the tree holds only what a formula needs: no link, no file, no id, no data attribute, no address in a style. */
function isPlainMaths(root: Element): boolean {
  return [root, ...root.querySelectorAll("*")].every(
    (el) =>
      ELEMENTS.has(el.localName) &&
      [...el.attributes].every((a) => ATTRIBUTES.has(a.name) && !(a.name === "style" && /url\s*\(|image|expression|@|\\/i.test(a.value))),
  );
}

export function renderMaths(temml: Temml, tex: string, display: boolean, owner: Document): Element | null {
  if (tex.length > MAX_FORMULA || MAKES_MACROS.test(tex)) return null;
  let refused = false;
  const into = owner.createElement("span");
  try {
    temml.render(tex, into, {
      displayMode: display,
      throwOnError: true,
      strict: false,
      maxExpand: 1000,
      // The largest size a deck can ask for, in em and in points.
      maxSize: [20, 200],
      trust: ({ command, class: name }: { command: string; class?: string }) => {
        const own = command === "\\class" && CLOZE_CLASSES.includes(name ?? "");
        if (!own) refused = true;
        return own;
      },
    });
  } catch {
    // Not TeX that Temml knows, or nested too deep.
    return null;
  }
  const math = into.firstElementChild;
  return !refused && into.childNodes.length === 1 && math && math.localName === "math" && isPlainMaths(math) ? math : null;
}
