import { useCallback, useEffect, useState } from "react";
import { Button } from "react-aria-components";
import "../../components/RateButtons.css";

export const TOTAL = 47;
const START_LEFT = 35;

export const CARDS = [
  { front: "huske", back: "to remember" },
  { front: "kanskje", back: "maybe" },
  { front: "selvfølgelig", back: "of course" },
  { front: "å glede seg til", back: "to look forward to" },
  { front: "vanskelig", back: "difficult" },
];

export const RATES = [
  { id: "again", label: "Again", interval: "1m" },
  { id: "hard", label: "Hard", interval: "6m" },
  { id: "good", label: "Good", interval: "10m" },
  { id: "easy", label: "Easy", interval: "4d" },
] as const;

export type ReviewState = ReturnType<typeof useReview>;

/** One shared review loop: show, rate, count down, reset. */
export function useReview(startShown: boolean) {
  const [shown, setShown] = useState(startShown);
  const [left, setLeft] = useState(START_LEFT);
  const [n, setN] = useState(0);

  const show = useCallback(() => setShown(true), []);
  const rate = useCallback(() => {
    setShown(false);
    setLeft((l) => Math.max(0, l - 1));
    setN((i) => i + 1);
  }, []);
  const reset = useCallback(() => {
    setShown(startShown);
    setLeft(START_LEFT);
    setN(0);
  }, [startShown]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape") return reset();
      if (e.key === " " && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        return show();
      }
      if (["1", "2", "3", "4"].includes(e.key)) (shown ? rate : show)();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown, show, rate, reset]);

  return { card: CARDS[n % CARDS.length], shown, left, total: TOTAL, done: TOTAL - left, show, rate, reset };
}

export function Rates({ onRate, className = "" }: { onRate: () => void; className?: string }) {
  return (
    <div className={`rate ${className}`} role="group" aria-label="Rate this card">
      {RATES.map((r) => (
        <Button key={r.id} className={`rate-btn${r.id === "good" ? " rate-good" : ""}`} onPress={onRate}>
          <span className="rate-label">{r.label}</span>
          <span className="rate-interval">{r.interval}</span>
        </Button>
      ))}
    </div>
  );
}

export function Rule() {
  return (
    <svg className="pv-rule" viewBox="0 0 64 10" aria-hidden="true">
      <path d="M3 6c8-5 12 3 20 0s12-4 19-1 12 2 19-1" stroke="currentColor" strokeWidth="4" strokeLinecap="round" fill="none" />
    </svg>
  );
}

export function ShowButton({ onPress, className = "" }: { onPress: () => void; className?: string }) {
  return (
    <Button className={`pv-show ${className}`} onPress={onPress}>
      Show answer
    </Button>
  );
}

export function ExitButton({ className = "" }: { className?: string }) {
  return (
    <Button className={`pv-x ${className}`} aria-label="Exit">
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    </Button>
  );
}
