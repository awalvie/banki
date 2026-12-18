import { useEffect, useState } from "react";
import { DrawingDefs } from "../../components/Drawings";
import { PrototypeSwitcher } from "./PrototypeSwitcher";
import { useReview } from "./shared";
import { VariantA } from "./VariantA";
import { VariantB } from "./VariantB";
import { VariantC } from "./VariantC";
import { VariantD } from "./VariantD";
import "./review.css";

const VARIANTS = [
  { id: "A", name: "Horizon" },
  { id: "B", name: "Focus" },
  { id: "C", name: "Desk" },
  { id: "D", name: "Sheet" },
];

export function isReviewPrototype() {
  return new URLSearchParams(location.search).has("variant");
}

export function ReviewPrototype() {
  const params = new URLSearchParams(location.search);
  const [id, setId] = useState((params.get("variant") ?? "A").toUpperCase());
  const r = useReview(params.get("shown") === "1");
  const showBar = import.meta.env.DEV || params.has("proto");

  useEffect(() => {
    const u = new URL(location.href);
    u.searchParams.set("variant", id);
    history.replaceState(null, "", u);
  }, [id]);

  return (
    <div className={`proto${showBar ? " has-bar" : ""}`} data-variant={id}>
      <DrawingDefs />
      {id === "A" && <VariantA r={r} />}
      {id === "B" && <VariantB r={r} />}
      {id === "C" && <VariantC r={r} />}
      {id === "D" && <VariantD r={r} />}
      {showBar && <PrototypeSwitcher variants={VARIANTS} current={id} onChange={setId} />}
    </div>
  );
}
