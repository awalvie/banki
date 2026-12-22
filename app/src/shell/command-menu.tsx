import { Command } from "cmdk";
import { useEffect, useState } from "react";
import type { Card } from "../engine";
import { previewText } from "./card-html";
import { GROUP_HEADINGS, matchScore, type CommandGroup, type MenuCommand } from "./commands";
import { DeckPath } from "./deck-path";
import { useEngine } from "./engine-context";
import { deckLabel, rowBack, rowFront } from "./format";
import { Sheet } from "./Sheet";

const GROUPS = Object.keys(GROUP_HEADINGS).filter((g) => g !== "cards") as CommandGroup[];

const CARD_ROWS = 5;
/** The search waits this long after a key. */
const SEARCH_DELAY_MS = 150;

/** The cards of every deck with the words of `query`. `pending`: their answer for this query is not here yet. */
function useCardHits(query: string) {
  const { engine } = useEngine();
  const [found, setFound] = useState<{ query: string; cards: Card[] }>({ query: "", cards: [] });
  const asked = query.trim();
  const wanted = asked.length >= 2;
  useEffect(() => {
    if (!engine || !wanted) return setFound({ query: "", cards: [] });
    const abort = new AbortController();
    const timer = setTimeout(() => {
      engine.findCards(asked, { limit: CARD_ROWS, signal: abort.signal }).then(
        (cards) => !abort.signal.aborted && setFound({ query: asked, cards }),
        (e) => console.error(e),
      );
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [engine, asked, wanted]);
  // The last answer stays until the next one, so the list does not blink at each key.
  return { cards: wanted ? found.cards : [], pending: wanted && found.query !== asked };
}

/** Card rows are found by the engine, not by cmdk. The low score keeps their group under the others. */
const score = (value: string, search: string, keywords: string[] = []) => (value.startsWith("card-") ? 0.001 : matchScore(search, keywords));

function Menu({ commands, onRun }: { commands: MenuCommand[]; onRun: (c: MenuCommand) => void }) {
  const { flat } = useEngine();
  const [search, setSearch] = useState("");
  const { cards, pending } = useCardHits(search);
  const open = (card: Card) => onRun({ id: `card-${card.id}`, label: "", group: "cards", action: { kind: "go", route: { name: "deck", id: card.deckId, card: card.id } } });
  return (
    <Command className="bk-cmd" label="Command menu" filter={score}>
      <Command.Input className="bk-cmd-input" placeholder="Find a card or a deck" value={search} onValueChange={setSearch} autoFocus />
      {/* Outside the list: a list box with no option in it is wrong for a screen reader, so it is hidden then. */}
      {!pending && <Command.Empty className="bk-cmd-empty">Nothing found.</Command.Empty>}
      <Command.List className="bk-cmd-list">
        {GROUPS.map((group) => (
          <Command.Group key={group} heading={GROUP_HEADINGS[group]} className="bk-cmd-group">
            {commands.filter((c) => c.group === group).map((c) => (
              <Command.Item key={c.id} value={c.id} keywords={[c.label, ...(c.keywords ?? [])]} disabled={!c.action} className="bk-cmd-item" onSelect={() => onRun(c)}>
                <DeckPath text={c.label} />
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
                  <span className="bk-cmd-front" data-uicheck-user>{front}</span>
                  <span className="bk-cmd-back" data-uicheck-user>{rowBack(card, front, previewText(card.back))}</span>
                  {deck && <span className="bk-cmd-note bk-cmd-deck" data-uicheck-user>{deckLabel(flat, deck)}</span>}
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
