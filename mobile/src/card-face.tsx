"use dom";
import "@fontsource/gabarito/800.css";
import "@fontsource/onest/400.css";
import "@fontsource/stix-two-math/400.css";
import { useLayoutEffect, useRef, type CSSProperties } from "react";
import temml from "temml";
import "temml/dist/Temml-Local.css";
import { ankiMathjax } from "../../app/src/engine/maths";
import { cleanCardHtml, takeSounds } from "../../app/src/shell/card-html";
import { markMaths } from "../../app/src/shell/maths";

/** Card text on the page, with its maths drawn. It is cleaned first. The web view has Temml in its bundle. */
function Text({ html, style }: { html: string; style: CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.innerHTML = cleanCardHtml(takeSounds(ankiMathjax(html)).html);
    for (const formula of markMaths(el)) formula.draw(temml);
  }, [html]);
  return <div ref={ref} style={style} />;
}

/**
 * A card face in a web view. Card text is Anki HTML, so it needs one. This is the only place the app turns card text into
 * markup, and `cleanCardHtml` (DOMPurify) runs first. Colours and fonts come from the native theme as props.
 */
export default function CardFace({ front, back, text, muted, accent, display, ui, word }: {
  dom?: import("expo/dom").DOMProps;
  front: string;
  back: string | null;
  text: string;
  muted: string;
  accent: string;
  display: string;
  ui: string;
  word: number;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16, width: "100%", minHeight: "100vh", padding: 16, boxSizing: "border-box", textAlign: "center", color: text, overflowWrap: "anywhere" }}>
      <style>{`html,body{margin:0;width:100%;background:transparent}img{max-width:100%;max-height:160px;border-radius:12px}.bk-maths math{font-family:"STIX Two Math",math}.bk-maths-block{display:block;max-width:100%;overflow-x:auto;padding:4px 0}.bk-maths-block math{display:block math;width:fit-content;margin:0 auto}.cloze{color:${accent}}`}</style>
      <Text html={front} style={{ maxWidth: "100%", fontFamily: `${display}, sans-serif`, fontWeight: 800, fontSize: word, lineHeight: 1.1 }} />
      {back !== null && (
        <>
          <svg width="64" height="12" viewBox="0 0 64 12"><path d="M2 7c10-6 18 5 30-1s20 4 30-1" fill="none" stroke={accent} strokeWidth="3" strokeLinecap="round" /></svg>
          <Text html={back} style={{ maxWidth: "100%", fontFamily: `${ui}, sans-serif`, fontSize: 24, lineHeight: 1.3, color: muted }} />
        </>
      )}
    </div>
  );
}
