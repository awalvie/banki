"use dom";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import temml from "temml";
import "temml/dist/Temml-Local.css";
// After the Temml sheet: its own font rule names a file that is not in the app.
import "./card-fonts.generated.css";
import "../../app/src/styles/tokens.css";
import "../../app/src/styles/base.css";
import "../../app/src/shell/card.css";
import { ankiMathjax, canShow, type Card, type Engine, type MediaFile } from "../../app/src/engine";
import { CardSides } from "../../app/src/shell/card-sides";
import { cleanCardHtml, imageNames, takeSounds, withMedia } from "../../app/src/shell/card-html";
import { IconSound } from "../../app/src/shell/icons";
import { useImageUrls } from "../../app/src/shell/image-urls";
import { markMaths } from "../../app/src/shell/maths";
import { playSound, soundFailedLine, stopSound } from "../../app/src/shell/sound-player";
import { useCardFit } from "../../app/src/shell/use-card-fit";
import { fromDataUrl } from "./data-url";

/*
 * The card face loads nothing: fonts and code are in the app, pictures and sounds arrive as data from the app.
 * Its web view can read the app's files (that cannot be turned off), so the page itself takes that away, with the
 * network: after this line it can load only data and can run no script of its own, whatever a card holds.
 * The app's messages are not the page's scripts, so they still run. (The development server needs more.)
 */
if (process.env.NODE_ENV === "production") {
  const policy = document.createElement("meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.content = "default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'";
  document.head.append(policy);
}

const Face = createContext<{ media: Engine["media"]; play: (name: string) => void }>(null!);

/**
 * The only place the app turns card text into markup, and `cleanCardHtml` (DOMPurify) runs first. It does what
 * CardContent does on the web: stored pictures, a play button for each sound, and maths.
 */
function Content({ html, className }: { html: string; className?: string }) {
  const { media, play } = useContext(Face);
  const { html: text, sounds } = useMemo(() => takeSounds(ankiMathjax(html)), [html]);
  const clean = useMemo(() => cleanCardHtml(text), [text]);
  const { urls, loaded } = useImageUrls(useMemo(() => imageNames(clean), [clean]), media);
  const markup = useMemo(() => withMedia(clean, urls, loaded), [clean, urls, loaded]);
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = body.current!;
    el.innerHTML = markup;
    const formulas = markMaths(el);
    const hosts = el.querySelectorAll(".bk-maths");
    formulas.forEach((formula, i) => hosts[i]!.classList.toggle("bk-maths-source", !formula.draw(temml)));
  }, [markup]);
  return (
    <div className={className}>
      <div ref={body} />
      {sounds.length > 0 && (
        <div className="bk-sounds" onClick={(e) => e.stopPropagation()}>
          {sounds.map((name, i) => (
            <button type="button" key={`${i}-${name}`} className="bk-sound" aria-label={`Play ${name}`} onClick={() => play(name)}><IconSound /></button>
          ))}
        </div>
      )}
    </div>
  );
}

type Props = {
  dom?: import("expo/dom").DOMProps;
  card: Pick<Card, "kind" | "front" | "back">;
  /** A new value for each card that comes up. */
  cardKey: string;
  answerShown: boolean;
  /** Something lies over the card: its sound stops. */
  quiet: boolean;
  isDark: boolean;
  /** The most a picture may be tall: 40% of the window. */
  imageMax: number;
  onShow: () => Promise<void>;
  /** A stored file as a data URL, or null when the deck does not have it. */
  loadMedia: (name: string) => Promise<string | null>;
  onSay: (line: string) => Promise<void>;
};

/** A card face in a web view: card text is Anki HTML, so it needs one. It looks and fits as the web's card face. */
export default function CardFace({ card, cardKey, answerShown, quiet, isDark, imageMax, onShow, loadMedia, onSay }: Props) {
  // The app's functions are new on each update of the props. The page keeps one of each.
  const app = useRef({ loadMedia, onSay });
  app.current = { loadMedia, onSay };
  const media = useCallback(async (names: string[]) => {
    const files = await Promise.all(names.map(async (name) => [name, await app.current.loadMedia(name)] as const));
    return new Map<string, MediaFile>(files.flatMap(([name, url]) => (url ? [[name, fromDataUrl(url)]] : [])));
  }, []);
  const play = useCallback((name: string) => void playSound(media, name).catch((e) => app.current.onSay(soundFailedLine(e))), [media]);
  const value = useMemo(() => ({ media, play }), [media, play]);
  // As on the web: a sound ends with its card.
  useEffect(() => stopSound, [cardKey]);
  useEffect(() => void (quiet && stopSound()), [quiet]);

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = isDark ? "dark" : "light";
  }, [isDark]);

  const playable = canShow(card);
  const face = useCardFit(cardKey, answerShown && card.kind !== "cloze");

  return (
    <Face.Provider value={value}>
      {/* The face fills the web view, which the app has cut to shape. */}
      <style>{`
        body { background: var(--surface); overflow: hidden; }
        .bk-face { flex: 1; min-width: 0; height: 100vh; padding: var(--space-6) var(--space-4); border-radius: 0; user-select: none; -webkit-tap-highlight-color: transparent; --card-img-max: ${imageMax}px; }
        .bk-rule { margin-top: var(--space-3); }
        .bk-sound { display: grid; place-items: center; width: var(--hit-min); height: var(--hit-min); padding: 0; border: 0; border-radius: 50%; background: var(--bg); color: var(--text); }
        :root[data-theme="dark"] .bk-sound { box-shadow: inset 0 0 0 1.5px var(--line); }
        .bk-maths math { font-family: "STIX Two Math", math; flex-wrap: nowrap; }
        .bk-maths-block math { display: block math; width: fit-content; margin: 0 auto; }
      `}</style>
      <div className="bk-face" ref={face} key={cardKey} onClick={() => void onShow()}>
        <CardSides card={card} answerShown={answerShown} playable={playable} Content={Content} />
      </div>
    </Face.Provider>
  );
}
