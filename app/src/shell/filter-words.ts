import type { CardFilter, DeckFilters } from "../engine";

// The filters of a deck: the words and rules that the web and the phone app share. No DOM here.

export const CHIPS = [["starred", "Starred"], ["forgotten", "Often forgotten"], ["paused", "Paused"]] as const;

/** The same filter, without the parts that find nothing now. null when every part still finds something. */
export function stale(filter: CardFilter, found: DeckFilters): CardFilter | null {
  const tag = filter.tag?.toLowerCase();
  const gone = (["paused", "starred", "forgotten"] as const).filter((k) => filter[k] && found[k] === 0);
  const noTag = tag !== undefined && !found.tags.some((t) => t.name.toLowerCase() === tag);
  if (gone.length === 0 && !noTag) return null;
  const next = { ...filter };
  for (const key of gone) delete next[key];
  if (noTag) delete next.tag;
  return next;
}
