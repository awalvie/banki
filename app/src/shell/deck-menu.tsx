import { useEffect, useRef, useState, type Key } from "react";
import { Button as RACButton, Menu, MenuItem, MenuSection, MenuTrigger, Popover, Separator } from "react-aria-components";
import { toast } from "sonner";
import type { DeckNode } from "../engine";
import { CoverDialog, DeleteDialog, PerDayDialog, RenameDialog } from "./deck-dialogs";
import { exportDeck } from "./export";
import { failedLine } from "./failed";
import { useEngine } from "./engine-context";
import { IconDots } from "./icons";
import { useNarrow } from "./media";
import { Sheet } from "./Sheet";

type Dialog = "rename" | "cover" | "perDay" | "delete";
type Item = Dialog | "export";

const ITEMS: { id: Item; label: string; danger?: boolean }[][] = [
  [
    { id: "rename", label: "Rename" },
    { id: "cover", label: "Change cover" },
    { id: "perDay", label: "New cards a day" },
    { id: "export", label: "Export to Anki" },
  ],
  [{ id: "delete", label: "Delete deck", danger: true }],
];

const items = () =>
  ITEMS.map((group, i) => (
    <MenuSection key={i}>
      {i > 0 && <Separator className="bk-sep" />}
      {group.map((it) => (
        <MenuItem key={it.id} id={it.id} textValue={it.label} className={`bk-item${it.danger ? " is-danger" : ""}`}>
          {it.label}
        </MenuItem>
      ))}
    </MenuSection>
  ));

/** The ⋯ button of a deck. A popover on wide windows, a sheet from the bottom on phones. */
export function DeckMenu({ deck, onDeleted }: { deck: DeckNode; onDeleted: () => void }) {
  const { change, engine } = useEngine();
  const narrow = useNarrow();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const close = () => setDialog(null);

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

  return (
    <>
      {narrow ? (
        <>
          <RACButton ref={trigger} className="bk-icon" aria-label="Deck menu" onPress={() => setSheetOpen(true)}><IconDots /></RACButton>
          <Sheet isOpen={sheetOpen} title="Deck menu" hideTitle onClose={() => setSheetOpen(false)}>
            <Menu className="bk-menu is-sheet" aria-label="Deck menu" autoFocus="first" onAction={pick}>{items()}</Menu>
          </Sheet>
        </>
      ) : (
        <MenuTrigger>
          <RACButton ref={trigger} className="bk-icon" aria-label="Deck menu"><IconDots /></RACButton>
          <Popover className="bk-pop" placement="bottom end">
            <Menu className="bk-menu" onAction={pick}>{items()}</Menu>
          </Popover>
        </MenuTrigger>
      )}

      {dialog === "rename" && <RenameDialog deck={deck} onClose={close} onSave={(name) => save(() => change((e) => e.renameDeck(deck.id, name)))} />}
      {dialog === "cover" && <CoverDialog deck={deck} onClose={close} onSave={(c) => save(() => change((e) => e.setCover(deck.id, c)))} />}
      {dialog === "perDay" && <PerDayDialog deck={deck} onClose={close} onSave={(n) => save(() => change((e) => e.setNewPerDay(deck.id, n)))} />}
      {dialog === "delete" && <DeleteDialog deck={deck} onClose={close} onConfirm={remove} />}
    </>
  );
}
