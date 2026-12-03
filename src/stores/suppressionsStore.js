import { atom } from "nanostores";
import { liveQuery } from "dexie";
import { db } from "@/db/database.js";

// One subscription for the whole app. Every article card needs the muted
// sources to label its menu, and a per-card live query would multiply the
// same table read by the number of cards on screen.
export const suppressionsState = atom(new Map());

let started = false;

export function startSuppressionsSync() {
  if (started) return;
  started = true;
  liveQuery(async () => {
    const rows = await db.suppressions.toArray();
    return new Map(rows.map((row) => [row.key, row]));
  }).subscribe({
    next: (map) => suppressionsState.set(map),
    error: () => suppressionsState.set(new Map()),
  });
}
