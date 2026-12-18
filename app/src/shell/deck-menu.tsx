import { useState, type Key } from "react";
import { Button as RACButton, Menu, MenuItem, MenuSection, MenuTrigger, Popover, Separator } from "react-aria-components";
import { toast } from "sonner";
import { Drawer } from "vaul";
import type { Deck } from "../engine";
import { CoverDialog, DeleteDialog, PerDayDialog, RenameDialog } from "./deck-dialogs";
import { useEngine } from "./engine-context";
import { IconDots } from "./icons";
import { useNarrow } from "./media";

type Dialog = "rename" | "cover" | "perDay" | "delete";

const ITEMS: { id: Dialog; label: string; danger?: boolean }[][] = [
  [
    { id: "rename", label: "Rename" },
    { id: "cover", label: "Change cover" },
    { id: "perDay", label: "New cards a day" },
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
export function DeckMenu({ deck, onDeleted }: { deck: Deck; onDeleted: () => void }) {
  const { renameDeck, setCover, setNewPerDay, deleteDeck, undeleteDeck } = useEngine();
  const narrow = useNarrow();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const close = () => setDialog(null);

  const pick = (key: Key) => {
    setSheetOpen(false);
    setDialog(key as Dialog);
  };
  // Save, then close. If the save fails the dialog stays open, with what you typed.
  const save = (run: () => Promise<void>) => async () => {
    try {
      await run();
      close();
    } catch (e) {
      console.error(e);
      toast.error("banki couldn't save that.");
    }
  };

  const remove = save(async () => {
    await deleteDeck(deck.id);
    toast(`Deleted ${deck.name}.`, {
      action: { label: "Undo", onClick: () => undeleteDeck(deck.id).catch(() => toast.error("banki couldn't bring it back.")) },
    });
    onDeleted();
  });

  return (
    <>
      {narrow ? (
        <>
          <RACButton className="bk-icon" aria-label="Deck menu" onPress={() => setSheetOpen(true)}><IconDots /></RACButton>
          <Drawer.Root open={sheetOpen} onOpenChange={setSheetOpen}>
            <Drawer.Portal>
              <Drawer.Overlay className="bk-overlay" />
              <Drawer.Content className="bk-drawer" aria-describedby={undefined}>
                <Drawer.Title className="bk-sr">Deck menu</Drawer.Title>
                <div className="bk-grab" />
                <Menu className="bk-menu is-sheet" aria-label="Deck menu" autoFocus="first" onAction={pick}>{items()}</Menu>
              </Drawer.Content>
            </Drawer.Portal>
          </Drawer.Root>
        </>
      ) : (
        <MenuTrigger>
          <RACButton className="bk-icon" aria-label="Deck menu"><IconDots /></RACButton>
          <Popover className="bk-pop" placement="bottom end">
            <Menu className="bk-menu" onAction={pick}>{items()}</Menu>
          </Popover>
        </MenuTrigger>
      )}

      {dialog === "rename" && <RenameDialog deck={deck} onClose={close} onSave={(name) => save(() => renameDeck(deck.id, name))()} />}
      {dialog === "cover" && <CoverDialog deck={deck} onClose={close} onSave={(c) => save(() => setCover(deck.id, c))()} />}
      {dialog === "perDay" && <PerDayDialog deck={deck} onClose={close} onSave={(n) => save(() => setNewPerDay(deck.id, n))()} />}
      {dialog === "delete" && <DeleteDialog deck={deck} onClose={close} onConfirm={remove} />}
    </>
  );
}
