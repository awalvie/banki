import { useSyncExternalStore } from "react";

const PHONE = "(max-width: 759px)";

/** True on phone-sized windows. */
export function useNarrow() {
  return useSyncExternalStore(
    (onChange) => {
      const query = matchMedia(PHONE);
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => matchMedia(PHONE).matches,
  );
}

const TOUCH = "(pointer: coarse)";

/** True when there is nothing to drop a file with: a phone-sized window or a touch screen. */
export function useNoDrop() {
  const narrow = useNarrow();
  const coarse = useSyncExternalStore(
    (onChange) => {
      const query = matchMedia(TOUCH);
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => matchMedia(TOUCH).matches,
  );
  return narrow || coarse;
}
