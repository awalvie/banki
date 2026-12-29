import { useEffect, useRef, useState, type Key, type ReactNode } from "react";
import { Button as RACButton, Menu, MenuItem, MenuSection, MenuTrigger, Popover, Separator } from "react-aria-components";
import { toast } from "sonner";
import { relatives, type DeckNode, type FlatDeck } from "../engine";
import { deckPlaces, madeSubDeckText, movedDeckText } from "./card-actions";
import { CoverDialog, DeleteDialog, PerDayDialog, RenameDialog } from "./deck-dialogs";
import { MoveSheet } from "./deck-picker";
import { DECK_MENU, type DeckDialog, type DeckMenuItem } from "./deck-words";
import { NameDialog } from "./dialogs";
import { StudyDialog } from "./study-dialog";
import { ExportSheet } from "./export-menu";
import { failedLine } from "./failed";
import { useEngine } from "./engine-context";
import { IconDecks, IconDots, IconExport, IconMove, IconPencil, IconPicture, IconPlus, IconProgress, IconSpeak, IconTrash } from "./icons";
import { useNarrow } from "./media";
import { go } from "./route";
import { Sheet } from "./Sheet";

/** The web has more kinds of export than the phone, so its row says only "Export". */
const labelOf = (it: DeckMenuItem) => (it.id === "export" ? "Export" : it.label);

const ICONS: Record<DeckMenuItem["id"], ReactNode> = {
  subDeck: <IconPlus />, move: <IconMove />, rename: <IconPencil />, cover: <IconPicture />, perDay: <IconDecks />, study: <IconSpeak />, export: <IconExport />, delete: <IconTrash />,
};

/** The rows of the menu. `canMove`: there is a place to move the deck to. */
const items = (canMove: boolean) =>
  DECK_MENU.map((group, i) => (
    <MenuSection key={i} className="bk-menu-group">
      {i > 0 && <Separator className="bk-sep" />}
      {/* Only the web has Progress, so it is not in the menu that the phone app shares. */}
      {group.some((it) => it.id === "export") && <MenuItem id="progress" textValue="Progress" className="bk-item"><span className="bk-lead" aria-hidden="true"><IconProgress /></span>Progress</MenuItem>}
      {group.filter((it) => canMove || it.id !== "move").map((it) => (
        <MenuItem key={it.id} id={it.id} textValue={labelOf(it)} className={`bk-item${it.danger ? " is-danger" : ""}`}>
          <span className="bk-lead" aria-hidden="true">{ICONS[it.id]}</span>{labelOf(it)}
        </MenuItem>
      ))}
    </MenuSection>
  ));

/** The ⋯ button of a deck. A popover on wide windows, a sheet from the bottom on phones. */
export function DeckMenu({ deck, onDeleted }: { deck: DeckNode; onDeleted: () => void }) {
  const { change, flat } = useEngine();
  const narrow = useNarrow();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [dialog, setDialog] = useState<DeckDialog | "export" | null>(null);
  const close = () => setDialog(null);
  const targets = deckPlaces(flat, deck);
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
    if (key === "progress") return go({ name: "progress", id: deck.id });
    setDialog(key as DeckDialog | "export");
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
      undoToast(movedDeckText(flat, deck, to, moved.deck.name), () => change(() => moved.undo()), "banki couldn't move the deck back.");
    } catch (e) {
      console.error(e);
      toast.error(failedLine(e, "banki couldn't move the deck."));
    }
  };

  const addSubDeck = (name: string) =>
    save(async () => {
      const sub = await change((e) => e.createDeck(name, deck.id));
      go({ name: "deck", id: sub.id });
      undoToast(madeSubDeckText(sub.name, deck.name), async () => {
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
      {dialog === "perDay" && <PerDayDialog deck={deck} onClose={close} onSave={(n, order) => save(() => change(async (e) => {
        await e.setNewPerDay(deck.id, n);
        await e.setNewOrder(deck.id, order);
      }))} />}
      {dialog === "study" && <StudyDialog deck={deck} onClose={close} onSave={(o) => save(() => change((e) => e.setStudyOptions(deck.id, o)))} />}
      {dialog === "subDeck" && <NameDialog title="New sub-deck" cta="Create" onClose={close} onSave={(name) => void addSubDeck(name)} />}
      {dialog === "move" && <MoveSheet title={`Move ${deck.name}`} decks={targets} top={atTop ? undefined : "Top level"} onClose={close} onPick={(to) => void move(to)} />}
      {dialog === "export" && <ExportSheet deck={deck} onClose={close} />}
      {dialog === "delete" && <DeleteDialog deck={deck} onClose={close} onConfirm={remove} />}
    </>
  );
}
