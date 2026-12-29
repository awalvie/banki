/*
 * A restore is being sent while another device answers. All devices must end with the same rows. An answer is lost
 * only when the restore removes it: the newest change wins (ADR 0018).
 *
 * The backup has the card "old". The card "new" is added after it, so the restore removes it.
 */
import { describe, expect, it } from "vitest";
import { broken, Device, rowsOf, Server, serverRows } from "../../test/sync";
import { flatDecks } from "../engine";
import type { SyncApi } from "./api";

const MINUTE = 60_000;

async function setup() {
  const server = new Server();
  const [a, b] = [await Device.make(), await Device.make()];
  const deck = await a.engine.createDeck("Norsk");
  await a.engine.addCard(deck.id, { front: "old", back: "x" });
  const backup = await a.engine.backup();
  await a.engine.addCard(deck.id, { front: "new", back: "y" });
  for (const d of [a, b]) {
    await d.signIn(server);
    await d.sync(server);
  }
  let time = a.clock.time;
  const later = async () => {
    time += MINUTE;
    await a.tick(time);
    await b.tick(time);
  };
  await later();
  return { server, a, b, backup, later };
}

/** `b` answers both cards. */
async function answer(b: Device) {
  const [deck] = await b.engine.listDecks();
  for (const front of ["old", "new"]) await (await b.engine.studyThese(deck!.id, front, {})).rate("good");
}

/** An api that does `between` once, after the device's first pull and before what it sends arrives. */
const during = (api: SyncApi, between: () => Promise<unknown>): SyncApi => {
  let done = false;
  return {
    ...api,
    push: async (push, signal) => {
      if (!done) {
        done = true;
        await between();
      }
      return api.push(push, signal);
    },
  };
};

/** Syncs until quiet, checks that all are the same, and gives the front of each card with its count of answers. */
async function settle(server: Server, ...devices: Device[]) {
  for (let i = 0; i < 4; i++) for (const d of devices) await d.sync(server);
  for (const d of devices) {
    expect(await rowsOf(d.store)).toEqual(serverRows(server));
    expect(await broken(d.store)).toEqual([]);
    expect(await d.engine.unsent()).toBe(0);
  }
  const out: Record<string, number> = {};
  for (const d of flatDecks(await devices[0]!.engine.listDecks())) {
    for (const card of await devices[0]!.engine.listCards(d.id)) {
      const [{ n }] = await devices[0]!.store.all<{ n: number }>("SELECT COUNT(*) AS n FROM review WHERE card_id = ?", [card.id]);
      out[card.front] = n;
    }
  }
  return out;
}

describe("another device answers while a restore is sent", () => {
  it("keeps the answers that come after the restore: the removed card comes back with its answer", async () => {
    const { server, a, b, backup, later } = await setup();
    await a.engine.restore(backup);
    await later();
    await a.engine.sync({ api: during(server.api(), async () => (await answer(b), await b.sync(server))) });
    expect(await settle(server, a, b)).toEqual({ old: 1, new: 1 });
  });

  it("loses an answer from before the restore only on a card that the restore removed", async () => {
    const { server, a, b, backup, later } = await setup();
    await answer(b);
    await later();
    await a.engine.restore(backup);
    await a.engine.sync({ api: during(server.api(), () => b.sync(server)) });
    // "new" goes with its answer, which is older than the restore. The answer on "old" was never on `a`.
    expect(await settle(server, a, b)).toEqual({ old: 1 });
  });

  it("loses an answer that the restoring device already had", async () => {
    const { server, a, b, backup, later } = await setup();
    await answer(b);
    await b.sync(server);
    await a.sync(server);
    await later();
    await a.engine.restore(backup);
    await a.sync(server);
    expect(await settle(server, a, b)).toEqual({ old: 0 });
  });

  for (const when of ["rows", "push"] as const) {
    it(`does no harm when the restore comes in the middle of a sync (at ${when})`, async () => {
      const { server, a, b, backup, later } = await setup();
      await answer(b);
      await b.sync(server);
      await later();
      const api = server.api();
      let done = false;
      const restore = async () => {
        if (done) return;
        done = true;
        await a.engine.restore(backup);
      };
      await a.engine.addCard((await a.engine.listDecks())[0]!.id, { front: "more", back: "z" });
      await a.engine.sync({
        api: {
          ...api,
          rows: async (after, limit) => {
            const page = await api.rows(after, limit);
            if (when === "rows") await restore();
            return page;
          },
          push: async (push) => {
            if (when === "push") await restore();
            return api.push(push);
          },
        },
      });
      // At "rows", `a` did not have the answers yet, so "old" keeps one. At "push" it had merged them.
      expect(await settle(server, a, b)).toEqual({ old: when === "rows" ? 1 : 0 });
    });
  }
});
