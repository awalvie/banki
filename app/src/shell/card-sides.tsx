import type { ComponentType, ReactNode } from "react";
import type { Card } from "../engine";
import { cardSize } from "./card-size";
import { NOT_SHOWN } from "./review-text";

/** A wavy rule that draws itself between the question and the answer. */
function Rule() {
  return (
    <svg className="bk-rule" viewBox="0 0 64 10" aria-hidden="true">
      <path d="M3 6c8-5 12 3 20 0s12-4 19-1 12 2 19-1" stroke="currentColor" strokeWidth="4" strokeLinecap="round" fill="none" pathLength={80} />
    </svg>
  );
}

/**
 * What a card face holds, for the web and the phone app (styles: card.css). `Content` turns card text into markup.
 * `playable` is false for a card banki cannot show.
 */
export function CardSides({ card, answerShown, playable, Content, tools }: { card: Pick<Card, "kind" | "front" | "back">; answerShown: boolean; playable: boolean; Content: ComponentType<{ html: string; className?: string }>; /** A control under each side: read aloud, on the web. A cloze card has the one of `front`. */ tools?: { front?: ReactNode; back?: ReactNode } }) {
  const size = `bk-size-${cardSize(card.front)}`;
  return (
    <>
      {card.kind === "cloze" ? (
        // One sentence: the blank turns into the answer.
        <>
          <div className="bk-stack">
            <Content className={`bk-word bk-cloze ${size}`} html={answerShown ? card.back : card.front} />
            {/* The other side, unseen: it holds its height. */}
            <div className="bk-reserve" aria-hidden="true"><Content className={`bk-word bk-cloze ${size}`} html={answerShown ? card.front : card.back} /></div>
          </div>
          {tools?.front}
          {answerShown ? <Rule /> : <div className="bk-reserve" aria-hidden="true"><Rule /></div>}
        </>
      ) : (
        <Content className={`bk-word ${size}${playable ? "" : " bk-nope"}`} html={card.front} />
      )}
      {card.kind !== "cloze" && tools?.front}
      {!playable && <p className="bk-note">{NOT_SHOWN}</p>}
      {playable && card.kind !== "cloze" && (
        // Before the flip this holds the answer's room, so the front does not move when the answer comes.
        <div className={answerShown ? "bk-shown" : "bk-reserve"} aria-hidden={!answerShown}>
          <Rule />
          <Content className="bk-answer" html={card.back} />
          {tools?.back}
        </div>
      )}
    </>
  );
}
