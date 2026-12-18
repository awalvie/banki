import { Strip } from "../../components/Drawings";
import { ExitButton, Rates, Rule, ShowButton, type ReviewState } from "./shared";

// dot path of the strip drawing, in its 600x120 box
const PATH: [number, number][] = [
  [64, 88.7], [109, 69.9], [154, 49.4], [199, 37.1], [244, 24.9], [289, 22.2],
  [334, 25.1], [379, 29.7], [424, 43.9], [469, 57.7], [514, 78.6], [559, 101],
];

function at(t: number) {
  const f = Math.min(1, Math.max(0, t)) * (PATH.length - 1);
  const i = Math.min(PATH.length - 2, Math.floor(f));
  const k = f - i;
  return [PATH[i][0] + (PATH[i + 1][0] - PATH[i][0]) * k, PATH[i][1] + (PATH[i + 1][1] - PATH[i][1]) * k];
}

/** A. Horizon: the sun walks the path and carries the count. */
export function VariantA({ r }: { r: ReviewState }) {
  const [x, y] = at(r.done / r.total);
  const flip = x > 420;
  return (
    <section className="pa" aria-label="Review: Norsk ord">
      <div className="pa-strip">
        <Strip />
        <div className={`pa-sun${flip ? " is-flip" : ""}`} style={{ left: `${(x / 600) * 100}%`, top: `${(y / 120) * 100}%` }}>
          <svg className="pa-orb" aria-hidden="true">
            <use href="#i-sun" style={{ opacity: "var(--orb-sun)" }} />
            <use href="#i-moon" style={{ opacity: "var(--orb-moon)" }} />
          </svg>
        </div>
      </div>
      <header className="pa-top">
        <span className="pv-emoji" aria-hidden="true">🇳🇴</span>
        <h2 className="pv-title">Norsk ord</h2>
        <span className="pa-left">{r.left} left</span>
        <ExitButton className="pa-exit" />
      </header>
      <div className={`pa-face${r.shown ? " is-shown" : ""}`} onClick={r.show}>
        <div className="pv-word">{r.card.front}</div>
        {r.shown && (
          <>
            <Rule />
            <div className="pv-answer">{r.card.back}</div>
          </>
        )}
      </div>
      {r.shown ? <Rates onRate={r.rate} /> : <ShowButton onPress={r.show} />}
    </section>
  );
}
