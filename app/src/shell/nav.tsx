import type { ReactNode } from "react";
import { Button as RACButton } from "react-aria-components";
import { useBackupHint } from "./backup";
import { KeyHint } from "./card-media";
import { IconBackup, IconDecks, IconImport, IconKeys, IconProgress, IconSearch, IconSettings } from "./icons";
import { href, type Route } from "./route";

export type NavDialog = "backup" | "shortcuts" | "about" | null;

function Mark() {
  return (
    <span className="bk-mark">
      <img className="bk-mark-icon" src="favicon.svg" width="32" height="32" alt="" />
      <span className="bk-mark-text">banki</span>
    </span>
  );
}

/** Left sidebar on wide windows, top bar and bottom tabs on phones. Same items in both. */
export function Nav({ route, onDialog, onSearch }: { route: Route; onDialog: (d: NavDialog) => void; onSearch: () => void }) {
  const { dot } = useBackupHint();
  const here = route.name === "import" || route.name === "imported" || (route.name === "list" && route.deck === undefined) ? "import" : route.name === "progress" || route.name === "settings" ? route.name : "decks";

  const link = (id: "decks" | "progress" | "import" | "settings", label: string, icon: ReactNode, className = "") => (
    <a className={`bk-nav-item ${className}`} href={href({ name: id })} aria-current={here === id ? "page" : undefined} aria-label={label}>
      {icon}<span className="bk-nav-label">{label}</span>
    </a>
  );
  const action = (label: string, icon: ReactNode, onPress: () => void, className = "", hint = false, keys: string[] = [], text = label) => (
    <RACButton className={`bk-nav-item ${className}`} aria-label={hint ? `${label}, not saved yet` : label} onPress={onPress}>
      <span className="bk-nav-icon">{icon}{hint && <span className="bk-nav-dot" role="img" aria-label="Changes not backed up" title="Changes not backed up" />}</span>
      <span className="bk-nav-label">{text}</span>
      {keys.length > 0 && <span className="bk-nav-hint">{keys.map((key) => <KeyHint key={key} name={key} />)}</span>}
    </RACButton>
  );

  return (
    <>
      <nav className="bk-nav" aria-label="Main">
        <a className="bk-nav-home" href={href({ name: "decks" })} aria-label="banki, all decks"><Mark /></a>
        {/* The command menu, for those with no Ctrl+K. */}
        {action("Search", <IconSearch />, onSearch, "bk-nav-search", false, ["Ctrl", "K"])}
        <div className="bk-nav-main">
          {link("decks", "Decks", <IconDecks />)}
          {link("progress", "Progress", <IconProgress />)}
          {link("import", "Import", <IconImport />)}
          {action("Backup", <IconBackup />, () => onDialog("backup"), "", dot)}
        </div>
        <div className="bk-nav-foot">
          {link("settings", "Settings", <IconSettings />, "bk-nav-settings")}
          {action("Keyboard shortcuts", <IconKeys />, () => onDialog("shortcuts"), "bk-nav-keys", false, ["?"], "Shortcuts")}
        </div>
      </nav>
    </>
  );
}
