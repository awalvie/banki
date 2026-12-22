import { useState } from "react";
import { Autocomplete, Button as RACButton, Input, ListBox, ListBoxItem, SearchField, ToggleButton, useFilter } from "react-aria-components";
import type { CardFilter, DeckFilters } from "../engine";
import { formatCount, pathLabel } from "./format";
import { IconChevron, IconClose } from "./icons";
import { Sheet } from "./Sheet";
import "./deck-picker.css";

/** With more tags than this, the list has a search field. */
const SEARCH_FROM = 8;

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

function TagSheet({ tags, onPick, onClose }: { tags: DeckFilters["tags"]; onPick: (tag: string) => void; onClose: () => void }) {
  const { contains } = useFilter({ sensitivity: "base" });
  const search = tags.length > SEARCH_FROM;
  const list = (
    <ListBox className="bk-menu bk-decks" aria-label="Tags" autoFocus={search ? false : "first"} onAction={(key) => onPick(String(key))} renderEmptyState={() => <p className="bk-cmd-empty">Nothing found.</p>}>
      {tags.map((t) => (
        <ListBoxItem key={t.name} id={t.name} textValue={pathLabel(t.name)} className="bk-item bk-tag-item">
          <span className="bk-tag-name" data-uicheck-user>{pathLabel(t.name)}</span>
          <span className="bk-tag-count">{formatCount(t.cards)}</span>
        </ListBoxItem>
      ))}
    </ListBox>
  );
  return (
    <Sheet isOpen title="Tags" onClose={onClose}>
      <div className="bk-form bk-pick-sheet">
        {search ? (
          <Autocomplete filter={contains}>
            <SearchField className="bk-pick-search" aria-label="Search tags" autoFocus>
              <Input placeholder="Search tags" />
            </SearchField>
            <div className="bk-decks-scroll" tabIndex={0}>{list}</div>
          </Autocomplete>
        ) : list}
      </div>
    </Sheet>
  );
}

const CHIPS = [["starred", "Starred"], ["forgotten", "Often forgotten"], ["paused", "Paused"]] as const;

/** The filter chips of the deck page. A chip shows only when it finds something. */
export function FilterChips({ found, filter, onChange }: { found: DeckFilters; filter: CardFilter; onChange: (filter: CardFilter) => void }) {
  const [picking, setPicking] = useState(false);
  const without = () => {
    const { tag: _, ...rest } = filter;
    return rest;
  };
  return (
    <>
      {CHIPS.map(([key, label]) => found[key] > 0 && (
        <ToggleButton key={key} className="bk-chip" isSelected={filter[key] === true} onChange={(on) => {
          const { [key]: _, ...rest } = filter;
          onChange(on ? { ...rest, [key]: true } : rest);
        }}>{label} · {formatCount(found[key])}</ToggleButton>
      ))}
      {found.tags.length > 0 && (filter.tag === undefined ? (
        <RACButton className="bk-chip bk-chip-tag" onPress={() => setPicking(true)}>Tags<IconChevron /></RACButton>
      ) : (
        <RACButton className="bk-chip bk-chip-tag is-on" aria-label={`Clear tag ${filter.tag}`} onPress={() => onChange(without())}>
          <span className="bk-tag-name" data-uicheck-user>{pathLabel(filter.tag)}</span>
          <IconClose />
        </RACButton>
      ))}
      {picking && <TagSheet tags={found.tags} onClose={() => setPicking(false)} onPick={(tag) => { setPicking(false); onChange({ ...filter, tag }); }} />}
    </>
  );
}
