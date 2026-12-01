import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const pushService = await readFile(
  new URL("../src/services/pushService.js", import.meta.url),
  "utf8",
);

/**
 * The gate must be applied where a subscription is created, not only where the
 * setting is shown. A device that never opens Settings (a returning user with
 * the setting already on) would otherwise still register a push subscription.
 */
test("subscribing checks push eligibility, not just browser capability", () => {
  assert.match(
    pushService,
    /export async function subscribeToPush\(\) \{\s*if \(!pushEligible\(\)\) return "unsupported";/,
  );
  assert.match(
    pushService,
    /export async function sendTestPush\(\) \{\s*if \(!pushEligible\(\)\) return "unsupported";/,
  );
});

test("the startup registration is gated too", async () => {
  const main = await readFile(
    new URL("../src/main.jsx", import.meta.url),
    "utf8",
  );
  assert.match(main, /pushEligible\(\)/);
});

test("the settings toggle explains the in-app-only fallback", async () => {
  const general = await readFile(
    new URL("../src/components/Settings/General.jsx", import.meta.url),
    "utf8",
  );
  // The description changes, so the reader is told before they turn it on.
  assert.match(general, /notifyNewArticlesInAppOnly/);
  // The test-push button only appears where a push backend can answer.
  assert.match(general, /backgroundPushAvailable &&/);
});
