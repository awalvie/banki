import { useEffect, useRef, useState } from "react";
import { Image, Pressable, Text, View } from "react-native";
import { mediaName, mediaRefs } from "../../app/src/engine";
import { failedLine } from "../../app/src/shell/failed";
import { NotAPicture, PICTURE_FAILED, type EditedPicture } from "../../app/src/shell/picture-rules";
import type { Side } from "./card-form";
import { dataUrl } from "./data-url";
import { useEngine } from "./engine-context";
import { IconCamera, IconClose, IconPicture } from "./icons";
import { NoCamera, pickPictures, preparePicture, type Source } from "./picture";
import { font, useTheme } from "./theme";
import { useToast } from "./toast";

/**
 * Takes photos for a side and makes them pictures of it (app/src/shell/pictures-field.tsx). The new files wait in
 * memory, so a closed editor stores nothing. `busy` while one is made ready.
 */
export function usePictures(add: (side: Side, picture: EditedPicture) => void) {
  const { engine } = useEngine();
  const toast = useToast();
  const [busy, setBusy] = useState(0);
  const [refused, setRefused] = useState<Side | null>(null);
  // Two presses must not open two pickers.
  const picking = useRef(false);
  const failed = (side: Side) => (e: unknown) => {
    if (e instanceof NotAPicture) return setRefused(side);
    console.error(e);
    toast(e instanceof NoCamera ? "Allow banki to use the camera in the phone's settings." : failedLine(e, PICTURE_FAILED));
  };
  const take = async (side: Side, source: Source) => {
    if (picking.current) return;
    picking.current = true;
    setRefused(null);
    setBusy((n) => n + 1);
    try {
      for (const uri of await pickPictures(source)) {
        try {
          const { bytes, ext } = await preparePicture(uri);
          const name = await engine!.pictureName(bytes, ext);
          const url = dataUrl({ bytes, type: ext === "svg" ? "image/svg+xml" : `image/${ext === "jpg" ? "jpeg" : ext}` });
          add(side, { tag: `<img src="${name}">`, before: false, added: { name, bytes, url } });
        } catch (e) {
          failed(side)(e);
        }
      }
    } catch (e) {
      failed(side)(e);
    } finally {
      picking.current = false;
      setBusy((n) => n - 1);
    }
  };
  return { take, busy: busy > 0, refused, clear: () => setRefused(null) };
}

/** The two small buttons in the corner of a field: choose a photo, or take one. */
export function PictureButtons({ side, onPick }: { side: Side; onPick: (source: Source) => void }) {
  const { c } = useTheme();
  const button = (label: string, source: Source, Icon: typeof IconPicture) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => onPick(source)} style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: pressed ? c.line : "transparent" })}>
      <Icon color={c.textMuted} />
    </Pressable>
  );
  return (
    <View style={{ flexDirection: "row" }}>
      {button(`Add a picture to the ${side}`, "library", IconPicture)}
      {button(`Take a picture for the ${side}`, "camera", IconCamera)}
    </View>
  );
}

/** The address in an `<img>` tag. */
const SRC = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i;

/**
 * The pictures and sounds of a side, small, each with a button that takes it off the card. A picture that is not
 * stored, or that a phone cannot draw (SVG), has a box with its name. So has a sound.
 */
export function Pictures({ side, pictures, onRemove }: { side: Side; pictures: EditedPicture[]; onRemove: (at: number) => void }) {
  const { c, s } = useTheme();
  const { engine } = useEngine();
  const [uris, setUris] = useState(new Map<string, string>());
  const key = pictures.filter((p) => !p.added).map((p) => p.tag).join("");

  useEffect(() => {
    let live = true;
    engine?.media(mediaRefs(key).images).then(
      (files) => live && setUris(new Map([...files].filter(([, f]) => f.type !== "image/svg+xml").map(([name, f]) => [name, dataUrl(f)]))),
      (e) => console.error(e),
    );
    return () => void (live = false);
  }, [engine, key]);

  if (pictures.length === 0) return null;
  const size = { width: 72, height: 72, borderRadius: s.radiusSm, backgroundColor: c.bgSunk } as const;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: s.space3 }}>
      {pictures.map(({ tag, added }, i) => {
        const found = SRC.exec(tag);
        const src = found?.[1] ?? found?.[2] ?? found?.[3] ?? "";
        const sound = mediaRefs(tag).sounds[0];
        const uri = added ? (added.url.startsWith("data:image/svg") ? undefined : added.url) : src.startsWith("data:image/") && !src.startsWith("data:image/svg") ? src : uris.get(mediaName(src));
        return (
          <View key={`${i}-${tag}`}>
            {uri ? (
              <Image source={{ uri }} accessibilityLabel="Picture" accessible resizeMode="contain" style={size} />
            ) : (
              <View style={[size, { justifyContent: "center", padding: s.space1 }]}>
                <Text numberOfLines={3} style={{ fontFamily: font.ui, fontSize: s.textXs, textAlign: "center", color: c.textMuted }}>{mediaName(src) || sound || "Picture"}</Text>
              </View>
            )}
            {/* The disc is small; the place to touch is 44. */}
            <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${sound ?? `picture ${i + 1 - pictures.slice(0, i).filter((p) => p.tag.startsWith("[sound:")).length}`} from the ${side}`} onPress={() => onRemove(i)} hitSlop={8} style={{ position: "absolute", top: -10, right: -10, width: 32, height: 32, alignItems: "center", justifyContent: "center" }}>
              <View style={{ width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: c.text }}>
                <IconClose color={c.bg} size={12} />
              </View>
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}
