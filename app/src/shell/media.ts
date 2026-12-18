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
