"use dom";
import "@fontsource/gabarito/800.css";
import "@fontsource/onest/400.css";
import { cleanCardHtml, takeSounds } from "../../app/src/shell/card-html";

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
  const clean = (html: string) => ({ __html: cleanCardHtml(takeSounds(html).html) });
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16, width: "100%", minHeight: "100vh", padding: 16, boxSizing: "border-box", textAlign: "center", color: text, overflowWrap: "anywhere" }}>
      <style>{`html,body{margin:0;width:100%;background:transparent}img{max-width:100%;max-height:160px;border-radius:12px}.cloze{color:${accent}}`}</style>
      <div style={{ fontFamily: `${display}, sans-serif`, fontWeight: 800, fontSize: word, lineHeight: 1.1 }} dangerouslySetInnerHTML={clean(front)} />
      {back !== null && (
        <>
          <svg width="64" height="12" viewBox="0 0 64 12"><path d="M2 7c10-6 18 5 30-1s20 4 30-1" fill="none" stroke={accent} strokeWidth="3" strokeLinecap="round" /></svg>
          <div style={{ fontFamily: `${ui}, sans-serif`, fontSize: 24, lineHeight: 1.3, color: muted }} dangerouslySetInnerHTML={clean(back)} />
        </>
      )}
    </div>
  );
}
