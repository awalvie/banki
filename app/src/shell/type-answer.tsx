import { useEffect, useRef, useState } from "react";
import { Input, TextField } from "react-aria-components";
import { compareAnswer, MAX_TYPED, type AnswerToType, type Comparison, type Letters } from "../engine";
import "./type-answer.css";

/** True while the screen's keyboard takes a good part of the window. */
function useScreenKeyboard() {
  const [height, setHeight] = useState<number | null>(null);
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const read = () => {
      const open = view.height * view.scale < window.innerHeight - 150;
      setHeight(open ? view.height : null);
      if (open) window.scrollTo(0, 0);
    };
    view.addEventListener("resize", read);
    return () => view.removeEventListener("resize", read);
  }, []);
  return height;
}

/**
 * The field to type the answer in, over Show answer. Enter shows the answer. On a device with a mouse it has the focus
 * when the card comes. When a phone's keyboard is open the screen is as tall as what is left, so the card stays in view.
 */
export function TypeAnswer({ value, onChange, onShow, lang }: { value: string; onChange: (value: string) => void; onShow: () => void; lang?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const keyboard = useScreenKeyboard();

  useEffect(() => {
    if (!matchMedia("(pointer: coarse)").matches) input.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (keyboard === null) return;
    const root = document.documentElement;
    root.style.setProperty("--keyboard-view", `${keyboard}px`);
    root.classList.add("bk-keyboard");
    return () => {
      root.classList.remove("bk-keyboard");
      root.style.removeProperty("--keyboard-view");
    };
  }, [keyboard]);

  return (
    <form className="bk-type" onSubmit={(e) => { e.preventDefault(); onShow(); }}>
      {/* No spelling help: it would give the answer, and some browsers send the text away to check it. */}
      <TextField className="bk-field" aria-label="Your answer" value={value} onChange={onChange} maxLength={MAX_TYPED} autoComplete="off" autoCorrect="off" spellCheck="false">
        <Input ref={input} placeholder="Type the answer" autoCapitalize="none" lang={lang} enterKeyHint="done" />
      </TextField>
      {/* A press keeps the focus in the field, so the keyboard does not close and move the button away. */}
      <button type="submit" className="bk-show" onPointerDown={(e) => e.preventDefault()}>Show answer<kbd className="bk-keyhint" aria-hidden="true">Enter</kbd></button>
    </form>
  );
}

/** Wrong letters are struck through, missed ones underlined: not by colour alone. */
function Marked({ letters, as: Wrong }: { letters: Letters; as: "del" | "ins" }) {
  return (
    <>
      {letters.map((run, i) => (run.ok ? <span key={i}>{run.text}</span> : <Wrong key={i}>{run.text}</Wrong>))}
    </>
  );
}

const wrongParts = (letters: Letters) => letters.filter((run) => !run.ok).map((run) => (run.text === " " ? "a space" : run.text)).join(", ");

/** What a screen reader hears when the answer shows. */
export function comparisonWords(result: Comparison, typed: string, answer: string): string {
  if (result.right) return `Right: ${answer}.`;
  const wrong = wrongParts(result.typed);
  const missed = wrongParts(result.expected);
  return [`Not the same. You typed ${typed.trim()}.`, `The answer is ${answer}.`, wrong && `Wrong: ${wrong}.`, missed && `Missed: ${missed}.`].filter(Boolean).join(" ");
}

/** The typed answer against the right one, over the rate buttons. banki picks no rating. */
export function Compared({ result, answer }: { result: Comparison; answer: string }) {
  return (
    <div className="bk-compared" aria-hidden="true">
      {result.right ? (
        <p><span className="bk-compared-label">✓ Right</span><span className="bk-compared-text">{answer}</span></p>
      ) : (
        <>
          <p><span className="bk-compared-label">You typed</span><span className="bk-compared-text"><Marked letters={result.typed} as="del" /></span></p>
          <p><span className="bk-compared-label">Answer</span><span className="bk-compared-text"><Marked letters={result.expected} as="ins" /></span></p>
        </>
      )}
    </div>
  );
}

