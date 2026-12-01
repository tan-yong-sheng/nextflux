import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

/**
 * `pushService.js` imports the app's stores through the `@/` alias, so it
 * cannot be imported by `node --test` directly. These assertions therefore
 * check the exact guard expressions in the source, which is weaker than a
 * behavioural test and stronger than grepping for a symbol name. The
 * behaviour of the gate itself is covered by `pushEligibility.test.js`; the
 * browser pass in docs/web-push.md covers what a device actually shows.
 */
const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

const pushService = await read("../src/services/pushService.js");
const main = await read("../src/main.jsx");
const general = await read("../src/components/Settings/General.jsx");

test("creating a subscription checks eligibility, not just browser capability", () => {
  assert.match(
    pushService,
    /export async function subscribeToPush\(\) \{\n(?:.*\n)*? {2}if \(!pushEligible\(\)\) return adoptExistingSubscription\(\);/,
  );
});

test("an ineligible device adopts the subscription it already holds", () => {
  // The gate must not revoke: a tab shares the origin's subscription with an
  // installed copy, so unsubscribing here would kill the installed app's push.
  assert.match(
    pushService,
    /async function adoptExistingSubscription\(\) \{[\s\S]*?getRegistration\(\)[\s\S]*?getSubscription[\s\S]*?activeSubscription = subscription;/,
  );
});

test("the test push is gated too", () => {
  assert.match(
    pushService,
    /export async function sendTestPush\(\) \{\n(?:.*\n)*? {2}if \(!pushEligible\(\)\) return "unsupported";/,
  );
});

test("startup registration still runs on an ineligible device", () => {
  // It has to run so a subscription made before the gate is adopted: without
  // that the sync notice and the server push both fire for the same article.
  assert.match(
    main,
    /if \(settingsState\.get\(\)\.notifyNewArticles && sessionAccount\)\n {2}void syncPushState\(true\);/,
  );
});

test("the settings toggle explains the in-app-only fallback", () => {
  // The description must switch on the same value that gates the test button.
  assert.match(
    general,
    /backgroundPushAvailable\n {14}\? "settings\.general\.notifyNewArticlesDescription"\n {14}: "settings\.general\.notifyNewArticlesInAppOnly",/,
  );
});

test("the test-push button only appears where a push backend can answer", () => {
  assert.match(
    general,
    /\{backgroundPushAvailable &&\n {10}notifyNewArticles &&\n {10}notificationPermission\(\) === "granted" && \(/,
  );
});
