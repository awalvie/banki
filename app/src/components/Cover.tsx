import type { CoverId } from "../engine";
import { Strip } from "./Drawings";
import "./Cover.css";

/** A deck's drawing as a small picture. */
export function Cover({ cover }: { cover: CoverId }) {
  return (
    <div className={`bk-cover cover-${cover}`} aria-hidden="true">
      <Strip />
    </div>
  );
}
