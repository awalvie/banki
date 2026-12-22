import { useEffect, useState, useSyncExternalStore, type ComponentType, type ReactNode } from "react";
import { isVideoName, type Engine } from "../engine";
import { IconPause, IconPlay } from "./icons";
import { canPlaySound, objectUrl, setSpeed, soundState, SPEEDS, watchSound } from "./sound-player";
import "./card-media.css";

/** A file type that says: the app did not send this file to the card face, because it is too big. */
export const TOO_BIG = "banki/too-big";

export type MediaButton = ComponentType<{ className: string; label: string; onPress: () => void; children: ReactNode }>;

/** A clear picture of one dot. Without a poster, Android's WebView draws a large grey play icon. */
const NO_POSTER = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

type VideoProps = { name: string; media: Engine["media"] | undefined; playing: boolean; onToggle: () => void; Button: MediaButton };

/** A video on a card: a box the size of a picture, with play and pause. It never takes the whole screen. */
function Video({ name, media, playing, onToggle, Button }: VideoProps) {
  const [url, setUrl] = useState("");
  const [line, setLine] = useState("");
  useEffect(() => {
    let live = true;
    let made = "";
    setLine("");
    media?.([name]).then(
      (files) => {
        if (!live) return;
        const file = files.get(name);
        if (!file) return setLine(`banki can't find ${name} in the deck.`);
        if (file.type === TOO_BIG) return setLine(`${name} is over 10 MB, too big to play on the phone.`);
        made = objectUrl(file);
        setUrl(made);
      },
      (e) => console.error(e),
    );
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
      setUrl("");
    };
  }, [name, media]);

  if (line) return <p className="bk-note">{line}</p>;
  // The poster hides the first frame until something plays or seeks. The `#t` in the address seeks to it.
  return (
    <div className="bk-video">
      <video src={url ? `${url}#t=0.001` : undefined} poster={NO_POSTER} data-name={name} aria-label={name} playsInline preload="metadata" disablePictureInPicture onClick={onToggle} onError={() => url && setLine(`banki can't play ${name} here.`)} />
      <Button className="bk-icon bk-sound" label={`${playing ? "Pause" : "Play"} ${name}`} onPress={onToggle}>{playing ? <IconPause /> : <IconPlay />}</Button>
    </div>
  );
}

/** What `[sound:...]` marks become: a video box for each video, a play button for each sound, and the speed. */
export function CardMedia({ names, media, onToggle, Button }: { names: string[]; media: Engine["media"] | undefined; onToggle: (name: string) => void; Button: MediaButton }) {
  const { playing, speed, failed } = useSyncExternalStore(watchSound, soundState);
  if (names.length === 0) return null;
  const videos = names.filter(isVideoName);
  const sounds = names.filter((name) => !isVideoName(name));
  const playable = sounds.filter((name) => canPlaySound(name) && !failed.has(name));
  const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!;
  return (
    // A press here must not show the answer.
    <div onClick={(e) => e.stopPropagation()}>
      {videos.map((name, i) => <Video key={`${i}-${name}`} name={name} media={media} playing={playing === name} onToggle={() => onToggle(name)} Button={Button} />)}
      {sounds.filter((name) => !playable.includes(name)).map((name, i) => <p key={`${i}-${name}`} className="bk-note">banki can't play {name} here.</p>)}
      {playable.length + videos.length > 0 && (
        <div className="bk-sounds">
          {playable.map((name, i) => (
            <Button key={`${i}-${name}`} className="bk-icon bk-sound" label={`${playing === name ? "Pause" : "Play"} ${name}`} onPress={() => onToggle(name)}>
              {playing === name ? <IconPause /> : <IconPlay />}
            </Button>
          ))}
          <Button className="bk-speed" label={`Speed ${speed}. Change to ${next}`} onPress={() => setSpeed(next)}>{speed}×</Button>
        </div>
      )}
    </div>
  );
}
