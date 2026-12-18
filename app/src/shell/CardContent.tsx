import { useEffect, useMemo, useState } from "react";
import { Button as RACButton } from "react-aria-components";
import { cleanCardHtml, imageNames, takeSounds, withMedia } from "./card-html";
import { useEngine } from "./engine-context";
import { IconSound } from "./icons";
import { objectUrl, useSound } from "./sound";

/** Object URLs for the stored images that cleaned card text shows. They are freed when the text changes or goes. */
function useImageUrls(clean: string) {
  const { engine } = useEngine();
  const [urls, setUrls] = useState(new Map<string, string>());
  const names = useMemo(() => imageNames(clean), [clean]);
  useEffect(() => {
    let live = true;
    const made: string[] = [];
    (async () => {
      const files = names.length > 0 && engine ? await engine.media(names) : new Map();
      if (!live) return;
      const next = new Map<string, string>();
      for (const [name, file] of files) {
        const url = objectUrl(file);
        made.push(url);
        next.set(name, url);
      }
      setUrls(next);
    })().catch(console.error);
    return () => {
      live = false;
      made.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [names, engine]);
  return urls;
}

/**
 * The only place card text becomes markup. The text is cleaned first (see `cleanCardHtml`).
 * A local image name shows the stored file, and `[sound:...]` becomes a small play button.
 */
export function CardContent({ html, className }: { html: string; className?: string }) {
  const play = useSound();
  const { html: text, sounds } = useMemo(() => takeSounds(html), [html]);
  const clean = useMemo(() => cleanCardHtml(text), [text]);
  const urls = useImageUrls(clean);
  const markup = useMemo(() => withMedia(clean, urls), [clean, urls]);
  return (
    <div className={className}>
      <div dangerouslySetInnerHTML={{ __html: markup }} />
      {sounds.length > 0 && (
        <div className="bk-sounds" onClick={(e) => e.stopPropagation()}>
          {sounds.map((name, i) => (
            <RACButton key={`${i}-${name}`} className="bk-icon bk-sound" aria-label={`Play ${name}`} onPress={() => void play(name)}><IconSound /></RACButton>
          ))}
        </div>
      )}
    </div>
  );
}
