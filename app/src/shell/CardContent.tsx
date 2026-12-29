import { useLayoutEffect, useMemo, useRef, type ComponentProps } from "react";
import { Button as RACButton } from "react-aria-components";
import { ankiMathjax } from "../engine";
import { cleanCardHtml, imageNames, takeSounds, withMedia } from "./card-html";
import { CardMedia } from "./card-media";
import { useEngine } from "./engine-context";
import { useImageUrls } from "./image-urls";
import { drawMaths } from "./load-maths";
import { useSound } from "./sound";

const MediaPress = ({ className, label, onPress, children }: ComponentProps<Parameters<typeof CardMedia>[0]["Button"]>) => (
  <RACButton className={className} aria-label={label} onPress={onPress}>{children}</RACButton>
);

/**
 * The only place card text becomes markup. The text is cleaned first (see `cleanCardHtml`), and maths is drawn from
 * the cleaned text (see `drawMaths`).
 * A local image name shows the stored file, and `[sound:...]` becomes a small play button or a video box.
 */
/** `silent`: no play buttons and no video, and their files are not read (a page to print). `inReview`: large play buttons that name their keys. */
export function CardContent({ html, className, silent, inReview = false }: { html: string; className?: string; silent?: boolean; inReview?: boolean }) {
  const { toggle } = useSound();
  const { html: text, sounds } = useMemo(() => takeSounds(ankiMathjax(html)), [html]);
  const clean = useMemo(() => cleanCardHtml(text), [text]);
  const { engine } = useEngine();
  const { urls, loaded } = useImageUrls(useMemo(() => imageNames(clean), [clean]), engine?.media, engine?.onMediaChange);
  const markup = useMemo(() => withMedia(clean, urls, loaded), [clean, urls, loaded]);
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = body.current!;
    el.innerHTML = markup;
    drawMaths(el);
  }, [markup]);
  return (
    <div className={className}>
      <div ref={body} />
      <CardMedia names={silent ? [] : sounds} media={engine?.media} onFiles={engine?.onMediaChange} onToggle={(name) => void toggle(name)} Button={MediaPress} big={inReview} keys={inReview} />
    </div>
  );
}
