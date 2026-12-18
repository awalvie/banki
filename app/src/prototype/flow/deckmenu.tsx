import { useState, type ReactNode } from "react";
import { Confirm, type MenuItemDef } from "./ui";
import { CoverDialog, NameDialog, PerDayDialog } from "./dialogs";
import { fmt, useStore, type Deck } from "./store";

type Dlg = { k: "rename" | "cover" | "perday" | "delete"; id: string } | null;

/** The deck ⋯ menu items and the dialogs they open. Used on Decks (row) and Deck. */
export function useDeckMenu(opts: { initial?: Dlg; onDeleted?: () => void } = {}) {
  const st = useStore();
  const [dlg, setDlg] = useState<Dlg>(opts.initial ?? null);
  const d = dlg ? st.deck(dlg.id) : undefined;

  const items = (deck: Deck, extra: MenuItemDef[] = []): MenuItemDef[][] => [
    [
      ...extra,
      { id: "rename", label: "Rename", onAction: () => setDlg({ k: "rename", id: deck.id }) },
      { id: "cover", label: "Change cover", onAction: () => setDlg({ k: "cover", id: deck.id }) },
      { id: "perday", label: "New cards a day", onAction: () => setDlg({ k: "perday", id: deck.id }) },
    ],
    [{ id: "delete", label: "Delete deck", danger: true, onAction: () => setDlg({ k: "delete", id: deck.id }) }],
  ];

  const close = () => setDlg(null);
  const dialogs: ReactNode = d && dlg && (
    <>
      {dlg.k === "rename" && <NameDialog title="Rename deck" initial={d.name} cta="Save" onClose={close} onSave={(name) => { st.patch(d.id, (x) => ({ ...x, name })); close(); }} />}
      {dlg.k === "cover" && <CoverDialog deck={d} onClose={close} onSave={(c) => { st.patch(d.id, (x) => ({ ...x, ...c })); close(); }} />}
      {dlg.k === "perday" && <PerDayDialog deck={d} onClose={close} onSave={(perDay) => { st.patch(d.id, (x) => ({ ...x, perDay })); close(); }} />}
      <Confirm
        isOpen={dlg.k === "delete"}
        title={`Delete ${d.name}?`}
        body={`Its ${fmt(d.total)} cards go too.`}
        confirm="Delete"
        danger
        onCancel={close}
        onConfirm={() => { close(); st.deleteDeck(d.id); opts.onDeleted?.(); }}
      />
    </>
  );
  return { items, dialogs };
}
