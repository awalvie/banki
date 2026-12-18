import { useState } from "react";
import { Toaster } from "sonner";
import { DrawingDefs } from "../components/Drawings";
import { DeckScreen } from "./deck";
import { Done } from "./done";
import { Decks } from "./decks";
import { EngineProvider } from "./engine-context";
import { useKeys } from "./keys";
import { useNarrow } from "./media";
import { Nav, type NavDialog } from "./nav";
import { Review } from "./review";
import { hidesNav, href, useRoute, type Route } from "./route";
import "./shell.css";

/** Screens that come in later tickets. */
function Soon({ title }: { title: string }) {
  return (
    <main className="bk-page">
      <section className="bk-empty">
        <h1 className="bk-h2">{title}</h1>
        <p className="bk-sub">Not built yet.</p>
        <p><a className="bk-textlink" href={href({ name: "decks" })}>Back to decks</a></p>
      </section>
    </main>
  );
}

function Screen({ route }: { route: Route }) {
  switch (route.name) {
    case "import": return <Soon title="Import" />;
    case "deck": return <DeckScreen id={route.id} editing={route.card} />;
    case "review": return <Review id={route.id} />;
    case "done": return <Done />;
    case "decks": return <Decks />;
  }
}

export function Shell() {
  const route = useRoute();
  const [navDialog, setNavDialog] = useState<NavDialog>(null);
  useKeys({ "?": () => setNavDialog("shortcuts") });
  // On a phone Review keeps its rate buttons at the bottom, so its toasts go to the top.
  const toastsOnTop = useNarrow() && route.name === "review";

  return (
    <EngineProvider>
      <div className="bk-root">
        <DrawingDefs />
        <Toaster position={toastsOnTop ? "top-center" : "bottom-center"} offset={{ bottom: "calc(var(--tabbar-h) + var(--space-4))" }} mobileOffset={toastsOnTop ? { top: "var(--space-4)" } : { bottom: "calc(var(--tabbar-h) + var(--space-4))" }} />
        {hidesNav(route) ? <Screen route={route} /> : (
          <div className="bk-app">
            <Nav route={route} dialog={navDialog} onDialog={setNavDialog} />
            <div className="bk-content"><Screen route={route} /></div>
          </div>
        )}
      </div>
    </EngineProvider>
  );
}
