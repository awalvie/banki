import type { ReactNode } from "react";
import { Button as RACButton } from "react-aria-components";
import { BackupDialog } from "./backup";
import { useBackupState } from "./backup-state";
import { useEngine } from "./engine-context";
import { AboutDialog } from "./dialogs";
import { IconBackup, IconDecks, IconImport, IconKeys, IconMoon, IconSun, IconSystem } from "./icons";
import { href, type Route } from "./route";
import type { Theme, ThemePref } from "./theme";

export type NavDialog = "backup" | "shortcuts" | "about" | null;

const THEME: Record<ThemePref, { label: string; icon: ReactNode }> = {
  system: { label: "System theme", icon: <IconSystem /> },
  light: { label: "Light theme", icon: <IconSun /> },
  dark: { label: "Dark theme", icon: <IconMoon /> },
};

function Mark() {
  return (
    <span className="bk-mark">
      <svg viewBox="0 0 40 40" width="34" height="34" aria-hidden="true" filter="url(#hand)">
        <circle cx="20" cy="18" r="9" style={{ fill: "var(--progress)" }} />
        <path d="M2 32c6-6 12-6 18-2s12 4 18-2v10H2z" style={{ fill: "var(--side-muted)" }} opacity=".7" />
      </svg>
      <span className="bk-mark-text">banki</span>
    </span>
  );
}

/** Left sidebar on wide windows, top bar and bottom tabs on phones. Same items in both. */
export function Nav({ route, theme, dialog, onDialog }: { route: Route; theme: Theme; dialog: NavDialog; onDialog: (d: NavDialog) => void }) {
  const { decks } = useEngine();
  // A hint, not an alarm: only when there is something to lose, and no backup holds it.
  const backup = useBackupState();
  const unsaved = decks.length > 0 && backup !== "saved";
  const here = route.name === "import" ? "import" : "decks";
  const close = () => onDialog(null);

  const link = (id: "decks" | "import", label: string, icon: ReactNode) => (
    <a className="bk-nav-item" href={href({ name: id })} aria-current={here === id ? "page" : undefined} aria-label={label}>
      {icon}<span className="bk-nav-label">{label}</span>
    </a>
  );
  const action = (label: string, icon: ReactNode, onPress: () => void, className = "", hint = false) => (
    <RACButton className={`bk-nav-item ${className}`} aria-label={hint ? `${label}, not saved yet` : label} onPress={onPress}>
      {icon}<span className="bk-nav-label">{label}</span>
      {hint && <span className="bk-nav-dot" aria-hidden="true" />}
    </RACButton>
  );

  return (
    <>
      <nav className="bk-nav" aria-label="Main">
        <a className="bk-nav-home" href={href({ name: "decks" })} aria-label="banki, all decks"><Mark /></a>
        <div className="bk-nav-main">
          {link("decks", "Decks", <IconDecks />)}
          {link("import", "Import", <IconImport />)}
          {action("Backup", <IconBackup />, () => onDialog("backup"), "", unsaved)}
        </div>
        <div className="bk-nav-foot">
          {action(THEME[theme.pref].label, THEME[theme.pref].icon, theme.step, "bk-nav-theme")}
          {action("Keyboard shortcuts", <IconKeys />, () => onDialog("shortcuts"), "bk-nav-keys")}
        </div>
      </nav>

      <BackupDialog isOpen={dialog === "backup"} onClose={close} onAbout={() => onDialog("about")} />
      {dialog === "about" && <AboutDialog onClose={close} />}
    </>
  );
}
