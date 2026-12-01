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
  const body = functionBody(pushService, "subscribeToPush");
  const decision = body.indexOf("subscriptionPlan(");
  assert.notEqual(decision, -1, "subscribeToPush does not consult the plan");

  // Everything that talks to the browser or the server must come after the
  // decision, or the gate is decorative.
  for (const work of [
    "fetchVapidKey(",
    "pushManager.subscribe(",
    "postJson(SUBSCRIBE_PATH",
  ]) {
    const position = body.indexOf(work);
    assert.notEqual(position, -1, `${work} is missing from subscribeToPush`);
    assert.ok(
      decision < position,
      `${work} runs before the plan is decided`,
    );
  }
});

test("an existing subscription is re-registered before it is trusted", () => {
  const body = functionBody(pushService, "subscribeToPush");
  const adopt = body.slice(body.indexOf('plan === "adopt"'));
  const branch = adopt.slice(0, adopt.indexOf("return \"subscribed\""));
  const register = branch.indexOf("postJson(SUBSCRIBE_PATH");
  const trust = branch.indexOf("activeSubscription = existing;");
  assert.notEqual(register, -1, "the adopted subscription is never registered");
  assert.notEqual(trust, -1, "the adopted subscription is never recorded as active");
  assert.ok(
    register < trust,
    "the adopted subscription is trusted before the server knows its endpoint",
  );
});

test("a stale subscription stops suppressing the local notice", () => {
  const body = functionBody(pushService, "subscribeToPush");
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

test("the test push checks platform eligibility before it asks the server", () => {
  // The check is platform eligibility, not a promise that the deployment has
  // a push backend: a static deployment answers "unavailable" instead.
  const body = functionBody(pushService, "sendTestPush");
  const guard = body.indexOf("pushEligible()");
  assert.notEqual(guard, -1, "sendTestPush is not gated on platform eligibility");
  const work = body.indexOf("postJson(TEST_PATH");
  assert.ok(guard < work, "the test push is sent before the platform check");
});

test("startup registration runs on an ineligible device too", () => {
  // It has to, or a subscription made before the gate is never adopted.
  const condition = main.slice(main.indexOf("settingsState.get().notifyNewArticles"));
  const statement = condition.slice(0, condition.indexOf("syncPushState(true)"));
  assert.ok(
    !statement.includes("pushEligible("),
    "startup registration is gated on eligibility, so adoption never runs",
  );
});

test("the settings description follows the same value as the test button", () => {
  const description = general.indexOf("notifyNewArticlesDescription");
  assert.notEqual(description, -1, "the description is missing");
  // Both copy branches and the eligibility value live in one expression.
  const surrounding = general.slice(description - 300, description + 300);
  assert.ok(
    surrounding.includes("backgroundPushAvailable"),
    "the description does not depend on background push availability",
  );
  assert.ok(
    surrounding.includes("notifyNewArticlesInAppOnly"),
    "the in-app fallback copy is not reachable",
  );
});

test("the test-push block is guarded by background push availability", () => {
  const hint = general.indexOf("settings.general.testNotification");
  assert.notEqual(hint, -1, "the test-push hint is missing");
  // The guard opens the block that holds the hint and the button, so it sits
  // just above them.
  const guard = general.slice(hint - 400, hint);
  assert.ok(
    guard.includes("backgroundPushAvailable"),
    "the test-push block is not guarded by background push availability",
  );
});
