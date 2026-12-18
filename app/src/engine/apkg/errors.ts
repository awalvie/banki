/** The file is not an Anki package: not a zip, or a zip with no collection inside. */
export class NotAnAnkiDeck extends Error {
  override name = "NotAnAnkiDeck";
}

/** The file looks like an Anki package but cannot be read: cut off or damaged. */
export class BrokenFile extends Error {
  override name = "BrokenFile";
}

/** The package would unpack to more data than the reader allows. */
export class TooLarge extends Error {
  override name = "TooLarge";
}

/** The package was made with Anki's old scheduler. Anki's own import refuses it too. */
export class TooOld extends Error {
  override name = "TooOld";
}
