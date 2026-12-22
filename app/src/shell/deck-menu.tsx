import { useEffect, useRef, useState, type Key } from "react";
import { Button as RACButton, Menu, MenuItem, MenuSection, MenuTrigger, Popover, Separator } from "react-aria-components";
import { toast } from "sonner";
import { relatives, type DeckNode, type FlatDeck } from "../engine";
import { CoverDialog, DeleteDialog, PerDayDialog, RenameDialog } from "./deck-dialogs";
import { MoveSheet } from "./deck-picker";
import { NameDialog } from "./dialogs";
import { exportDeck } from "./export";
import { failedLine } from "./failed";
import { deckLabel } from "./format";
import { useEngine } from "./engine-context";
import { IconDots } from "./icons";
import { useNarrow } from "./media";
import { go } from "./route";
import { Sheet } from "./Sheet";

type Dialog = "rename" | "cover" | "perDay" | "subDeck" | "move" | "delete";
type Item = Dialog | "export";

const ITEMS: { id: Item; label: string; danger?: boolean }[][] = [
  [
    { id: "subDeck", label: "New sub-deck" },
    { id: "move", label: "Move deck" },
  ],
  [
    { id: "rename", label: "Rename" },
    { id: "cover", label: "Change cover" },
    { id: "perDay", label: "New cards a day" },
    { id: "export", label: "Export to Anki" },
  ],
  [{ id: "delete", label: "Delete deck", danger: true }],
];

/** The rows of the menu. `canMove`: there is a place to move the deck to. */
const items = (canMove: boolean) =>
  ITEMS.map((group, i) => (
    <MenuSection key={i}>
      {i > 0 && <Separator className="bk-sep" />}
      {group.filter((it) => canMove || it.id !== "move").map((it) => (
        <MenuItem key={it.id} id={it.id} textValue={it.label} className={`bk-item${it.danger ? " is-danger" : ""}`}>
          {it.label}
        </MenuItem>
      ))}
    </MenuSection>
  ));

/** The decks that `deck` can go into: not itself, not below it, and not where it is now. */
const places = (flat: FlatDeck[], deck: DeckNode) => {
  const below = (d: DeckNode): number[] => [d.id, ...d.children.flatMap(below)];
  const inside = new Set(below(deck));
  return flat.filter((d) => !inside.has(d.id) && d.id !== deck.parentId);
};

/** The ⋯ button of a deck. A popover on wide windows, a sheet from the bottom on phones. */
export function DeckMenu({ deck, onDeleted }: { deck: DeckNode; onDeleted: () => void }) {
  const { change, engine, flat } = useEngine();
  const narrow = useNarrow();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const close = () => setDialog(null);
  const targets = places(flat, deck);
  const atTop = deck.parentId === null;
  const canMove = targets.length > 0 || !atTop;

  // The menu item that opened a dialog is gone by the time it closes, so give focus back to the button.
  const trigger = useRef<HTMLButtonElement>(null);
  const opened = useRef(false);
  useEffect(() => {
    if (dialog) opened.current = true;
    else if (opened.current) {
      opened.current = false;
      const timer = setTimeout(() => trigger.current?.focus(), 50);
      return () => clearTimeout(timer);
    }
  }, [dialog]);

  const pick = (key: Key) => {
    setSheetOpen(false);
    if (key === "export") return void (engine && exportDeck(engine, deck));
    setDialog(key as Dialog);
  };

  // Close when the save works. If it fails the dialog stays open, with what you typed.
  async function save(run: () => Promise<unknown>) {
    try {
      await run();
      close();
    } catch (e) {
      console.error(e);
      toast.error(failedLine(e, "banki couldn't save that."));
    }
  }

  const remove = () =>
    save(async () => {
      await change((e) => e.deleteDeck(deck.id));
      toast(`Deleted ${deck.name}.`, {
        action: {
          label: "Undo",
          onClick: () =>
            change((e) => e.undeleteDeck(deck.id)).catch((e) => {
              console.error(e);
              toast.error(failedLine(e, "banki couldn't bring it back."));
            }),
        },
      });
      onDeleted();
    });

  /** A toast with Undo for a write on the deck tree. */
  const undoToast = (text: string, undo: () => Promise<unknown>, failed: string) =>
    toast(text, {
      action: {
        label: "Undo",
        onClick: () => void undo().catch((e) => {
          console.error(e);
          toast.error(failedLine(e, failed));
        }),
      },
    });

  const move = async (to: FlatDeck | null) => {
    close();
    try {
      const moved = await change((e) => e.moveDeck(deck.id, to?.id ?? null));
      const name = deckLabel(flat, flat.find((d) => d.id === deck.id)!);
      const as = moved.deck.name === deck.name ? "" : ` as ${moved.deck.name}`;
      undoToast(`Moved ${name} to ${to ? deckLabel(flat, to) : "the top"}${as}.`, () => change(() => moved.undo()), "banki couldn't move the deck back.");
    } catch (e) {
      console.error(e);
      toast.error(failedLine(e, "banki couldn't move the deck."));
    }
  };

  const addSubDeck = (name: string) =>
    save(async () => {
      const sub = await change((e) => e.createDeck(name, deck.id));
      go({ name: "deck", id: sub.id });
      undoToast(`Made ${sub.name} in ${deck.name}.`, async () => {
        await change((e) => e.deleteDeck(sub.id));
        go({ name: "deck", id: deck.id });
      }, "banki couldn't undo that.");
    });

  return (
    <>
      {narrow ? (
        <>
          <RACButton ref={trigger} className="bk-icon" aria-label="Deck menu" onPress={() => setSheetOpen(true)}><IconDots /></RACButton>
          <Sheet isOpen={sheetOpen} title={deck.name} onClose={() => setSheetOpen(false)}>
            <Menu className="bk-menu is-sheet" aria-label="Deck menu" autoFocus onAction={pick}>{items(canMove)}</Menu>
          </Sheet>
        </>
      ) : (
        <MenuTrigger>
          <RACButton ref={trigger} className="bk-icon" aria-label="Deck menu"><IconDots /></RACButton>
          <Popover className="bk-pop" placement="bottom end">
            <Menu className="bk-menu" onAction={pick}>{items(canMove)}</Menu>
          </Popover>
        </MenuTrigger>
      )}

      {dialog === "rename" && <RenameDialog deck={deck} onClose={close} onSave={(name) => save(() => change((e) => e.renameDeck(deck.id, name)))} />}
      {dialog === "cover" && <CoverDialog deck={deck} onClose={close} onSave={(c) => save(() => change((e) => e.setCover(deck.id, c)))} />}
      {dialog === "perDay" && <PerDayDialog deck={deck} onClose={close} onSave={(n) => save(() => change((e) => e.setNewPerDay(deck.id, n)))} />}
      {dialog === "subDeck" && <NameDialog title="New sub-deck" cta="Create" onClose={close} onSave={(name) => void addSubDeck(name)} />}
      {dialog === "move" && <MoveSheet title={`Move ${deck.name}`} decks={targets} top={!atTop} onClose={close} onPick={(to) => void move(to)} />}
      {dialog === "delete" && <DeleteDialog deck={deck} onClose={close} onConfirm={remove} />}
    </>
  );
}
