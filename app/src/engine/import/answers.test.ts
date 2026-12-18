import { describe, expect, it } from "vitest";
import type { ReadReview } from "../apkg/types";
import { answersOf } from "./answers";

const row = (id: number, over: Partial<ReadReview> = {}): ReadReview => ({
  id, cardId: 1, rating: 3, kind: "review", interval: 1, lastInterval: 1, factor: 2500, timeMs: 0, ...over,
});

describe("answersOf", () => {
  it("keeps real answers in time order", () => {
    expect(answersOf([row(3), row(1, { kind: "learning" }), row(2)]).map((r) => r.id)).toEqual([1, 2, 3]);
  });

  it("leaves out a manual set-due row, a rescheduled row and a cram row", () => {
    const log = [
      row(1, { kind: "learning" }),
      row(2, { kind: "manual", rating: 0, factor: 2500 }),
      row(3, { kind: "rescheduled", rating: 0 }),
      row(4, { kind: "filtered", factor: 0 }),
      row(5),
    ];
    expect(answersOf(log).map((r) => r.id)).toEqual([1, 5]);
  });

  it("keeps a filtered row that rescheduled the card (ease factor is not 0)", () => {
    expect(answersOf([row(1, { kind: "learning" }), row(2, { kind: "filtered", factor: 2500 })]).map((r) => r.id)).toEqual([1, 2]);
  });

  it("starts after the last reset", () => {
    const log = [row(1, { kind: "learning" }), row(2), row(3, { kind: "manual", rating: 0, factor: 0 }), row(4, { kind: "learning" }), row(5)];
    expect(answersOf(log).map((r) => r.id)).toEqual([4, 5]);
  });

  it("starts at the first row of the last run of learning rows", () => {
    const log = [row(1, { kind: "learning" }), row(2), row(3, { kind: "learning" }), row(4, { kind: "learning" }), row(5)];
    expect(answersOf(log).map((r) => r.id)).toEqual([3, 4, 5]);
  });

  it("gives nothing when the card was reset and not answered since", () => {
    expect(answersOf([row(1), row(2, { kind: "manual", rating: 0, factor: 0 })])).toEqual([]);
  });
});
