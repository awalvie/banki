import { useState } from "react";
import {
  Autocomplete, Button as RACButton, Input, Label, ListBox, ListBoxItem, Popover, SearchField, Select, SelectValue, useFilter,
} from "react-aria-components";
import type { FlatDeck } from "../engine";
import { DeckPath } from "./deck-path";
import { pathLabel } from "./format";
import { Sheet } from "./Sheet";
import "./deck-picker.css";

/** With more decks than this, the list has a search field. */
const SEARCH_FROM = 8;

/** The id of the "Top level" row. No deck has it. */
const TOP = 0;

type Choices = {
  decks: FlatDeck[];
  /** The words of a first row that is no deck: "Top level" or "All decks". */
  top?: string;
  onPick?: (id: number) => void;
};

/** The one list of decks to choose from, for a card and for a deck. With many decks, you can search it. */
function DeckChoices({ decks, top, onPick }: Choices) {
  const { contains } = useFilter({ sensitivity: "base" });
  const list = (
    <ListBox className="bk-menu bk-decks" aria-label="Decks" autoFocus={decks.length <= SEARCH_FROM ? "first" : false} onAction={onPick && ((key) => onPick(Number(key)))} renderEmptyState={() => <p className="bk-cmd-empty">Nothing found.</p>}>
      {top && (
        <ListBoxItem id={TOP} textValue={top} className="bk-item">
          {/* The room of an emoji, so the names line up. */}
          <span className="bk-no-emoji" aria-hidden="true">📚</span>
          {top}
        </ListBoxItem>
      )}
      {decks.map((d) => (
        <ListBoxItem key={d.id} id={d.id} textValue={pathLabel(d.path)} className="bk-item">
          <span aria-hidden="true">{d.emoji}</span>
          <DeckPath text={pathLabel(d.path)} />
        </ListBoxItem>
      ))}
    </ListBox>
  );
  if (decks.length <= SEARCH_FROM) return list;
  return (
    <Autocomplete filter={contains}>
      <SearchField className="bk-pick-search" aria-label="Search decks" autoFocus>
        <Input placeholder="Search decks" />
      </SearchField>
      {/* The search field moves through the list, so no row takes focus: the box that scrolls does, for the keyboard. */}
      <div className="bk-decks-scroll" tabIndex={0}>{list}</div>
    </Autocomplete>
  );
}

/** A "Deck" field: the deck that is chosen, and the list when you open it. */
export function DeckSelect({ decks, value, onChange, isDisabled }: { decks: FlatDeck[]; value: number; onChange: (id: number) => void; isDisabled?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <Select className="bk-field" isOpen={open} onOpenChange={setOpen} selectedKey={value} isDisabled={isDisabled} onSelectionChange={(key) => key !== null && onChange(Number(key))}>
      <Label className="bk-label">Deck</Label>
      <RACButton className="bk-select">
        <SelectValue />
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none" /></svg>
      </RACButton>
      <Popover className="bk-pop is-select bk-pick-pop">
        <DeckChoices decks={decks} />
      </Popover>
    </Select>
  );
}

/** A sheet to pick a deck in, for a move and for Progress: one press picks. `onPick` gets null for the `top` row. */
export function MoveSheet({ title, decks, top, onPick, onClose }: { title: string; decks: FlatDeck[]; top?: string; onPick: (deck: FlatDeck | null) => void; onClose: () => void }) {
  return (
    <Sheet isOpen title={title} onClose={onClose}>
      <div className="bk-form bk-pick-sheet">
        <DeckChoices decks={decks} top={top} onPick={(id) => onPick(decks.find((d) => d.id === id) ?? null)} />
      </div>
    </Sheet>
  );
}
