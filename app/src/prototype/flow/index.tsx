import { useEffect, useState } from "react";
import { Toaster } from "sonner";
import { Command } from "cmdk";
import { DrawingDefs } from "../../components/Drawings";
import { DeckScreen } from "./deck";
import { Decks } from "./decks";
import { Done } from "./done";
import { Import } from "./importer";
import { Nav } from "./nav";
import { Review } from "./review";
import { go, useHash } from "./router";
import { StoreProvider, useStore, type Mode } from "./store";
import { Switcher } from "./switcher";
import "@fontsource/gabarito/700.css";
import "../../components/RateButtons.css";
import "./flow.css";

export function isFlowPrototype() {
  return new URLSearchParams(location.search).has("flow");
}

export function FlowPrototype() {
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  );
}

function Shell() {
  const st = useStore();
  const hash = useHash();
  const [seg0, a, b, c] = hash.split("/").filter(Boolean);
  const [cmd, setCmd] = useState(false);
  const [keys, setKeys] = useState(0);
  const showBar = !new URLSearchParams(location.search).has("nobar");

  useEffect(() => {
    if (hash === "/decks/empty") st.reset("empty");
    if (hash === "/decks/idle") st.reset("idle");
  }, [hash]);

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmd((o) => !o);
      }
      const t = e.target as HTMLElement;
      if (e.key === "?" && !t.closest("input, textarea")) setKeys((k) => k + 1);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  const jump = (path: string, mode: Mode = "seed") => {
    st.reset(mode);
    go(path);
  };

  const focused = seg0 === "review" || seg0 === "done" || (seg0 === "import" && !!a?.startsWith("result"));
  let screen;
  switch (seg0) {
    case "import": screen = <Import key="import" sub={a} />; break;
    case "review": screen = <Review key={`review-${a}`} id={a ?? "norsk"} sub={b} />; break;
    case "done": screen = <Done key="done" variant={a} />; break;
    case "deck": screen = <DeckScreen key={`deck-${a}`} id={a ?? "norsk"} sub={b} arg={c} />; break;
    default: screen = <Decks key="decks" sub={a} />;
  }

  return (
    <div className="fl-root">
      <DrawingDefs />
      {focused ? screen : (
        <div className="fl-app">
          <Nav route={seg0 ?? "decks"} sub={seg0 === "decks" || !seg0 ? a : undefined} keys={keys} />
          <div className="fl-content">{screen}</div>
        </div>
      )}
      <Toaster position="bottom-center" theme={document.documentElement.dataset.theme === "dark" ? "dark" : "light"} />
      <Command.Dialog open={cmd} onOpenChange={setCmd} label="Command menu" className="fl-cmd" contentClassName="fl-cmd-wrap" overlayClassName="fl-overlay">
        <Command.Input placeholder="Go to a deck, import, add card" />
        <Command.List>
          <Command.Empty>Nothing found.</Command.Empty>
          {st.decks.map((d) => (
            <Command.Item key={d.id} value={d.name} onSelect={() => { setCmd(false); go(`/deck/${d.id}`); }}>{d.emoji} {d.name}</Command.Item>
          ))}
          <Command.Item onSelect={() => { setCmd(false); go("/import"); }}>Import deck</Command.Item>
          {st.decks[0] && <Command.Item onSelect={() => { setCmd(false); go(`/deck/${st.decks[0].id}/add`); }}>Add card</Command.Item>}
          <Command.Item onSelect={() => { setCmd(false); go("/decks"); }}>Decks</Command.Item>
        </Command.List>
      </Command.Dialog>
      {showBar && <Switcher jump={jump} />}
    </div>
  );
}
