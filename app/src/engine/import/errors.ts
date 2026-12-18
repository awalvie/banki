/** A deck of the file is already in banki. The message is the line the screen shows. */
export class AlreadyHere extends Error {
  override name = "AlreadyHere";
  constructor(readonly deck: string) {
    super(`${deck} is already here.`);
  }
}
