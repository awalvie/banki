/*
 * How big a template shows a text, in the px of Anki. The only thing banki reads from the CSS of a note type: it says
 * which lines of a front are labels ("verb") and which one is the word. No style goes to the screen from here.
 */

const BASE = 20;
/** Sizes that a browser gives by itself. */
const ELEMENTS: Record<string, number> = { h1: 2, h2: 1.5, h3: 1.17, small: 0.83, sup: 0.83, sub: 0.83 };
/** `.name`, `div.name` or `.card .name`. Others, such as `.mobile .name`, are for one device or one place. */
const CLASS_RULE = /^(?:\.card\d*\s+)?[a-z\d]*\.([\w-]+)$/i;

/** The size after this `font-size`, for a text of `size` px around it. */
function sized(style: string, size: number): number {
  const [, value, unit] = /(?:^|[;\s])font-size\s*:\s*(\d*\.?\d+)(px|pt|r?em|%)/i.exec(style) ?? [];
  if (!value) return size;
  const n = Number(value);
  return { px: n, pt: (n * 4) / 3, rem: n * 16, em: n * size, "%": (n * size) / 100 }[unit.toLowerCase()]!;
}

export interface TextSizes {
  base: number;
  /** The size of the text in an element, from its opening tag and the size around it. */
  inside: (tag: string, around: number) => number;
}

export function textSizes(css: string): TextSizes {
  const classes = new Map<string, string>();
  for (const [, selectors, style] of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!/font-size/i.test(style)) continue;
    for (const selector of selectors.split(",")) {
      const name = CLASS_RULE.exec(selector.trim())?.[1];
      if (name) classes.set(name, style);
    }
  }
  const attribute = (tag: string, name: string) => {
    const found = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i").exec(tag);
    return found?.[1] ?? found?.[2] ?? found?.[3] ?? "";
  };
  return {
    base: sized(classes.get("card") ?? "", BASE),
    inside: (tag, around) => {
      const element = /^<([a-z\d]*)/i.exec(tag)?.[1].toLowerCase() ?? "";
      let size = around * (ELEMENTS[element] ?? 1);
      for (const name of attribute(tag, "class").split(/\s+/)) if (classes.has(name)) size = sized(classes.get(name)!, around);
      return sized(attribute(tag, "style"), size);
    },
  };
}
