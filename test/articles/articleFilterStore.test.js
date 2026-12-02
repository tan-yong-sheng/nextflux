import test from "node:test";
import assert from "node:assert/strict";
import { settingsState } from "../../src/stores/settingsStore.js";

const storeUrl = "../../src/stores/articleFilterStore.js";

test("default unread is applied on initialization, not when returning to the list", async () => {
  const original = settingsState.get();
  try {
    settingsState.set({ ...original, showUnreadByDefault: true });
    const moduleUrl = `${storeUrl}?default-unread`;
    const { filter } = await import(moduleUrl);
    assert.equal(filter.get(), "unread");

    for (const selection of ["all", "starred"]) {
      filter.set(selection);
      // Route components share the same store when opening and closing an article.
      const remounted = await import(moduleUrl);
      assert.equal(remounted.filter, filter);
      assert.equal(remounted.filter.get(), selection);
      settingsState.set({ ...settingsState.get(), fontSize: 18 });
      assert.equal(filter.get(), selection);
    }
  } finally {
    settingsState.set(original);
  }
});

test("without default unread, a fresh page starts with all", async () => {
  const original = settingsState.get();
  try {
    settingsState.set({ ...original, showUnreadByDefault: false });
    const { filter } = await import(`${storeUrl}?default-all`);
    assert.equal(filter.get(), "all");
    settingsState.set({ ...original, showUnreadByDefault: true });
    assert.equal(filter.get(), "all");
  } finally {
    settingsState.set(original);
  }
});

test("a notification link applies the filter it named, once per page load", async () => {
  const original = settingsState.get();
  try {
    settingsState.set({ ...original, showUnreadByDefault: false });
    const { filter, applyFilterFromLocation } = await import(
      `${storeUrl}?notice-unread`
    );
    assert.equal(filter.get(), "all");

    applyFilterFromLocation({ href: "https://nextflux.example/?filter=unread" });
    assert.equal(filter.get(), "unread");

    // A later navigation inside the app must not undo the reader's choice.
    applyFilterFromLocation({ href: "https://nextflux.example/settings" });
    assert.equal(filter.get(), "unread");
  } finally {
    settingsState.set(original);
  }
});

test("a link without a known filter leaves the reader's choice alone", async () => {
  const original = settingsState.get();
  try {
    settingsState.set({ ...original, showUnreadByDefault: true });
    const { filter, applyFilterFromLocation } = await import(
      `${storeUrl}?notice-unknown`
    );
    // Start from a value the default does not produce, so a no-op is visible.
    filter.set("starred");
    for (const href of [
      "https://nextflux.example/",
      "https://nextflux.example/?filter=nonsense",
      "https://nextflux.example/?filter=",
    ]) {
      applyFilterFromLocation({ href });
      assert.equal(filter.get(), "starred", href);
    }
    applyFilterFromLocation(undefined);
    assert.equal(filter.get(), "starred");
  } finally {
    settingsState.set(original);
  }
});

test("the module seeds the filter from the link it was loaded with", async () => {
  const originalSettings = settingsState.get();
  const originalLocation = globalThis.location;
  try {
    settingsState.set({ ...originalSettings, showUnreadByDefault: false });
    globalThis.location = {
      href: "https://nextflux.example/?filter=starred",
    };
    const { filter } = await import(`${storeUrl}?seeded-starred`);
    assert.equal(filter.get(), "starred");
  } finally {
    settingsState.set(originalSettings);
    if (originalLocation === undefined) delete globalThis.location;
    else globalThis.location = originalLocation;
  }
});

test("a broken location leaves the reader's choice alone", async () => {
  const original = settingsState.get();
  try {
    settingsState.set({ ...original, showUnreadByDefault: true });
    const { filter, applyFilterFromLocation } = await import(
      `${storeUrl}?broken-location`
    );
    filter.set("starred");
    applyFilterFromLocation({ href: "not a url" });
    assert.equal(filter.get(), "starred");
    applyFilterFromLocation(null);
    assert.equal(filter.get(), "starred");
  } finally {
    settingsState.set(original);
  }
});
