import { useEffect, useState, useSyncExternalStore, type ComponentType, type ReactNode } from "react";
import { isVideoName, type Engine } from "../engine";
import { IconPause, IconPlay } from "./icons";
import { useNewFiles } from "./image-urls";
import { canPlaySound, objectUrl, setSpeed, soundState, speedAfter, watchSound } from "./sound-player";
import "./card-media.css";

/** A file type that says: the app did not send this file to the card face, because it is too big. */
export const TOO_BIG = "banki/too-big";

export type MediaButton = ComponentType<{ className: string; label: string; onPress: () => void; children: ReactNode }>;

/** A clear picture of one dot. Without a poster, Android's WebView draws a large grey play icon. */
const NO_POSTER = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

type VideoProps = { name: string; media: Engine["media"] | undefined; onFiles?: Engine["onMediaChange"]; playing: boolean; onToggle: () => void; Button: MediaButton };

/** A video on a card: a box the size of a picture, with play and pause. It never takes the whole screen. */
function Video({ name, media, onFiles, playing, onToggle, Button }: VideoProps) {
  const [url, setUrl] = useState("");
  const [line, setLine] = useState("");
  const again = useNewFiles(onFiles, url === "");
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
  }, [name, media, again]);

  if (line) return <p className="bk-note">{line}</p>;
  // The poster hides the first frame until something plays or seeks. The `#t` in the address seeks to it.
  return (
    <div className="bk-video">
      <video src={url ? `${url}#t=0.001` : undefined} poster={NO_POSTER} data-name={name} aria-label={name} playsInline preload="metadata" disablePictureInPicture onClick={onToggle} onError={() => url && setLine(`banki can't play ${name} here.`)} />
      <Button className="bk-icon bk-sound" label={`${playing ? "Pause" : "Play"} ${name}`} onPress={onToggle}>{playing ? <IconPause /> : <IconPlay />}</Button>
    </div>
  );
}

/** The key of a button that has a name of its own for screen readers. The letter comes from the style, so it is not in that name. */
export const KeyHint = ({ name }: { name: string }) => <span className="bk-keyhint" data-key={name} aria-hidden="true" />;

type MediaProps = {
  names: string[];
  media: Engine["media"] | undefined;
  /** Says that a sync brought files (web). */
  onFiles?: Engine["onMediaChange"];
  onToggle: (name: string) => void;
  Button: MediaButton;
  /** In Review: play buttons with a word on them, big enough to hit without a look. */
  big?: boolean;
  /** Show the keys of Review on the buttons. */
  keys?: boolean;
};

/** What `[sound:...]` marks become: a video box for each video, a play button for each sound, and the speed. */
export function CardMedia({ names, media, onFiles, onToggle, Button, big = false, keys = false }: MediaProps) {
  const { playing, speed, failed } = useSyncExternalStore(watchSound, soundState);
  if (names.length === 0) return null;
  const videos = names.filter(isVideoName);
  const sounds = names.filter((name) => !isVideoName(name));
  const playable = sounds.filter((name) => canPlaySound(name) && !failed.has(name));
  const next = speedAfter(speed);
  const hint = (key: string) => keys && <KeyHint name={key} />;
  return (
    // A press here must not show the answer.
    <div onClick={(e) => e.stopPropagation()}>
      {videos.map((name, i) => <Video key={`${i}-${name}`} name={name} media={media} onFiles={onFiles} playing={playing === name} onToggle={() => onToggle(name)} Button={Button} />)}
      {sounds.filter((name) => !playable.includes(name)).map((name, i) => <p key={`${i}-${name}`} className="bk-note">banki can't play {name} here.</p>)}
      {playable.length + videos.length > 0 && (
        <div className="bk-sounds">
          {playable.map((name, i) => (
            <Button key={`${i}-${name}`} className={big ? "bk-play" : "bk-icon bk-sound"} label={`${playing === name ? "Pause" : "Play"} ${name}`} onPress={() => onToggle(name)}>
              {playing === name ? <IconPause /> : <IconPlay />}
              {big && <span className="bk-play-word">{playing === name ? "Pause" : "Play"}</span>}
              {/* The key plays all of them, from the first. */}
              {big && i === 0 && hint("R")}
            </Button>
          ))}
          <Button className={big ? "bk-play bk-speed" : "bk-speed"} label={`Speed ${speed}. Change to ${next}`} onPress={() => setSpeed(next)}><span className="bk-speed-now">{speed}×</span>{big && hint("X")}</Button>
        </div>
      )}
    </div>
  );
}
