import { useState } from "react";
import { Toaster } from "sonner";
import { DrawingDefs } from "../components/Drawings";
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
import { EVERYWHERE_KEYS, SHORTCUTS } from "./shortcuts";
import { useNarrow } from "./media";
import { PrintScreen } from "./print";
import { usePwa, useUpdateToast } from "./pwa";
import { Nav, type NavDialog } from "./nav";
import { Review } from "./review";
import { go, hidesNav, useRoute, type Route } from "./route";
import { useTheme, type Theme } from "./theme";
import "./shell.css";

function Screen({ route, theme, onDialog }: { route: Route; theme: Theme; onDialog: (d: NavDialog) => void }) {
  switch (route.name) {
    case "settings": return <SettingsScreen theme={theme} onDialog={onDialog} />;
    case "import": return <ImportScreen />;
    case "imported": return <ImportedScreen />;
    case "list": return <ListScreen />;
    case "progress": return <ProgressScreen id={route.id} />;
    case "deck": return <DeckScreen id={route.id} editing={route.card} />;
    case "review": return <Review id={route.id} />;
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
  // Never over a review, and not over the card editor: a reload would lose what is typed there.
  useUpdateToast(route.name === "review" || (route.name === "deck" && route.card !== undefined));
  const openMenu = () => {
    setCommands(buildCommands({ decks: flat, targetId: currentDeckId(route, focusedDeckId(focused)), theme: theme.pref, canInstall: !!install }));
    setMenuOpen(true);
  };
  useKeys(EVERYWHERE_KEYS, {
    "?": () => setNavDialog("shortcuts"),
    "Ctrl+k": (e) => {
      e.preventDefault();
      openMenu();
    },
  });
  // On a phone the bottom holds the tab bar, the rate buttons and sheet buttons. Under Review and Done it is dark water,
  // where a dark toast does not show. So toasts go to the top there.
  const narrow = useNarrow();
  const toastsOnTop = narrow || hidesNav(route);

  // A new screen when the decks are taken away, so no dialog of the old one stays open.
  const screen = <Screen key={status === "locked" ? "locked" : "open"} route={route} theme={theme} onDialog={setNavDialog} />;

  const run = ({ action }: MenuCommand) => {
    setMenuOpen(false);
    if (action?.kind === "go") go(action.route);
    else if (action?.kind === "theme") theme.step();
    else if (action?.kind === "shortcuts") setNavDialog("shortcuts");
    else if (action?.kind === "backup") setNavDialog("backup");
    else if (action?.kind === "install") install?.();
    else if (action?.kind === "export" && engine) void exportDeck(engine, action.deck);
  };

  return (
    <div className="bk-root">
      <DrawingDefs />
      <Toaster position={toastsOnTop ? "top-center" : "bottom-center"} offset={{ top: "var(--space-4)", bottom: "calc(var(--tabbar-h) + var(--space-4))" }} mobileOffset={toastsOnTop ? { top: hidesNav(route) ? "var(--space-4)" : "calc(56px + var(--space-2))", bottom: "calc(var(--tabbar-h) + var(--space-4))" } : { bottom: "calc(var(--tabbar-h) + var(--space-4))" }} />
      {hidesNav(route) ? screen : (
        <div className="bk-app">
          <Nav route={route} onDialog={setNavDialog} onSearch={openMenu} />
          <div className="bk-content">{screen}</div>
        </div>
      )}
      <BackupDialog isOpen={navDialog === "backup"} onClose={() => setNavDialog(null)} />
      {navDialog === "about" && <AboutDialog onClose={() => setNavDialog(null)} />}
      <ShortcutsDialog groups={SHORTCUTS} isOpen={navDialog === "shortcuts"} onClose={() => setNavDialog(null)} />
      <CommandMenu isOpen={menuOpen} commands={commands} onRun={run} onClose={() => setMenuOpen(false)} />
    </div>
  );
}

export function Shell() {
  return (
    <EngineProvider>
      <ImportProvider>
        <FocusedDeckProvider>
          <Frame />
        </FocusedDeckProvider>
      </ImportProvider>
    </EngineProvider>
  );
}
