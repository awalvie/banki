import { useState } from "react";
import { Button } from "./components/Button";
import { DrawingDefs } from "./components/Drawings";
import { ReviewCard } from "./components/ReviewCard";
import { Switch } from "./components/Switch";
import { FlowPrototype, isFlowPrototype } from "./prototype/flow";
import { ReviewPrototype, isReviewPrototype } from "./prototype/review";
import "./App.css";

export function App() {
  if (isFlowPrototype()) return <FlowPrototype />;
  if (isReviewPrototype()) return <ReviewPrototype />;
  return <Demo />;
}

function Demo() {
  const params = new URLSearchParams(location.search);
  const [dark, setDark] = useState(document.documentElement.dataset.theme === "dark");

  const toggle = (on: boolean) => {
    setDark(on);
    if (on) document.documentElement.dataset.theme = "dark";
    else delete document.documentElement.dataset.theme;
  };

  return (
    <main className="demo">
      <DrawingDefs />
      <header className="demo-head">
        <h1 className="demo-title">banki</h1>
        <Switch isSelected={dark} onChange={toggle}>Dark</Switch>
      </header>

      <section className="panel panel-buttons" aria-label="Buttons">
        <div className="btn-row">
          <Button>Start review</Button>
          <Button variant="secondary">Import</Button>
          <Button variant="quiet">Options</Button>
          <Button isDisabled>Disabled</Button>
        </div>
        <div className="btn-row">
          <Button size="sm">Start review</Button>
          <Button size="sm" variant="secondary">Import</Button>
          <Button size="sm" variant="quiet">Options</Button>
        </div>
      </section>

      <section className="panel panel-review">
        <ReviewCard startShown={params.get("shown") === "1"} />
      </section>
    </main>
  );
}
