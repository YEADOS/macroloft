import { useSyncExternalStore } from "react";

/** True at Tailwind's `md` breakpoint and up — for layouts that differ in structure, not just style. */
const QUERY = "(min-width: 768px)";

export function useWide(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = matchMedia(QUERY);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => matchMedia(QUERY).matches,
    () => false,
  );
}
