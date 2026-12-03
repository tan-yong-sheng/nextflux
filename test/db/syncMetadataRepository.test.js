import test from "node:test";
import assert from "node:assert/strict";

import {
  createSyncMetadataRepository,
  getLastSyncTime,
  setLastSyncTime,
} from "../../src/db/repositories/syncMetadataRepository.js";

test("round-trips the last synchronization timestamp", () => {
  const values = new Map();
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };

  const timestamp = new Date("2026-09-29T12:00:00Z");
  setLastSyncTime(timestamp);
  assert.equal(getLastSyncTime().toISOString(), timestamp.toISOString());

  delete globalThis.localStorage;
});

test("resetting sync progress clears the completion markers it owns", () => {
  const values = new Map();
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  const repository = createSyncMetadataRepository(
    (key) => `account:${key}`,
  );
  repository.setHistorySyncComplete();
  repository.setSyncBootstrap({
    startedAt: "2026-09-29T12:00:00Z",
    entries: {},
    done: true,
  });
  values.set("account:unrelated", "kept");
  // The fixture has to be a state the reader would actually accept, or the
  // post-reset assertion cannot tell a removed marker from an invalid one.
  assert.notEqual(repository.getSyncBootstrap(), null);

  repository.resetSyncProgress();

  assert.equal(repository.isHistorySyncComplete(), false);
  assert.equal(repository.getSyncBootstrap(), null);
  assert.equal(values.get("account:unrelated"), "kept");

  delete globalThis.localStorage;
});
