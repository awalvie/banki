import { useEffect, useState } from "react";
import { Toaster } from "sonner";
import { DrawingDefs } from "../components/Drawings";
import { AccountSheet } from "./account";
import { BackupDialog } from "./backup";
import { CommandMenu } from "./command-menu";
import { buildCommands, currentDeckId, type MenuCommand } from "./commands";
import { DeckScreen } from "./deck";
import { Done } from "./done";
import { Decks } from "./decks";
import { AboutDialog, ShortcutsDialog } from "./dialogs";
import { EngineProvider, useEngine } from "./engine-context";
import { exportDeck } from "./export";
import { FocusedDeckProvider, focusedDeckId, useFocusedDeck } from "./focused-deck";
import { ImportedScreen, ImportScreen } from "./import";
import { ImportProvider } from "./import-context";
import { useKeys } from "./keys";
import { ListScreen } from "./list";
import { ProgressScreen } from "./progress";
import { SettingsScreen } from "./settings";
import { SyncProvider, useSync } from "./sync-context";
import { EVERYWHERE_KEYS, SHORTCUTS, shortcutsHere } from "./shortcuts";
import { PrintScreen } from "./print";
import { usePwa, useUpdateToast } from "./pwa";
import { Nav, type NavDialog } from "./nav";
import { Review } from "./review";
import { go, hidesNav, useRoute, type Route } from "./route";
import { useTheme, type Theme } from "./theme";
import "./shell.css";

/** The update toast is the one at the bottom (`pwa.ts`). */
const TOAST_BOTTOM = "calc(var(--tabbar-h) + var(--space-4))";

function Screen({ route, theme, onDialog }: { route: Route; theme: Theme; onDialog: (d: NavDialog) => void }) {
  switch (route.name) {
    case "settings": return <SettingsScreen theme={theme} onDialog={onDialog} />;
    case "import": return <ImportScreen />;
    case "imported": return <ImportedScreen />;
    case "list": return <ListScreen key={route.deck} into={route.deck} />;
    case "progress": return <ProgressScreen id={route.id} />;
    case "deck": return <DeckScreen id={route.id} editing={route.card} />;
    case "review": return <Review id={route.id} onShortcuts={() => onDialog("shortcuts")} />;
    case "print": return <PrintScreen key={route.id} id={route.id} />;
    case "done": return <Done />;
    case "decks": return <Decks />;
  }
}

function Frame() {
  const wanted = useRoute();
  const { flat, engine, status } = useEngine();
  // Another tab has the decks: there is one screen to see, whatever the address says. Settings too, for theme and About.
  const route: Route = status === "locked" && wanted.name !== "settings" ? { name: "decks" } : wanted;
  const focused = useFocusedDeck();
  const theme = useTheme();
  const [navDialog, setNavDialog] = useState<NavDialog>(null);
  // Built when the menu opens, because focus leaves the deck row then. Kept while the menu closes, so the sheet can slide away.
  const [commands, setCommands] = useState<MenuCommand[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const { install } = usePwa();
  const { available, login, timer, open: openAccount, hold } = useSync();
  // A card does not change under your hand: in a review and in a card editor, banki only sends.
  const holds = route.name === "review" || (route.name === "deck" && route.card !== undefined);
  useEffect(() => hold(holds), [hold, holds]);
  // Never over a review, and not over the card editor: a reload would lose what is typed there.
  useUpdateToast(route.name === "review" || (route.name === "deck" && route.card !== undefined));
  const openMenu = () => {
    setCommands(buildCommands({ decks: flat, targetId: currentDeckId(route, focusedDeckId(focused)), theme: theme.pref, canInstall: !!install, account: !available ? undefined : !login ? "Sign in" : timer.problem === "signed-out" ? "Sign in again" : "Sync" }));
    setMenuOpen(true);
  };
  useKeys(EVERYWHERE_KEYS, {
    "?": () => setNavDialog("shortcuts"),
    "Ctrl+k": (e) => {
      e.preventDefault();
      openMenu();
    },
  });
  const toastTop = hidesNav(route) ? "var(--space-4)" : "var(--toast-top)";

  // A new screen when the decks are taken away, so no dialog of the old one stays open.
  const screen = <Screen key={status === "locked" ? "locked" : "open"} route={route} theme={theme} onDialog={setNavDialog} />;

  const run = ({ action }: MenuCommand) => {
    setMenuOpen(false);
    if (action?.kind === "go") go(action.route);
    else if (action?.kind === "theme") theme.step();
    else if (action?.kind === "shortcuts") setNavDialog("shortcuts");
    else if (action?.kind === "backup") setNavDialog("backup");
    else if (action?.kind === "install") install?.();
    else if (action?.kind === "account") openAccount();
    else if (action?.kind === "export" && engine) void exportDeck(engine, action.deck);
  };

  return (
    <div className="bk-root">
      <DrawingDefs />
      {/* Toasts are at the top on every width, so they cover no button of a dialog. Under Review and Done there is no top bar. */}
      <Toaster position="top-center" offset={{ top: toastTop, bottom: TOAST_BOTTOM }} mobileOffset={{ top: toastTop, bottom: TOAST_BOTTOM }} />
      {hidesNav(route) ? screen : (
        <div className="bk-app">
          <Nav route={route} onDialog={setNavDialog} onSearch={openMenu} />
          <div className="bk-content">{screen}</div>
        </div>
      )}
      <AccountSheet />
      <BackupDialog isOpen={navDialog === "backup"} onClose={() => setNavDialog(null)} />
      {navDialog === "about" && <AboutDialog onClose={() => setNavDialog(null)} />}
      <ShortcutsDialog groups={SHORTCUTS} here={shortcutsHere(route)} isOpen={navDialog === "shortcuts"} onClose={() => setNavDialog(null)} />
      <CommandMenu isOpen={menuOpen} commands={commands} onRun={run} onClose={() => setMenuOpen(false)} />
    </div>
  );
}

/** The screens. They start anew after a sign out. */
function Screens() {
  const { epoch } = useSync();
  return (
    <ImportProvider key={epoch}>
      <FocusedDeckProvider>
        <Frame />
      </FocusedDeckProvider>
    </ImportProvider>
  );
}

export function Shell() {
  return (
    <EngineProvider>
      <SyncProvider>
        <Screens />
      </SyncProvider>
    </EngineProvider>
  );
}
