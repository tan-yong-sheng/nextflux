import test from "node:test";
import assert from "node:assert/strict";
import { subscriptionPlan } from "../src/domain/push/subscriptionPlan.js";

const granted = "granted";

test("an eligible device with permission creates a subscription", () => {
  assert.equal(
    subscriptionPlan({ eligible: true, permission: granted, hasSubscription: false }),
    "subscribe",
  );
  // An eligible device that already has one goes through the same path: the
  // subscribe call reuses the existing subscription rather than duplicating it.
  assert.equal(
    subscriptionPlan({ eligible: true, permission: granted, hasSubscription: true }),
    "subscribe",
  );
});

test("an eligible device without permission is denied, not unsupported", () => {
  for (const permission of ["default", "denied"]) {
    assert.equal(
      subscriptionPlan({ eligible: true, permission, hasSubscription: false }),
      "denied",
    );
  }
});

test("an ineligible device with a subscription adopts it", () => {
  assert.equal(
    subscriptionPlan({ eligible: false, permission: granted, hasSubscription: true }),
    "adopt",
  );
  // Adoption must not depend on the permission: the subscription exists, so
  // the reader has already granted it.
  assert.equal(
    subscriptionPlan({ eligible: false, permission: "denied", hasSubscription: true }),
    "adopt",
  );
});

test("an ineligible device with nothing to adopt is unsupported", () => {
  assert.equal(
    subscriptionPlan({ eligible: false, permission: granted, hasSubscription: false }),
    "unsupported",
  );
});

test("eligibility is decided before permission", () => {
  // A device that cannot subscribe must never be sent down the permission
  // path: asking for permission it cannot use is the defect the gate removes.
  assert.equal(
    subscriptionPlan({ eligible: false, permission: "default", hasSubscription: false }),
    "unsupported",
  );
});
