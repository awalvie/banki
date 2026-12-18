import { useEffect, useState } from "react";
import { Button } from "react-aria-components";
import { Strip } from "./Drawings";
import { RateButtons } from "./RateButtons";
import "./ReviewCard.css";

type Props = { startShown?: boolean; onExit?: () => void };

export function ReviewCard({ startShown = false, onExit }: Props) {
  const [shown, setShown] = useState(startShown);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onExit?.();
      if (e.key === " " && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        setShown(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onExit]);

  return (
    <section className="review" aria-label="Review: Norsk ord">
      <div className="review-strip">
        <Strip />
      </div>
      <header className="review-top">
        <span className="review-emoji" aria-hidden="true">🇳🇴</span>
        <h2 className="review-title">Norsk ord</h2>
        <Button className="review-x" aria-label="Exit" onPress={onExit}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
        </Button>
      </header>
      <div
        className={`review-face${shown ? " is-shown" : ""}`}
        onClick={() => setShown(true)}
      >
        <div className="review-word">huske</div>
        <svg className="review-rule" viewBox="0 0 64 10" aria-hidden="true">
          <path d="M3 6c8-5 12 3 20 0s12-4 19-1 12 2 19-1" stroke="currentColor" strokeWidth="4" strokeLinecap="round" fill="none" pathLength={80} />
        </svg>
        <div className="review-answer" aria-hidden={!shown}>to remember</div>
      </div>
      {shown ? (
        <RateButtons onRate={() => setShown(false)} />
      ) : (
        <ShowAnswer onShow={() => setShown(true)} />
      )}
    </section>
  );
}

function ShowAnswer({ onShow }: { onShow: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (["1", "2", "3", "4"].includes(e.key)) onShow();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onShow]);
  return (
    <Button className="review-show" onPress={onShow}>
      Show answer
    </Button>
  );
}
