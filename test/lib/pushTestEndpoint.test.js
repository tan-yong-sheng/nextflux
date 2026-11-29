import assert from "node:assert/strict";
import { test } from "node:test";
import { generateKeyPairSync } from "node:crypto";
import { Buffer } from "node:buffer";
import {
  onRequestPost,
  TEST_NOTICE,
} from "../../functions/api/push/test.js";
import { saveSubscription } from "../../functions/lib/subscriptions.js";
import {
  createPushEnv,
  withFetch,
  asAdminResponse,
} from "./pushTestHelpers.js";

// Real P-256 keys are required: web-push encrypts the payload and WebCrypto
// verifies that points are on the curve, unlike the fake subscribe fixtures.
const jwkKey = () => {
  const { privateKey } = generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });
  const jwk = privateKey.export({ format: "jwk" });
  const point = (coordinate) => Buffer.from(coordinate, "base64url");
  return {
    publicKey: Buffer.concat([Buffer.from([4]), point(jwk.x), point(jwk.y)]).toString(
      "base64url",
    ),
    privateKey: jwk.d,
  };
};

const client = jwkKey();
const vapid = jwkKey();
const env = {
  ...createPushEnv(),
  VAPID_PUBLIC_KEY: vapid.publicKey,
  VAPID_PRIVATE_KEY: vapid.privateKey,
  VAPID_SUBJECT: "mailto:test@example.com",
};

const subscription = {
  endpoint: "https://fcm.googleapis.com/fcm/send/abc123",
  expirationTime: null,
  keys: {
    p256dh: client.publicKey,
    auth: Buffer.alloc(16, 4).toString("base64url"),
  },
};

const postTest = (headers = { "x-auth-token": "secret" }) =>
  new Request("https://pages.example.com/api/push/test", {
    method: "POST",
    headers,
  });

const deliveryFetch = (status) =>
  withFetch(
    async (input) => {
      const url = String(input);
      if (url.includes("reader.example.com")) return asAdminResponse();
      return new Response(null, { status });
    },
    () => onRequestPost({ request: postTest(), env }),
  );

test("test push requires an authenticated instance admin", async () => {
  await withFetch(asAdminResponse, async () => {
    const response = await onRequestPost({
      request: postTest({}),
      env,
    });
    assert.equal(response.status, 401);
  });
});

test("test push reports zero devices when nothing is subscribed", async () => {
  const response = await deliveryFetch(201);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true,
    devices: 0,
    sent: 0,
    failed: 0,
  });
});

test("test push sends the fixed notice through the push pipeline", async () => {
  assert.equal(TEST_NOTICE.test, true);
  await saveSubscription(env, 1, subscription);
  const pushes = [];
  await withFetch(async (input, init) => {
    const url = String(input);
    if (url.includes("reader.example.com")) return asAdminResponse();
    pushes.push(init);
    return new Response(null, { status: 201 });
  }, async () => {
    const response = await onRequestPost({ request: postTest(), env });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      ok: true,
      devices: 1,
      sent: 1,
      failed: 0,
      pruned: 0,
    });
  });
  assert.equal(pushes.length, 1);
  assert.equal(pushes[0].headers.authorization.startsWith("vapid t="), true);
});

test("test push prunes subscriptions the push service reports gone", async () => {
  await saveSubscription(env, 1, subscription);
  const response = await deliveryFetch(410);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true,
    devices: 1,
    sent: 0,
    failed: 0,
    pruned: 1,
  });
});
