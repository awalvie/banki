import { useEffect, useState } from "react";
import { Image, Text, View } from "react-native";
import { mediaName, mediaRefs } from "../../app/src/engine";
import { dataUrl } from "./data-url";
import { useEngine } from "./engine-context";
import { font, useTheme } from "./theme";

/** The address in an `<img>` tag. */
const SRC = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i;
/**
 * The pictures of a field, small, from its `<img>` tags. They stay on the card: the phone cannot add or take off one
 * yet. One that is not stored, or that a phone cannot draw (SVG), has a box with its name. So has a sound.
 */
export function Pictures({ tags }: { tags: string[] }) {
  const { c, s } = useTheme();
  const { engine } = useEngine();
  const [uris, setUris] = useState(new Map<string, string>());
  const key = tags.join("");

  useEffect(() => {
    let live = true;
    engine?.media(mediaRefs(key).images).then(
      (files) => live && setUris(new Map([...files].filter(([, f]) => f.type !== "image/svg+xml").map(([name, f]) => [name, dataUrl(f)]))),
      (e) => console.error(e),
    );
    return () => void (live = false);
  }, [engine, key]);

  if (tags.length === 0) return null;
  const size = { width: 72, height: 72, borderRadius: s.radiusSm, backgroundColor: c.bgSunk } as const;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: s.space2 }}>
      {tags.map((tag, i) => {
        const found = SRC.exec(tag);
        const src = found?.[1] ?? found?.[2] ?? found?.[3] ?? "";
        const uri = src.startsWith("data:image/") && !src.startsWith("data:image/svg") ? src : uris.get(mediaName(src));
        return uri ? (
          <Image key={i} source={{ uri }} accessibilityLabel="Picture" accessible resizeMode="contain" style={size} />
        ) : (
          <View key={i} style={[size, { justifyContent: "center", padding: s.space1 }]}>
            <Text numberOfLines={3} style={{ fontFamily: font.ui, fontSize: s.textXs, textAlign: "center", color: c.textMuted }}>{mediaName(src) || mediaRefs(tag).sounds[0] || "Picture"}</Text>
          </View>
        );
      })}
    </View>
  );
}
