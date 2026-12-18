import { Button } from "react-aria-components";
import { Strip } from "../../components/Drawings";
import { RATES, ExitButton, ShowButton, Rule, type ReviewState } from "./shared";

/** C. Desk: card left, answer beside it, deck and count in a side column. */
export function VariantC({ r }: { r: ReviewState }) {
  return (
    <section className="pc" aria-label="Review: Norsk ord">
      <div className="pc-main">
        <div className="pc-card" onClick={r.show}>
          <div className="pv-word">{r.card.front}</div>
        </div>
        <div className={`pc-answer${r.shown ? " is-shown" : ""}`}>
          {r.shown ? (
            <>
              <div className="pc-back">
                <Rule />
                <div className="pv-answer">{r.card.back}</div>
              </div>
              <div className="pc-rates" role="group" aria-label="Rate this card">
                {RATES.map((x) => (
                  <Button key={x.id} className={`rate-btn pc-rate${x.id === "good" ? " rate-good" : ""}`} onPress={r.rate}>
                    <span className="rate-label">{x.label}</span>
                    <span className="rate-interval">{x.interval}</span>
                  </Button>
                ))}
              </div>
            </>
          ) : (
            <ShowButton onPress={r.show} className="pc-showbtn" />
          )}
        </div>
      </div>
      <aside className="pc-side">
        <header className="pc-head">
          <span className="pv-emoji" aria-hidden="true">🇳🇴</span>
          <h2 className="pv-title">Norsk ord</h2>
          <ExitButton className="pc-exit" />
        </header>
        <div className="pc-scene">
          <Strip />
        </div>
        <div className="pc-count">
          <strong>{r.left}</strong>
          <span>cards left</span>
          <div className="pc-bar" aria-hidden="true">
            <i style={{ width: `${(r.done / r.total) * 100}%` }} />
          </div>
        </div>
      </aside>
    </section>
  );
}
