import { describe, expect, it, vi } from "vitest";
import { hasOpfs, openDisk, StoreLocked } from "./disk";

const held = () => new DOMException("Access Handles cannot be created", "NoModificationAllowedError");

describe("opening the disk store", () => {
  const sleep = vi.fn(async () => undefined);

  it("waits for a tab that is just closing", async () => {
    const lock = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
    const open = vi.fn().mockRejectedValueOnce(held()).mockResolvedValue("store");
    expect(await openDisk({ lock, open, sleep })).toBe("store");
    expect(open).toHaveBeenCalledTimes(2);
    // The lock is taken once.
    expect(lock).toHaveBeenCalledTimes(2);
  });

  it("says locked when another tab keeps the lock, and never touches the files", async () => {
    const open = vi.fn();
    await expect(openDisk({ lock: async () => false, open, sleep })).rejects.toThrow(StoreLocked);
    expect(open).not.toHaveBeenCalled();
  });

  it("says locked when the files stay held, for example by a tab with an older banki", async () => {
    await expect(openDisk({ lock: async () => true, open: async () => { throw held(); }, sleep })).rejects.toMatchObject({ name: "StoreLocked" });
  });

  it("gives any other error at once", async () => {
    const open = vi.fn().mockRejectedValue(new Error("broken"));
    await expect(openDisk({ lock: async () => true, open, sleep })).rejects.toThrow("broken");
    expect(open).toHaveBeenCalledTimes(1);
  });
});

describe("is OPFS there", () => {
  const Handle = class { createSyncAccessHandle() {} };
  const storage = (getDirectory: () => Promise<unknown>) => ({ navigator: { storage: { getDirectory } }, FileSystemFileHandle: Handle });

  it("is not without getDirectory (plain http) or without sync access handles", async () => {
    expect(await hasOpfs({ navigator: {}, FileSystemFileHandle: Handle })).toBe(false);
    expect(await hasOpfs({ navigator: { storage: {} } })).toBe(false);
    expect(await hasOpfs({ ...storage(async () => ({})), FileSystemFileHandle: class {} })).toBe(false);
  });

  it("is not when the browser refuses it (a private window)", async () => {
    expect(await hasOpfs(storage(async () => { throw new DOMException("no", "SecurityError"); }))).toBe(false);
  });

  it("is there otherwise, also when it fails for another reason", async () => {
    expect(await hasOpfs(storage(async () => ({})))).toBe(true);
    expect(await hasOpfs(storage(async () => { throw new DOMException("busy", "UnknownError"); }))).toBe(true);
  });
});
