import { useEffect } from "react";
import {
  entryKey,
  recordInteraction,
} from "@/domain/personalization/interactions.js";

// How often visible time is flushed to IndexedDB. Flushes also happen when the
// tab hides and when the article changes, so the interval only bounds loss on
// a crash.
const DWELL_FLUSH_MS = 30000;

/**
 * Record that an article was opened and how long it stayed in front of the
 * reader. One `opened` row per mount, `dwell` rows carrying accumulated
 * milliseconds.
 */
export default function useArticleEngagement(article) {
  const key = entryKey(article);

  useEffect(() => {
    if (!key) return undefined;

    let accumulated = 0;
    let last = Date.now();
    let visible = document.visibilityState === "visible";
    void recordInteraction({ key, kind: "opened" });

    // Background time is not reading time: a tab left open on an article must
    // not earn it the dwell that ranks it first.
    const flush = () => {
      const now = Date.now();
      if (visible) accumulated += now - last;
      last = now;
      if (accumulated <= 0) return;
      const dwellMs = accumulated;
      accumulated = 0;
      void recordInteraction({ key, kind: "dwell", dwellMs });
    };

    const interval = setInterval(flush, DWELL_FLUSH_MS);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        flush();
        visible = false;
      } else {
        last = Date.now();
        visible = true;
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
      flush();
    };
  }, [key]);
}
