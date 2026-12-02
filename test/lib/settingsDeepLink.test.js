import test from "node:test";
import assert from "node:assert/strict";

const { resolveSettingsDeepLink } =
  await import("../../src/lib/settingsDeepLink.js");

test("opens the tab a settings deep link asks for", () => {
  assert.equal(resolveSettingsDeepLink("/settings", "?tab=ai"), "ai");
  assert.equal(resolveSettingsDeepLink("/settings", "?tab=backup"), "backup");
});

test("opens the tab a settings param asks for on any page", () => {
  assert.equal(
    resolveSettingsDeepLink("/", "?settings=appearance"),
    "appearance",
  );
  assert.equal(resolveSettingsDeepLink("/feed/3", "?settings=about"), "about");
  // The settings path honours both spellings, with ?tab= winning.
  assert.equal(resolveSettingsDeepLink("/settings", "?settings=ai"), "ai");
  assert.equal(
    resolveSettingsDeepLink("/settings", "?settings=ai&tab=backup"),
    "backup",
  );
});

test("opens general for a bare settings path", () => {
  assert.equal(resolveSettingsDeepLink("/settings", ""), "general");
  // A trailing slash is the same root route, not a nested page.
  assert.equal(resolveSettingsDeepLink("/settings/", ""), "general");
  assert.equal(resolveSettingsDeepLink("/settings/", "?tab=ai"), "ai");
});

test("falls back to general for an unknown tab", () => {
  assert.equal(resolveSettingsDeepLink("/settings", "?tab=nope"), "general");
});

test("leaves the article view under the settings modal alone", () => {
  // The reader clicked an article while the settings modal was open. This
  // navigation carries no tab, so it must not open the modal again or reset
  // the tab the reader deep-linked to.
  assert.equal(resolveSettingsDeepLink("/settings/article/5", ""), null);
  assert.equal(resolveSettingsDeepLink("/settings/article/5", "?tab=ai"), "ai");
});

test("matches the settings route case-insensitively like the router", () => {
  // React Router matches /Settings to the settings route, so the resolver
  // must treat it the same or the modal would never open.
  assert.equal(resolveSettingsDeepLink("/Settings", "?tab=ai"), "ai");
  assert.equal(resolveSettingsDeepLink("/SETTINGS", ""), "general");
  assert.equal(resolveSettingsDeepLink("/Settings/", "?tab=backup"), "backup");
  assert.equal(resolveSettingsDeepLink("/Settings/article/5", ""), null);
});

test("ignores a page that asks for nothing", () => {
  assert.equal(resolveSettingsDeepLink("/", ""), null);
  assert.equal(resolveSettingsDeepLink("/feed/3", ""), null);
  assert.equal(resolveSettingsDeepLink("/article/9", ""), null);
});
