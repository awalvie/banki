import { Button as RACButton } from "react-aria-components";
import { Button } from "../components/Button";
import { useEngine } from "./engine-context";
import { exportCsv, exportDeck } from "./export";
import { go } from "./route";
import { Sheet } from "./Sheet";
import "./tools.css";

/** The choices of Export in the deck menu: a name, then one small fact. */
export function ExportSheet({ deck, onClose }: { deck: { id: number; name: string }; onClose: () => void }) {
  const { engine } = useEngine();
  const run = (work: () => void) => () => {
    onClose();
    work();
  };
  const choices = [
    { name: "Anki file", fact: "Cards and progress", work: () => void (engine && exportDeck(engine, deck)) },
    { name: "CSV file", fact: "For a spreadsheet", work: () => void (engine && exportCsv(engine, deck)) },
    { name: "Print", fact: "Paper or PDF", work: () => go({ name: "print", id: deck.id }) },
  ];
  return (
    <Sheet isOpen title={`Export ${deck.name}`} onClose={onClose}>
      <div className="bk-choices">
        {choices.map((c) => (
          <RACButton key={c.name} className="bk-choice" onPress={run(c.work)}>
            <span className="bk-choice-name">{c.name}</span>
            <span className="bk-note">{c.fact}</span>
          </RACButton>
        ))}
      </div>
      <div className="bk-dialog-actions"><Button variant="secondary" onPress={onClose}>Cancel</Button></div>
    </Sheet>
  );
}
