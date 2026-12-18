import { useEffect, useState } from "react";
import type { Engine } from "../engine";
import { objectUrl } from "./sound";

/**
 * Object URLs for stored images, by name. Names that are not stored have none.
 * A URL is freed after the next map is on screen, so the image never shows a freed URL, and again when the screen goes.
 */
export function useImageUrls(names: string[], media: Engine["media"] | undefined) {
  const [urls, setUrls] = useState(() => new Map<string, string>());
  const key = JSON.stringify(names);

  useEffect(() => {
    if (!media) return;
    let live = true;
    (async () => {
      const files = names.length > 0 ? await media(names) : new Map();
      if (!live) return;
      setUrls(new Map([...files].map(([name, file]) => [name, objectUrl(file)])));
    })().catch(console.error);
    return () => {
      live = false;
    };
    // `key` stands for `names`, which is a new array on every render.
  }, [key, media]);

  useEffect(() => () => urls.forEach((url) => URL.revokeObjectURL(url)), [urls]);
  return urls;
}
