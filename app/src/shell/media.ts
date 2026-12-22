import { useSyncExternalStore } from "react";

const PHONE = "(max-width: 759px)";

function useMedia(wanted: string) {
  return useSyncExternalStore(
    (onChange) => {
      const query = matchMedia(wanted);
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => matchMedia(wanted).matches,
  );
}

/** True on phone-sized windows. */
export const useNarrow = () => useMedia(PHONE);

/** True on a phone-sized window that is low too. */
export const useShortPhone = () => useMedia(`${PHONE} and (max-height: 640px)`);

const TOUCH = "(pointer: coarse)";

/** True when there is nothing to drop a file with: a phone-sized window or a touch screen. */
export function useNoDrop() {
  const narrow = useNarrow();
  const coarse = useMedia(TOUCH);
  return narrow || coarse;
}
