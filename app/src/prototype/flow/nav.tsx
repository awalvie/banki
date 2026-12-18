import { useEffect, useState, type ReactNode } from "react";
import { Button as RACButton } from "react-aria-components";
import { toast } from "sonner";
import { Button } from "../../components/Button";
import { AboutDialog, ShortcutsDialog } from "./dialogs";
import { useStore } from "./store";
import { Confirm, Sheet } from "./ui";

const I = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);
const IconDecks = () => <I><rect x="4" y="7" width="16" height="12" rx="3" /><path d="M7 4h10" /></I>;
const IconImport = () => <I><path d="M12 4v10M8 10l4 4 4-4M5 19h14" /></I>;
const IconBackup = () => <I><path d="M7 18a4 4 0 0 1-.5-7.97A5.5 5.5 0 0 1 17 8.5a4.75 4.75 0 0 1 0 9.5z" /></I>;
const IconSun = () => <I><circle cx="12" cy="12" r="4" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4" /></I>;
const IconMoon = () => <I><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" /></I>;
const IconKeys = () => <I><rect x="3" y="6" width="18" height="12" rx="3" /><path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10" /></I>;
export const IconUndo = () => <I><path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></I>;
export const IconPencil = () => <I><path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19z" /><path d="M14.5 6.5l3 3" /></I>;

function Mark() {
  return (
    <span className="fl-mark">
      <svg viewBox="0 0 40 40" width="34" height="34" aria-hidden="true" filter="url(#hand)">
        <circle cx="20" cy="18" r="9" style={{ fill: "var(--progress)" }} />
        <path d="M2 32c6-6 12-6 18-2s12 4 18-2v10H2z" style={{ fill: "var(--side-muted)" }} opacity=".7" />
      </svg>
      <span className="fl-mark-text">banki</span>
    </span>
  );
}

let backedUp = false; // prototype: the sidebar dot hints until a backup is made

type Dlg = "backup" | "restore" | "shortcuts" | "about" | null;

/** Left sidebar on wide windows, top bar on narrow. Same items in both. */
export function Nav({ route, sub, keys }: { route: string; sub?: string; keys: number }) {
  const st = useStore();
  const [dlg, setDlg] = useState<Dlg>(sub === "backup" ? "backup" : null);
  useEffect(() => { if (keys) setDlg("shortcuts"); }, [keys]);
  useEffect(() => { if (sub === "backup") setDlg("backup"); }, [sub]);

  const [, bump] = useState(0);
  const dark = st.theme === "dark" || document.documentElement.dataset.theme === "dark";
  const flip = () => st.setTheme(dark ? "light" : "dark");
  const here = route === "import" ? "import" : "decks";

  const link = (id: "decks" | "import", label: string, icon: ReactNode, path: string) => (
    <a className="fl-nav-item" href={`#${path}`} aria-current={here === id ? "page" : undefined} aria-label={label}>
      {icon}<span className="fl-nav-label">{label}</span>
    </a>
  );
  const btn = (label: string, icon: ReactNode, onPress: () => void, hint = false, cls = "") => (
    <RACButton className={`fl-nav-item ${cls}`} aria-label={hint ? `${label}, no backup yet` : label} onPress={onPress}>
      {icon}<span className="fl-nav-label">{label}</span>
      {hint && <span className="fl-nav-dot" aria-hidden="true" />}
    </RACButton>
  );

  return (
    <>
      <nav className="fl-nav" aria-label="Main">
        <a className="fl-nav-home" href="#/decks" aria-label="banki, all decks"><Mark /></a>
        <div className="fl-nav-main">
          {link("decks", "Decks", <IconDecks />, "/decks")}
          {link("import", "Import", <IconImport />, "/import")}
          {btn("Backup", <IconBackup />, () => setDlg("backup"), !backedUp)}
        </div>
        <div className="fl-nav-foot">
          {btn(dark ? "Light theme" : "Dark theme", dark ? <IconSun /> : <IconMoon />, flip, false, "fl-nav-theme")}
          {btn("Keyboard shortcuts", <IconKeys />, () => setDlg("shortcuts"), false, "fl-nav-keys")}
        </div>
      </nav>

      <Sheet isOpen={dlg === "backup"} onClose={() => setDlg(null)} title="Backup">
        <div className="fl-form">
          <p className="fl-dialog-body">Your decks live in this browser. Keep a backup.</p>
          <div className="fl-dialog-actions is-stack">
            <Button onPress={() => { backedUp = true; bump((k) => k + 1); setDlg(null); toast("Backup saved."); }}>Back up everything</Button>
            <Button variant="secondary" onPress={() => setDlg("restore")}>Restore from backup</Button>
          </div>
          <p className="fl-about-line">
            <RACButton className="fl-textlink" onPress={() => setDlg("about")}>About banki</RACButton>
          </p>
        </div>
      </Sheet>
      {dlg === "shortcuts" && <ShortcutsDialog onClose={() => setDlg(null)} />}
      {dlg === "about" && <AboutDialog onClose={() => setDlg(null)} />}
      <Confirm isOpen={dlg === "restore"} title="Restore from backup?" body="This replaces what is here now." confirm="Restore"
        onCancel={() => setDlg(null)} onConfirm={() => { setDlg(null); toast("Backup restored."); }} />
    </>
  );
}
