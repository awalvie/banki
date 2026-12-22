import { useEffect, useRef, useState, type RefObject } from "react";
import { Button as RACButton } from "react-aria-components";
import { Button } from "../components/Button";
import { clozeSpans, hideWords, setHint, showWords, unwrapClozes, type ClozeSpan } from "../engine";
import { decode } from "./field-text";
import { IconClose } from "./icons";
import { defineKeys } from "./keys";
import "./blanks.css";

/* The blanks of a fill-the-blank card in the card editor (ADR 0016). */

/** The name of a letter key has no Shift (see `keyName`), so the handler looks for it. */
export const BLANK_KEYS = defineKeys("Fill-the-blank", [["Ctrl+c", ["Ctrl+Shift+C", "Hide the selected words"]]]);

const SELECT_FIRST = "Select the words to hide first.";
const CANNOT = "banki can't hide that. Select words outside a blank, or all of it.";

/** The words a blank hides, as text. */
const words = (text: string, span: ClozeSpan) => decode(unwrapClozes(text.slice(span.body, span.bodyEnd)).replace(/<[^<>]*>/g, " ")).replace(/\s+/g, " ").trim();

/** A field with formatting as its preview shows it: each blank's words marked, with no braces. */
export function markedBlanks(text: string): string {
  const edits = clozeSpans(text).spans.flatMap((s) => [
    { from: s.from, to: s.body, put: '<span class="cloze">' },
    { from: s.bodyEnd, to: s.to, put: "</span>" },
  ]);
  return edits.sort((a, b) => b.from - a.from).reduce((out, e) => out.slice(0, e.from) + e.put + out.slice(e.to), text);
}

export type HideRef = RefObject<(() => void) | null>;

/**
 * Hide this, Undo and one row for each blank of one field. `next` is the number a new blank gets.
 * `hideRef` gets the same action as the button, for the key.
 */
export function Blanks({ areaRef, value, onChange, next, hideRef }: {
  areaRef: RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (text: string) => void;
  next: () => number;
  hideRef: HideRef;
}) {
  const [line, setLine] = useState("");
  // The text before and after each Hide this and each removed blank. Undo shows only while the text is as it was left.
  const [history, setHistory] = useState<{ before: string; after: string }[]>([]);
  const last = history.at(-1);
  // A phone can drop the selection when you tap outside the field, so it is kept here.
  const picked = useRef<{ from: number; to: number; text: string } | null>(null);
  useEffect(() => {
    const keep = () => {
      const area = areaRef.current;
      if (!area || document.activeElement !== area) return;
      picked.current = area.selectionStart === area.selectionEnd ? null : { from: area.selectionStart, to: area.selectionEnd, text: area.value };
    };
    document.addEventListener("selectionchange", keep);
    areaRef.current?.addEventListener("select", keep);
    const area = areaRef.current;
    return () => {
      document.removeEventListener("selectionchange", keep);
      area?.removeEventListener("select", keep);
    };
  }, [areaRef]);

  const change = (after: string) => {
    setHistory((h) => [...h, { before: value, after }]);
    setLine("");
    onChange(after);
  };

  const hide = () => {
    const area = areaRef.current;
    if (!area) return;
    const selected = area.selectionStart !== area.selectionEnd ? { from: area.selectionStart, to: area.selectionEnd } : picked.current?.text === value ? picked.current : null;
    if (!selected) return setLine(SELECT_FIRST);
    const made = hideWords(value, selected.from, selected.to, next());
    if (!made) return setLine(CANNOT);
    picked.current = null;
    change(made.text);
    // After the field has the new text: the caret after the blank, to go on writing.
    requestAnimationFrame(() => {
      area.focus({ preventScroll: true });
      area.setSelectionRange(made.end, made.end);
      area.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  hideRef.current = hide;

  const { spans, unclosed } = clozeSpans(value);
  return (
    <div className="bk-blanks">
      <div className="bk-blank-tools">
        {/* A press must not take the focus, or a phone drops the selection. */}
        <Button variant="quiet" size="sm" preventFocusOnPress onPress={hide}>Hide this</Button>
        {last && last.after === value && (
          <Button variant="quiet" size="sm" onPress={() => { setHistory((h) => h.slice(0, -1)); onChange(last.before); }}>Undo</Button>
        )}
      </div>
      {line !== "" && <p className="bk-err" role="alert">{line}</p>}
      {unclosed > 0 && <p className="bk-err">A blank has no end. Check the {"{{"} and {"}}"}.</p>}
      {spans.length > 0 && (
        <ul className="bk-blank-list">
          {spans.map((span, i) => {
            const number = span.numbers.join(", ");
            const hidden = words(value, span);
            return (
              <li key={i}>
                <span className="bk-blank-number" aria-hidden="true">{number}</span>
                <span className="bk-blank-words" data-uicheck-user>{hidden}</span>
                {span.tail && (
                  <input
                    className="bk-blank-hint"
                    aria-label={`Hint for blank ${number}`}
                    placeholder="Hint"
                    value={span.hint ?? ""}
                    onChange={(e) => {
                      const text = setHint(value, span.from, e.target.value);
                      if (text !== null) onChange(text);
                    }}
                  />
                )}
                <RACButton className="bk-icon bk-blank-remove" aria-label={`Remove blank ${number}: ${hidden}`} onPress={() => change(showWords(value, span))}>
                  <IconClose />
                </RACButton>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
