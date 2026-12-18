import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button as RACButton } from "react-aria-components";
import { Button } from "../../components/Button";
import { go } from "./router";
import { Gone } from "./review";
import { useStore } from "./store";
import { Stage, useKeys } from "./ui";

export function Done({ variant }: { variant?: string }) {
  const st = useStore();
  const id = st.session?.deckId ?? "norsk";
  const deck = st.deck(id);
  const last = variant === "last";
  const [set, setSet] = useState(false);
  useEffect(() => { const t = setTimeout(() => setSet(true), 60); return () => clearTimeout(t); }, []);

  const toDecks = () => go("/decks");
  useKeys({
    Escape: toDecks,
    z: () => {
      const u = st.undo();
      if (!u) return;
      go(`/review/${id}/answer`);
      toast(u.rating && u.card ? `Undid ${u.rating} on ${u.card}` : "Undid last rating");
    },
  });

  if (!deck) return <Gone />;
  const total = st.session?.total ?? 47;
  const other = last ? undefined : st.decks.find((d) => d.id !== id && d.due > 0);
  const more = !last;

  return (
    <Stage cover={deck.cover} t={1} set={set} className="fl-done">
      <div className="fl-done-body">
        <h1 className="fl-h1">Done for today.</h1>
        <p className="fl-sub">{total} cards in {Math.max(1, Math.round(total * 0.3))} minutes.</p>
        {other && (
          <RACButton className="fl-nudge" onPress={() => { st.setOrigin("/decks"); st.startSession(other.id); go(`/review/${other.id}`); }}>
            {other.name} has {other.due} due →
          </RACButton>
        )}
      </div>
      <div className="fl-actions is-center">
        <Button onPress={toDecks}>Back to decks</Button>
        {more && <Button variant="secondary" onPress={() => { st.startSession(id, { more: true }); go(`/review/${id}`); }}>Study 10 more</Button>}
      </div>
    </Stage>
  );
}
