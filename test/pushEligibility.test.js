import test from "node:test";
import assert from "node:assert/strict";
import { supportsBackgroundPush } from "../src/domain/push/eligibility.js";

const capable = {
  serviceWorker: true,
  pushManager: true,
  notification: true,
};

test("background push needs an installed app or Android", () => {
  assert.equal(
    supportsBackgroundPush({ ...capable, installed: false, android: false }),
    false,
  );
  assert.equal(
    supportsBackgroundPush({ ...capable, installed: true, android: false }),
    true,
  );
  assert.equal(
    supportsBackgroundPush({ ...capable, installed: false, android: true }),
    true,
  );
});

test("background push needs the browser push APIs", () => {
  assert.equal(
    supportsBackgroundPush({
      ...capable,
      serviceWorker: false,
      installed: true,
      android: true,
    }),
    false,
  );
  assert.equal(
    supportsBackgroundPush({
      ...capable,
      pushManager: false,
      installed: true,
      android: true,
    }),
    false,
  );
  assert.equal(
    supportsBackgroundPush({
      ...capable,
      notification: false,
      installed: true,
      android: true,
    }),
    false,
  );
});

test("a browser without the push APIs is not eligible", () => {
  assert.equal(
    supportsBackgroundPush({
      serviceWorker: false,
      pushManager: false,
      notification: false,
      installed: true,
      android: true,
    }),
    false,
  );
});
