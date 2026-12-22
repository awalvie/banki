import type { ReactNode } from "react";
import { Button as RACButton } from "react-aria-components";
import { useBackupHint } from "./backup";
import { IconBackup, IconDecks, IconImport, IconInfo, IconKeys, IconMoon, IconProgress, IconSearch, IconSun, IconSystem } from "./icons";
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
      <img className="bk-mark-icon" src="favicon.svg" width="32" height="32" alt="" />
      <span className="bk-mark-text">banki</span>
    </span>
  );
}

/** Left sidebar on wide windows, top bar and bottom tabs on phones. Same items in both. */
export function Nav({ route, theme, onDialog, onSearch }: { route: Route; theme: Theme; onDialog: (d: NavDialog) => void; onSearch: () => void }) {
  const { dot } = useBackupHint();
  const here = route.name === "import" || route.name === "imported" || route.name === "list" ? "import" : route.name === "progress" ? "progress" : "decks";

  const link = (id: "decks" | "progress" | "import", label: string, icon: ReactNode) => (
    <a className="bk-nav-item" href={href({ name: id })} aria-current={here === id ? "page" : undefined} aria-label={label}>
      {icon}<span className="bk-nav-label">{label}</span>
    </a>
  );
  const action = (label: string, icon: ReactNode, onPress: () => void, className = "", hint = false) => (
    <RACButton className={`bk-nav-item ${className}`} aria-label={hint ? `${label}, not saved yet` : label} onPress={onPress}>
      <span className="bk-nav-icon">{icon}{hint && <span className="bk-nav-dot" role="img" aria-label="Changes not backed up" title="Changes not backed up" />}</span>
      <span className="bk-nav-label">{label}</span>
    </RACButton>
  );

  return (
    <>
      <nav className="bk-nav" aria-label="Main">
        <a className="bk-nav-home" href={href({ name: "decks" })} aria-label="banki, all decks"><Mark /></a>
        {/* The command menu, for those with no Ctrl+K. */}
        {action("Search", <IconSearch />, onSearch, "bk-nav-search")}
        <div className="bk-nav-main">
          {link("decks", "Decks", <IconDecks />)}
          {link("progress", "Progress", <IconProgress />)}
          {link("import", "Import", <IconImport />)}
          {action("Backup", <IconBackup />, () => onDialog("backup"), "", dot)}
        </div>
        <div className="bk-nav-foot">
          {action(THEME[theme.pref].label, THEME[theme.pref].icon, theme.step, "bk-nav-theme")}
          {action("About banki", <IconInfo />, () => onDialog("about"), "bk-nav-about")}
          {action("Keyboard shortcuts", <IconKeys />, () => onDialog("shortcuts"), "bk-nav-keys")}
        </div>
      </nav>
    </>
  );
}
