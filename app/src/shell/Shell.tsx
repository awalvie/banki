import { useEffect, useState } from "react";
import { DrawingDefs } from "../components/Drawings";
import { Decks } from "./decks";
import { EngineProvider } from "./engine-context";
import { Nav } from "./nav";
import { useHash } from "./router";
import "./shell.css";

/** Screens that come in later tickets. */
function Soon({ title }: { title: string }) {
  return (
    <main className="bk-page bk-wide">
      <section className="bk-empty">
        <h1 className="bk-h2">{title}</h1>
        <p className="bk-sub">Not built yet.</p>
        <p><a className="bk-textlink" href="#/decks">Back to decks</a></p>
      </section>
    </main>
  );
}

export function Shell() {
  const hash = useHash();
  const [route, id] = hash.split("/").filter(Boolean);
  const [keys, setKeys] = useState(0);

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === "?" && !t.closest("input, textarea")) setKeys((k) => k + 1);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  let screen;
  switch (route) {
    case "import": screen = <Soon title="Import" />; break;
    case "deck": screen = <Soon title={`Deck ${id ?? ""}`.trim()} />; break;
    case "review": screen = <Soon title="Review" />; break;
    case "done": screen = <Soon title="Done for today" />; break;
    default: screen = <Decks />;
  }
  // Review and Done hide the nav, as in the design.
  const focused = route === "review" || route === "done";

  return (
    <EngineProvider>
      <div className="bk-root">
        <DrawingDefs />
        {focused ? screen : (
          <div className="bk-app">
            <Nav route={route ?? "decks"} keys={keys} />
            <div className="bk-content">{screen}</div>
          </div>
        )}
      </div>
    </EngineProvider>
  );
}
