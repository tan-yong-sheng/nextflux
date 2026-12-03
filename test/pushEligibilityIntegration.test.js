import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

/**
 * `pushService.js` and the JSX components import through the `@/` alias and
 * JSX, so `node --test` cannot import them. These checks read the source
 * instead, which makes them weaker than a behavioural test: the decision
 * itself is covered properly by `pushSubscriptionPlan.test.js` and
 * `pushEligibility.test.js`, and a browser pass covers what a device shows.
 *
 * Every assertion here is bounded to one function body and, where ordering
 * matters, compares positions rather than matching any text that happens to
 * appear somewhere in the file.
 */
const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

/** The source of `name`'s body, found by brace matching from its opening. */
function functionBody(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `${name} is not defined`);
  const open = source.indexOf("{", start);
  assert.notEqual(open, -1, `${name} has no body`);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(open, index + 1);
    }
  }
  assert.fail(`${name}'s body is not closed`);
}

const pushService = await read("../src/services/pushService.js");
const main = await read("../src/main.jsx");
const general = await read("../src/components/Settings/General.jsx");

test("the subscription decision is made before any subscription work", () => {
  const body = functionBody(pushService, "subscribeNow");
  const decision = body.indexOf("subscriptionPlan(");
  assert.notEqual(decision, -1, "subscribeNow does not consult the plan");

  // Everything that talks to the browser or the server must come after the
  // decision, or the gate is decorative.
  for (const work of [
    "fetchVapidKey(",
    "pushManager.subscribe(",
    "SUBSCRIBE_PATH",
  ]) {
    const position = body.indexOf(work);
    assert.notEqual(position, -1, `${work} is missing from subscribeNow`);
    assert.ok(
      decision < position,
      `${work} runs before the plan is decided`,
    );
  }
});

test("an existing subscription is checked and re-registered before it is trusted", () => {
  const body = functionBody(pushService, "subscribeNow");
  const adopt = body.slice(body.indexOf('plan === "adopt"'));
  const branch = adopt.slice(0, adopt.indexOf("return \"subscribed\""));

  // A subscription made with a rotated VAPID key is rejected by the push
  // service, so the key must be compared before the device is marked active,
  // and the comparison must actually refuse: a call whose result is ignored
  // would still satisfy a bare position check.
  const keyMismatch = branch.search(
    /if \(!key \|\| !sameKey\(existing\.options\?\.applicationServerKey, decodeVapidKey\(key\)\)\) \{\s*activeSubscription = null;\s*return "unsupported";/,
  );
  assert.notEqual(
    keyMismatch,
    -1,
    "a key mismatch does not fall back to the local notice",
  );

  // The call is spread over lines, so the path alone locates the write.
  const register = branch.indexOf("SUBSCRIBE_PATH");
  const trust = branch.indexOf("activeSubscription = existing;");
  assert.notEqual(register, -1, "the adopted subscription is never registered");
  assert.notEqual(trust, -1, "the adopted subscription is never recorded as active");
  assert.ok(
    keyMismatch < trust,
    "the adopted subscription is trusted before its key is checked",
  );
  assert.ok(
    register < trust,
    "the adopted subscription is trusted before the server knows its endpoint",
  );
});

test("a stale subscription stops suppressing the local notice", () => {
  const body = functionBody(pushService, "subscribeNow");
  // Both "nothing is delivering" answers have to clear the record, or the
  // sync run keeps quiet while no push arrives.
  for (const answer of ['"unsupported"', '"denied"']) {
    const branch = body.slice(body.indexOf(`plan === ${answer}`));
    const clear = branch.indexOf("activeSubscription = null;");
    const exit = branch.indexOf("return");
    assert.notEqual(clear, -1, `${answer} leaves a stale activeSubscription`);
    assert.ok(clear < exit, `${answer} returns before clearing the record`);
  }
});

test("an ineligible device never sends a test push", () => {
  // The check is platform eligibility, not a promise that the deployment has
  // a push backend: a static deployment answers "unavailable" instead.
  const body = functionBody(pushService, "sendTestPush");
  assert.match(
    body,
    /if \(!pushEligible\(\)\) return "unsupported";/,
    "the platform check does not return before the server is called",
  );
  const guard = body.indexOf("pushEligible()");
  const work = body.indexOf("postJson(TEST_PATH");
  assert.ok(guard < work, "the test push is sent before the platform check");
});

test("startup registration is gated on the setting alone", () => {
  // It must run on an ineligible device too, or a subscription made before the
  // gate is never adopted. Matching the whole statement means a restored
  // `pushEligible()` guard, a changed condition, or a missing call all fail.
  assert.match(
    main,
    /if \(settingsState\.get\(\)\.notifyNewArticles && sessionAccount\)\s*\n\s*void syncPushState\(true\);/,
    "startup registration changed its condition or dropped the call",
  );
});

test("the settings copy branches on background push availability", () => {
  assert.match(
    general,
    /backgroundPushAvailable\s*\n\s*\? "settings\.general\.notifyNewArticlesDescription"\s*\n\s*: "settings\.general\.notifyNewArticlesInAppOnly"/,
    "the description does not choose between the two modes",
  );
});

test("the test-push block is guarded by background push availability", () => {
  assert.match(
    general,
    /\{backgroundPushAvailable &&\s*\n\s*notifyNewArticles/,
    "the test-push block is not guarded by background push availability",
  );
});
