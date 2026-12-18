import { Button } from "react-aria-components";
import { RATINGS, type Rating } from "../engine";
import { formatInterval, RATING_LABEL } from "../shell/format";
import "./RateButtons.css";

/** Four buttons, each with the wait until the card comes back. The keys 1–4 belong to the screen that shows them. */
export function RateButtons({ intervals, onRate }: { intervals: Record<Rating, number>; onRate: (rating: Rating) => void }) {
  return (
    <div className="rate" role="group" aria-label="Rate this card">
      {RATINGS.map((r, i) => (
        <Button key={r} className={`rate-btn${r === "good" ? " rate-good" : ""}`} onPress={() => onRate(r)}>
          <span className="rate-label">{RATING_LABEL[r]}</span>
          <span className="rate-interval">{formatInterval(intervals[r])}</span>
          <kbd className="bk-keyhint" aria-hidden="true">{i + 1}</kbd>
        </Button>
      ))}
    </div>
  );
}
