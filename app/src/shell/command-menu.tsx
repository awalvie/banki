import { Command } from "cmdk";
import { useEffect, useState, type ReactNode } from "react";
import type { Card } from "../engine";
import { useCardHits } from "./card-hits";
import { previewText } from "./card-html";
import { GROUP_HEADINGS, matchScore, type CommandGroup, type MenuCommand } from "./commands";
import { DeckPath } from "./deck-path";
import { useEngine } from "./engine-context";
import { deckLabel, rowBack, rowFront } from "./format";
import { IconBackup, IconDecks, IconExport, IconImport, IconKeys, IconPhone, IconPlus, IconProgress, IconSettings, IconTheme, IconUser } from "./icons";
import { watchMore } from "./more-below";
import { Sheet } from "./Sheet";

const GROUPS = Object.keys(GROUP_HEADINGS).filter((g) => g !== "cards") as CommandGroup[];

const ICONS: Record<string, ReactNode> = {
  import: <IconImport />, progress: <IconProgress />, "deck-progress": <IconProgress />, "add-card": <IconPlus />, "import-to": <IconImport />, export: <IconExport />,
  backup: <IconBackup />, account: <IconUser />, settings: <IconSettings />, theme: <IconTheme />, shortcuts: <IconKeys />, install: <IconPhone />,
};

/** Card rows are found by the engine, not by cmdk. The low score keeps their group under the others. */
const score = (value: string, search: string, keywords: string[] = []) => (value.startsWith("card-") ? 0.001 : matchScore(search, keywords));

function Menu({ commands, onRun }: { commands: MenuCommand[]; onRun: (c: MenuCommand) => void }) {
  const { flat, engine } = useEngine();
  const [search, setSearch] = useState("");
  const { cards, pending } = useCardHits(engine, search);
  const [box, list] = useState<HTMLDivElement | null>(null);
  useEffect(() => (box ? watchMore(box) : undefined), [box]);
  const open = (card: Card) => onRun({ id: `card-${card.id}`, label: "", group: "cards", action: { kind: "go", route: { name: "deck", id: card.deckId, card: card.id } } });
  return (
    <Command className="bk-cmd" label="Command menu" filter={score}>
      <Command.Input className="bk-cmd-input" placeholder="Find a card or a deck" value={search} onValueChange={setSearch} autoFocus />
      {/* Outside the list: a list box with no option in it is wrong for a screen reader, so it is hidden then. */}
      {!pending && <Command.Empty className="bk-cmd-empty">Nothing found.</Command.Empty>}
      <Command.List className="bk-cmd-list" ref={list}>
        {GROUPS.map((group) => (
          <Command.Group key={group} heading={GROUP_HEADINGS[group]} className="bk-cmd-group">
            {commands.filter((c) => c.group === group).map((c) => (
              <Command.Item key={c.id} value={c.id} keywords={[c.label, ...(c.keywords ?? [])]} disabled={!c.action} className="bk-cmd-item" onSelect={() => onRun(c)}>
                <span className="bk-lead" aria-hidden="true">{c.group === "decks" ? c.label.slice(0, c.label.indexOf(" ")) : ICONS[c.id]}</span>
                <DeckPath text={c.group === "decks" ? c.label.slice(c.label.indexOf(" ") + 1) : c.label} />
                {c.note && <span className="bk-cmd-note">{c.note}</span>}
              </Command.Item>
            ))}
          </Command.Group>
        ))}
        {cards.length > 0 && (
          <Command.Group heading={GROUP_HEADINGS.cards} className="bk-cmd-group">
            {cards.map((card) => {
              const front = rowFront(card, previewText(card.front));
              const deck = flat.find((d) => d.id === card.deckId);
              return (
                <Command.Item key={card.id} value={`card-${card.id}`} className="bk-cmd-item bk-cmd-card" onSelect={() => open(card)}>
                  <span className="bk-lead" aria-hidden="true">{deck?.emoji ?? <IconDecks />}</span>
                  <span className="bk-cmd-front" data-uicheck-user>{front}</span>
                  <span className="bk-cmd-back" data-uicheck-user>{rowBack(card, front, previewText(card.back))}</span>
                  {deck && <span className="bk-cmd-note bk-cmd-deck"><DeckPath text={deckLabel(flat, deck)} lines={1} /></span>}
                </Command.Item>
              );
            })}
          </Command.Group>
        )}
      </Command.List>
    </Command>
  );
}

/** Ctrl+K. A centre dialog on wide windows, a sheet on phones. Type to narrow, Up and Down to move, Enter to run. */
export function CommandMenu({ isOpen, commands, onRun, onClose }: { isOpen: boolean; commands: MenuCommand[]; onRun: (c: MenuCommand) => void; onClose: () => void }) {
  return (
    <Sheet isOpen={isOpen} title="Command menu" hideTitle onClose={onClose}>
      <Menu commands={commands} onRun={onRun} />
    </Sheet>
  );
}
