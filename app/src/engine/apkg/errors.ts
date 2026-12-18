/** The file is not an Anki package: not a zip, or a zip with no collection inside. */
export class NotAnAnkiDeck extends Error {
  override name = "NotAnAnkiDeck";
  constructor(message: string) {
    super(message);
  }
}

/** The file looks like an Anki package but cannot be read: cut off or damaged. */
export class BrokenFile extends Error {
  override name = "BrokenFile";
  constructor(message: string, options?: { cause: unknown }) {
    super(message, options);
  }
}
