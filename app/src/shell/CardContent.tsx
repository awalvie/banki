import { useMemo } from "react";
import { Button as RACButton } from "react-aria-components";
import { cleanCardHtml, imageNames, takeSounds, withMedia } from "./card-html";
import { useEngine } from "./engine-context";
import { IconSound } from "./icons";
import { useImageUrls } from "./image-urls";
import { useSound } from "./sound";

/**
 * The only place card text becomes markup. The text is cleaned first (see `cleanCardHtml`).
 * A local image name shows the stored file, and `[sound:...]` becomes a small play button.
 */
export function CardContent({ html, className }: { html: string; className?: string }) {
  const play = useSound();
  const { html: text, sounds } = useMemo(() => takeSounds(html), [html]);
  const clean = useMemo(() => cleanCardHtml(text), [text]);
  const { engine } = useEngine();
  const { urls, loaded } = useImageUrls(useMemo(() => imageNames(clean), [clean]), engine?.media);
  const markup = useMemo(() => withMedia(clean, urls, loaded), [clean, urls, loaded]);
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
