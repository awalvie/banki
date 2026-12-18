import { useEffect } from "react";
import { Button } from "react-aria-components";
import "./RateButtons.css";

export type Rating = "again" | "hard" | "good" | "easy";

const RATES: { id: Rating; label: string; interval: string }[] = [
  { id: "again", label: "Again", interval: "1m" },
  { id: "hard", label: "Hard", interval: "6m" },
  { id: "good", label: "Good", interval: "10m" },
  { id: "easy", label: "Easy", interval: "4d" },
];

export function RateButtons({ onRate, isDisabled }: { onRate?: (r: Rating) => void; isDisabled?: boolean }) {
  useEffect(() => {
    if (isDisabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const i = ["1", "2", "3", "4"].indexOf(e.key);
      if (i >= 0) onRate?.(RATES[i].id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onRate, isDisabled]);

  return (
    <div className="rate" role="group" aria-label="Rate this card">
      {RATES.map((r) => (
        <Button
          key={r.id}
          className={`rate-btn${r.id === "good" ? " rate-good" : ""}`}
          isDisabled={isDisabled}
          onPress={() => onRate?.(r.id)}
        >
          <span className="rate-label">{r.label}</span>
          <span className="rate-interval">{r.interval}</span>
        </Button>
      ))}
    </div>
  );
}
