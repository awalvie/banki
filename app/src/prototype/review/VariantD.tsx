import { ExitButton, Rates, ShowButton, type ReviewState } from "./shared";

/** D. Sheet: the question has the screen; the answer and rating slide up in a bottom sheet. Count is a ring. */
export function VariantD({ r }: { r: ReviewState }) {
  const R = 22;
  const C = 2 * Math.PI * R;
  return (
    <section className="pd" aria-label="Review: Norsk ord">
      <header className="pd-top">
        <div className="pd-ring" role="img" aria-label={`${r.left} cards left`}>
          <svg viewBox="0 0 52 52" aria-hidden="true">
            <circle cx="26" cy="26" r={R} className="pd-track" />
            <circle
              cx="26" cy="26" r={R} className="pd-arc"
              strokeDasharray={C} strokeDashoffset={C * (r.done / r.total)}
              transform="rotate(-90 26 26)"
            />
          </svg>
          <span className="pd-num">{r.left}</span>
        </div>
        <div className="pd-deck">
          <h2 className="pv-title">Norsk ord</h2>
          <span className="pd-sub">cards left</span>
        </div>
        <ExitButton className="pd-exit" />
      </header>
      <div className="pd-stage" onClick={r.show}>
        <div className="pv-word pd-word">{r.card.front}</div>
      </div>
      <div className={`pd-sheet${r.shown ? " is-shown" : ""}`}>
        <div className="pd-grab" aria-hidden="true" />
        {r.shown ? (
          <>
            <div className="pv-answer pd-answer">{r.card.back}</div>
            <Rates onRate={r.rate} />
          </>
        ) : (
          <ShowButton onPress={r.show} />
        )}
      </div>
    </section>
  );
}
