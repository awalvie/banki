import { File, Paths } from "expo-file-system";
import { useState } from "react";

/** What the person found out on their own. A small file, so the hint does not come back. */
const file = () => new File(Paths.document, "found-hold");

const found = () => {
  try {
    return file().exists;
  } catch {
    return false;
  }
};

/** Show the line about a long press until the first one. */
export function useHoldHint() {
  const [show, setShow] = useState(() => !found());
  const done = () => {
    if (!show) return;
    setShow(false);
    try {
      file().writeSync("1");
    } catch (e) {
      console.error(e);
    }
  };
  return [show, done] as const;
}
