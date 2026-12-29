import { useEffect, useRef, useState } from "react";
import type { Engine } from "../engine";
import { objectUrl } from "./sound-player";

/** A number that goes up when a sync brought files and this part of the screen still misses one. */
export function useNewFiles(onFiles: Engine["onMediaChange"] | undefined, missing: boolean) {
  const [count, setCount] = useState(0);
  const wanted = useRef(missing);
  wanted.current = missing;
  useEffect(() => onFiles?.(() => wanted.current && setCount((n) => n + 1)), [onFiles]);
  return count;
}

/**
 * Object URLs for stored images, by name. Names that are not stored have none.
 * `loaded` is false until the store has answered for these names, so a missing image is not shown as missing while it loads.
 * A URL is freed after the next map is on screen, so the image never shows a freed URL, and again when the screen goes.
 */
export function useImageUrls(names: string[], media: Engine["media"] | undefined, onFiles?: Engine["onMediaChange"]) {
  const [found, setFound] = useState({ urls: new Map<string, string>(), key: "" });
  const key = JSON.stringify(names);
  const again = useNewFiles(onFiles, found.key !== key || found.urls.size < names.length);

  useEffect(() => {
    if (!media) return;
    let live = true;
    (async () => {
      const files = names.length > 0 ? await media(names) : new Map();
      if (!live) return;
      // With the same files as before, the card is not drawn again.
      setFound((was) => (was.key === key && was.urls.size === files.size ? was : { urls: new Map([...files].map(([name, file]) => [name, objectUrl(file)])), key }));
    })().catch(console.error);
    return () => {
      live = false;
    };
    // `key` stands for `names`, which is a new array on every render.
  }, [key, media, again]);

  const { urls } = found;
  useEffect(() => () => urls.forEach((url) => URL.revokeObjectURL(url)), [urls]);
  return { urls, loaded: found.key === key };
}
