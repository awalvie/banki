import { useEffect, useRef, type ReactNode } from "react";
import { Button as RACButton } from "react-aria-components";
import { speechText, type Card, type StudyOptions } from "../engine";
import { soundNames } from "./card-html";
import { KeyHint } from "./card-media";
import { IconSpeak } from "./icons";
import { stopSound, useSound } from "./sound";
import { speak, useVoices, voiceFor } from "./speech";

/**
 * Read aloud in Review. A side gets a button when its deck has a language for it, a voice of the device speaks that
 * language, the side has words, and it has no sound file of its own. `shown` names the card and side on screen.
 */
export function useReadAloud({ card, study, answerShown, shown }: { card: Card | null; study: StudyOptions | undefined; answerShown: boolean; shown: string }) {
  const voices = useVoices();
  const { playAll, playByItself } = useSound();
  // A cloze is one sentence, so one language. A card asked back to front has the languages the other way round.
  const front = (card?.mirrored ? study?.speakBack : study?.speakFront) ?? null;
  const back = card?.kind === "cloze" ? front : ((card?.mirrored ? study?.speakFront : study?.speakBack) ?? null);

  const side = (html: string, lang: string | null) => {
    const sounds = soundNames(html);
    const text = sounds.length === 0 && lang && voiceFor(voices, lang) ? speechText(html) : "";
    return { sound: lang ? sounds[0] : undefined, say: text ? () => (stopSound(), speak(text, lang!)) : null };
  };
  const asked = side(card?.front ?? "", front);
  const answered = side(card?.back ?? "", back);
  const now = answerShown ? answered : asked;

  // By itself: each side once, when it shows. Voices that load late get their turn.
  const done = useRef("");
  useEffect(() => {
    if (!card || !study?.speakAuto || done.current === shown) return;
    const sounds = soundNames(answerShown ? card.back : card.front);
    if (sounds.length > 0) void playByItself(sounds);
    else if (!now.say) return;
    else now.say();
    done.current = shown;
  }, [card, study, shown, voices, playByItself]);

  const button = (label: string, say: (() => unknown) | null): ReactNode =>
    say && (
      <div className="bk-sounds" onClick={(e) => e.stopPropagation()}>
        <RACButton className="bk-play" aria-label={label} onPress={() => void say()}><IconSpeak />Read<KeyHint name="R" /></RACButton>
      </div>
    );

  return {
    /** For `CardSides`. */
    tools: card?.kind === "cloze" ? { front: button("Read aloud", now.say) } : { front: button("Read the front aloud", asked.say), back: button("Read the back aloud", answered.say) },
    /** The key: the answer when it shows and can be read, else the question. */
    readAloud: () => void ((answerShown && answered.say) || asked.say)?.(),
    /** R: what the answer has when it shows, its sounds or a voice, else what the question has. */
    replay: () => {
      if (!card) return;
      const sides = [{ html: card.front, say: asked.say }];
      if (answerShown) sides.unshift({ html: card.back, say: answered.say });
      for (const { html, say } of sides) {
        const sounds = soundNames(html);
        if (sounds.length > 0) return void playAll(sounds);
        if (say) return void say();
      }
    },
  };
}
