import { Rates, Rule, ShowButton, type ReviewState } from "./shared";

/** B. Focus: the card fills the screen; a stack of edges behind it is the count. */
export function VariantB({ r }: { r: ReviewState }) {
  const edges = Math.ceil(r.left / 5); // 35 left -> 7 edges
  return (
    <section className="pb" aria-label="Review: Norsk ord">
      <span className="pv-sr">{r.left} cards left</span>
      <div className="pb-stack" style={{ paddingBottom: edges * 12 }}>
        {Array.from({ length: edges }, (_, i) => {
          const j = edges - i; // deepest first
          return <i key={j} className="pb-edge" style={{ left: j * 14, right: j * 14, bottom: (edges - j) * 12 }} />;
        })}
        <div className={`pb-face${r.shown ? " is-shown" : ""}`} onClick={r.show}>
          <div className="pb-main">
            <div className="pv-word pb-word">{r.card.front}</div>
            {r.shown && (
              <>
                <Rule />
                <div className="pv-answer pb-answer">{r.card.back}</div>
              </>
            )}
          </div>
          <div className="pb-actions">{r.shown ? <Rates onRate={r.rate} /> : <ShowButton onPress={r.show} />}</div>
        </div>
      </div>
    </section>
  );
}
