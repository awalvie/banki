import { useEffect, useRef, useState } from "react";
import { Button as RACButton, FileTrigger } from "react-aria-components";
import type { NewPicture } from "../engine";
import { CardContent } from "./CardContent";
import { useEngine } from "./engine-context";
import { failedLine } from "./failed";
import { IconClose, IconPicture } from "./icons";
import { NotAPicture, preparePicture } from "./picture";
import { objectUrl } from "./sound";
import { toast } from "sonner";

export type Side = "front" | "back";

/**
 * A picture of one side of the card being written: its `<img>` tag, and whether it goes before or after the text.
 * A picture added now also has its file, which is stored only when the card is saved.
 */
export type EditedPicture = { tag: string; before: boolean; added?: NewPicture & { url: string } };

export const openPictures = ({ before, after }: { before: string[]; after: string[] }): EditedPicture[] => [
  ...before.map((tag) => ({ tag, before: true })),
  ...after.map((tag) => ({ tag, before: false })),
];

export const NOT_A_PICTURE = "banki can't use that file as a picture.";

/**
 * Takes files for a side and makes them pictures of it. The new files wait in memory, so a closed editor stores
 * nothing. `busy` while one is made ready.
 */
export function usePictures(add: (side: Side, picture: EditedPicture) => void) {
  const { engine } = useEngine();
  const [busy, setBusy] = useState(0);
  const [refused, setRefused] = useState<Side | null>(null);
  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((url) => URL.revokeObjectURL(url)), []);
  const take = async (side: Side, files: Iterable<File>) => {
    setRefused(null);
    setBusy((n) => n + 1);
    for (const file of files) {
      try {
        const { bytes, ext } = await preparePicture(file);
        const name = await engine!.pictureName(bytes, ext);
        const url = objectUrl({ bytes, type: ext === "svg" ? "image/svg+xml" : `image/${ext}` });
        urls.current.push(url);
        add(side, { tag: `<img src="${name}">`, before: false, added: { name, bytes, url } });
      } catch (e) {
        if (e instanceof NotAPicture) setRefused(side);
        else {
          console.error(e);
          toast.error(failedLine(e, "banki couldn't add the picture."));
        }
      }
    }
    setBusy((n) => n - 1);
  };
  return { take, busy: busy > 0, refused, clear: () => setRefused(null) };
}

/** The small button in the corner of a field: choose a picture file. */
export function PictureButton({ side, onFiles }: { side: Side; onFiles: (files: File[]) => void }) {
  return (
    <FileTrigger acceptedFileTypes={["image/*"]} allowsMultiple onSelect={(files) => files && onFiles([...files])}>
      <RACButton className="bk-icon bk-pic-add" aria-label={`Add a picture to the ${side}`}><IconPicture /></RACButton>
    </FileTrigger>
  );
}

/** The pictures of a side, small, each with a button that takes it off the card. */
export function Pictures({ side, pictures, onRemove }: { side: Side; pictures: EditedPicture[]; onRemove: (at: number) => void }) {
  // The sounds of the side are in the same list: `Sounds` shows them.
  const shown = pictures.flatMap((picture, at) => (picture.tag.startsWith("[sound:") ? [] : [{ ...picture, at }]));
  if (shown.length === 0) return null;
  return (
    <ul className="bk-pics">
      {shown.map(({ tag, added, at }, i) => (
        <li key={`${i}-${tag}`} className="bk-pic">
          {added ? <img src={added.url} alt="Picture" /> : <CardContent html={tag} />}
          <RACButton className="bk-pic-remove" aria-label={`Remove picture ${i + 1} from the ${side}`} onPress={() => onRemove(at)}>
            <span><IconClose /></span>
          </RACButton>
        </li>
      ))}
    </ul>
  );
}
