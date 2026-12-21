/*
 * Anki's template language, the part that decides what a card shows. This follows `rslib/src/template.rs` in
 * ankitects/anki at fd8bcb46cefe (research section 13):
 * - `next_token` and `classify_handle`: `{{ ... }}` is a tag, `<!-- ... -->` is a comment (a tag inside it does nothing),
 *   `#`, `^` and `/` open and close a conditional, and `{{=<% %>=}}` at the start switches to `<% %>`.
 * - `parse_inner`: in `a:b:Field` the field is the last part, and the filter next to it runs first.
 * - `field_is_empty` and `template_is_empty`: when a field or a front counts as empty.
 * Which filters banki can apply, and what it keeps of a side, is in `sides.ts`.
 */

export type TemplateNode =
  | { type: "text"; text: string }
  /** `filters` are in the order they run. */
  | { type: "field"; name: string; filters: string[] }
  | { type: "if"; name: string; negated: boolean; children: TemplateNode[] };

const ALT = "{{=<% %>=}}";

/** The tree of a template, or null when Anki cannot read it either (a conditional that is not closed, or closed twice). */
export function parseTemplate(source: string): TemplateNode[] | null {
  let template = source;
  let [open, close] = ["{{", "}}"];
  if (template.trimStart().startsWith(ALT)) {
    template = template.trimStart().slice(ALT.length);
    [open, close] = ["<%", "%>"];
  }

  const root: TemplateNode[] = [];
  const stack: { name: string; children: TemplateNode[] }[] = [{ name: "", children: root }];
  const add = (node: TemplateNode) => stack[stack.length - 1].children.push(node);
  const text = (from: number, to: number) => {
    if (to > from) add({ type: "text", text: template.slice(from, to) });
  };

  let done = 0;
  let tag = template.indexOf(open);
  let comment = template.indexOf("<!--");
  while (tag >= 0 || comment >= 0) {
    const isTag = tag >= 0 && (comment < 0 || tag < comment);
    const at = isTag ? tag : comment;
    const [start, end] = isTag ? [open, close] : ["<!--", "-->"];
    const stop = template.indexOf(end, at + start.length);
    if (stop < 0) {
      // Not closed: it is text, and so is every later one of its kind.
      if (isTag) tag = -1;
      else comment = -1;
      continue;
    }
    text(done, at);
    done = stop + end.length;
    if (isTag) {
      const handle = template.slice(at + start.length, stop).replace(/^\{+/, "").trim();
      const mark = handle.length >= 2 ? handle[0] : "";
      if (mark === "#" || mark === "^") {
        const name = handle.slice(1).trimStart();
        const children: TemplateNode[] = [];
        add({ type: "if", name, negated: mark === "^", children });
        stack.push({ name, children });
      } else if (mark === "/") {
        if (stack.length === 1 || stack.pop()!.name !== handle.slice(1).trimStart()) return null;
      } else {
        const parts = handle.split(":");
        add({ type: "field", name: parts.pop()!, filters: parts.reverse() });
      }
    }
    if (tag >= 0 && tag < done) tag = template.indexOf(open, done);
    if (comment >= 0 && comment < done) comment = template.indexOf("<!--", done);
  }
  text(done, template.length);
  return stack.length === 1 ? root : null;
}

/** Only white space and empty `br` and `div` tags. */
export const fieldIsEmpty = (text: string): boolean => text.replace(/<\/?(?:br|div) ?\/?>/gi, "").trim() === "";

/** Does this template show no field at all? Then Anki says "The front of this card is blank". */
export const templateIsEmpty = (nodes: TemplateNode[], nonEmpty: (name: string) => boolean): boolean =>
  nodes.every((node) => {
    if (node.type === "text") return true;
    if (node.type === "field") return !nonEmpty(node.name);
    return nonEmpty(node.name) === node.negated || templateIsEmpty(node.children, nonEmpty);
  });
