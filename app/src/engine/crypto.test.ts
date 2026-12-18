import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { sha1Sync, uuid } from "./crypto";

describe("sha1Sync", () => {
  it.each([0, 1, 55, 56, 63, 64, 65, 1000])("matches node for %i bytes", (n) => {
    const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 31 + 7) & 255);
    expect(Buffer.from(sha1Sync(bytes)).toString("hex")).toBe(createHash("sha1").update(bytes).digest("hex"));
  });
});

describe("uuid", () => {
  it("makes a v4 id without randomUUID", () => {
    const orig = crypto.randomUUID;
    Object.defineProperty(crypto, "randomUUID", { value: undefined, configurable: true });
    try {
      expect(uuid()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    } finally {
      Object.defineProperty(crypto, "randomUUID", { value: orig, configurable: true });
    }
  });
});
