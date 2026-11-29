import { useSyncExternalStore } from "react";
import { createMediaQueryStore } from "@/lib/mediaQueryStore.js";

// Match Tailwind's sm/md/lg boundaries, including fractional CSS pixels.
const mobile = createMediaQueryStore("(width < 1024px)");
const medium = createMediaQueryStore("(width < 768px)");

function useQuery(store) {
  return useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot,
  );
}

export const useIsMobileViewport = () => useQuery(mobile);
export const useIsMedium = () => useQuery(medium);
