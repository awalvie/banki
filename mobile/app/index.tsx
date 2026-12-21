import { useCallback, useEffect, useState } from "react";
import { Button, Pressable, ScrollView, Text, View } from "react-native";
import type { Card, DeckNode, Engine, Run } from "../../app/src/engine";
import { sampleDeck, startEngine } from "../src/engine";

// One throwaway screen to prove the engine runs on a phone: import, show a card, rate it, keep it.
const log = (...args: unknown[]) => console.log("BANKI", ...args);

const plain = (html: string) => html.replace(/<[^>]*>/g, " ").trim();

export default function Home() {
  const [engine, setEngine] = useState<Engine | null>(null);
  const [decks, setDecks] = useState<DeckNode[]>([]);
  const [run, setRun] = useState<Run | null>(null);
  const [card, setCard] = useState<Card | null>(null);
  const [flipped, setFlipped] = useState(false);
  const [note, setNote] = useState("starting");

  const refresh = useCallback(async (e: Engine) => {
    const list = await e.listDecks();
    setDecks(list);
    log("decks", JSON.stringify(list.map((d) => ({ name: d.name, cards: d.cards, due: d.due, new: d.new }))));
  }, []);

  useEffect(() => {
    startEngine().then(
      async (e) => {
        setEngine(e);
        await refresh(e);
        setNote("ready");
      },
      (e) => {
        log("start failed", String(e));
        setNote(`start failed: ${e}`);
      },
    );
  }, [refresh]);

  const importSample = async () => {
    if (!engine) return;
    try {
      const bytes = await sampleDeck();
      const t0 = Date.now();
      const result = await engine.importApkg(bytes);
      log("import ms", Date.now() - t0, "cards", result.decks.map((d) => d.cards).join(","));
      setNote(`imported in ${Date.now() - t0} ms`);
      await refresh(engine);
    } catch (e) {
      log("import failed", String(e), String((e as Error).cause));
      setNote(`import failed: ${e}`);
    }
  };

  const study = async (deckId: number) => {
    if (!engine) return;
    const r = await engine.startRun(deckId);
    setRun(r);
    setCard(r.current());
    setFlipped(false);
  };

  const rateGood = async () => {
    if (!run || !card) return;
    log("rating card", card.id, "state", card.state, "due before", card.due);
    await run.rate("good");
    const after = await engine!.getCard(card.id);
    log("rated card", card.id, "state", after?.state, "due after", after?.due);
    setCard(run.current());
    setFlipped(false);
    await refresh(engine!);
  };

  return (
    <ScrollView contentContainerStyle={{ padding: 24, paddingTop: 64, gap: 12 }}>
      <Text testID="note" style={{ fontSize: 12 }}>{note}</Text>
      {run ? (
        card ? (
          <View style={{ gap: 16 }}>
            <Text style={{ fontSize: 28 }}>{plain(card.front)}</Text>
            {flipped ? <Text style={{ fontSize: 22 }}>{plain(card.back)}</Text> : null}
            {flipped ? <Button title="Good" onPress={rateGood} /> : <Button title="Show answer" onPress={() => setFlipped(true)} />}
          </View>
        ) : (
          <View style={{ gap: 16 }}>
            <Text style={{ fontSize: 22 }}>Done for today</Text>
            <Button title="Back" onPress={() => setRun(null)} />
          </View>
        )
      ) : (
        <>
          {decks.length === 0 && engine ? <Button title="Import sample deck" onPress={importSample} /> : null}
          {decks.map((d) => (
            <Pressable key={d.id} onPress={() => study(d.id)} style={{ padding: 16, borderWidth: 1 }}>
              <Text style={{ fontSize: 20 }}>{d.name}</Text>
              <Text>{d.cards} cards, {d.due} due, {d.new} new. Tap to study.</Text>
            </Pressable>
          ))}
        </>
      )}
    </ScrollView>
  );
}
