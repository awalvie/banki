import { cleanCardHtml } from "./card-html";

/** The only place card text becomes markup. The text is cleaned first (see `cleanCardHtml`). */
export function CardContent({ html, className }: { html: string; className?: string }) {
  return <div className={className} dangerouslySetInnerHTML={{ __html: cleanCardHtml(html) }} />;
}
