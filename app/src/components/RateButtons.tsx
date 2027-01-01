import type { ReactNode } from "react";
import { Button } from "react-aria-components";
import { KNOWN_DAYS, RATINGS, type Rating } from "../engine";
import { formatInterval, KNOW, RATING_LABEL } from "../shell/format";
import "./RateButtons.css";

/** Four buttons, each with the wait until the card comes back. The keys 1–4 belong to the screen that shows them. `children`: what stands after them. */
export function RateButtons({ intervals, onRate, children }: { intervals: Record<Rating, number>; onRate: (rating: Rating) => void; children?: ReactNode }) {
  return (
    <div className="rate" role="group" aria-label="Rate this card">
      {RATINGS.map((r, i) => (
        <Button key={r} className={`rate-btn${r === "good" ? " rate-good" : ""}`} onPress={() => onRate(r)}>
          <span className="rate-label">{RATING_LABEL[r]}<kbd className="bk-keyhint" aria-hidden="true">{i + 1}</kbd></span>
          <span className="rate-interval">{formatInterval(intervals[r])}</span>
        </Button>
      ))}
      {children}
    </div>
  );
}

/** The card is known already (ADR 0019). The last in the row, in the same place before and after the answer. `hint`: no field takes the key. */
export function KnownButton({ onPress, hint = true }: { onPress: () => void; hint?: boolean }) {
  return (
    <Button className="rate-btn rate-known" onPress={onPress}>
      <span className="rate-label">{KNOW}{hint && <kbd className="bk-keyhint" aria-hidden="true">K</kbd>}</span>
      <span className="rate-interval">{formatInterval(KNOWN_DAYS * 86_400_000)}</span>
    </Button>
  );
}
