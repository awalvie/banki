import type { ComponentType, ReactNode } from "react";
import type { Card } from "../engine";
import { cardSize } from "./card-size";
import { PictureFrame, ShapeArea, ShapeMark, ShapeText } from "./occlusion-picture";
import { NOT_SHOWN } from "./review-text";

/** A wavy rule that draws itself between the question and the answer. */
function Rule() {
  return (
    <svg className="bk-rule" viewBox="0 0 64 10" aria-hidden="true">
      <path d="M3 6c8-5 12 3 20 0s12-4 19-1 12 2 19-1" stroke="currentColor" strokeWidth="4" strokeLinecap="round" fill="none" pathLength={80} />
    </svg>
  );
}

type Content = ComponentType<{ html: string; className?: string }>;

/** A picture card: the picture changes in place when the asked box opens. */
function Occlusion({ front, back, occlusion, answerShown, Content, tools }: { front: string; back: string; occlusion: NonNullable<Card["occlusion"]>; answerShown: boolean; Content: Content; tools?: { front?: ReactNode; back?: ReactNode } }) {
  const { asked, covered, texts, image, place, count } = occlusion;
  return (
    <>
      {front !== "" && <Content className="bk-occ-title" html={front} />}
      {tools?.front}
      <PictureFrame image={<Content html={image} />} role="img" aria-label={`Box ${place} of ${count} is ${answerShown ? "open" : "hidden"}`}>
        {(size) => (
          <>
            {covered.map((shape, i) => <ShapeArea key={i} className="bk-occ-mask" shape={shape} size={size} />)}
            {asked.map((shape, i) =>
              answerShown ? (
                <g key={i}>
                  <ShapeArea className="bk-occ-halo" shape={shape} size={size} />
                  <ShapeArea className="bk-occ-open" shape={shape} size={size} />
                </g>
              ) : (
                <g key={i}>
                  <ShapeArea className="bk-occ-ask" shape={shape} size={size} />
                  <ShapeMark shape={shape} size={size}>?</ShapeMark>
                </g>
              ),
            )}
            {texts.map((shape, i) => <ShapeText key={i} shape={shape} size={size} />)}
          </>
        )}
      </PictureFrame>
      {back !== "" && (
        <div className={answerShown ? "bk-shown" : "bk-reserve"} aria-hidden={!answerShown}>
          <Rule />
          <Content className="bk-answer" html={back} />
          {tools?.back}
        </div>
      )}
    </>
  );
}

/**
 * What a card face holds, for the web and the phone app (styles: card.css). `Content` turns card text into markup.
 * `playable` is false for a card banki cannot show.
 */
export function CardSides({ card, answerShown, playable, Content, tools }: { card: Pick<Card, "kind" | "front" | "back" | "occlusion">; answerShown: boolean; playable: boolean; Content: Content; /** A control under each side: read aloud, on the web. A cloze card has the one of `front`. */ tools?: { front?: ReactNode; back?: ReactNode } }) {
  if (card.occlusion) return <Occlusion front={card.front} back={card.back} occlusion={card.occlusion} answerShown={answerShown} Content={Content} tools={tools} />;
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
        playable && <Content className={`bk-word ${size}`} html={card.front} />
      )}
      {card.kind !== "cloze" && tools?.front}
      {/* A card banki cannot show: why, then its source, small and quiet. */}
      {!playable && (
        <>
          <p className="bk-nope">{NOT_SHOWN}</p>
          <Content className="bk-maths-source" html={card.front} />
        </>
      )}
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
