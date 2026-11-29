import assert from "node:assert/strict";
import { test } from "node:test";
import { generateKeyPairSync, createECDH, createHmac, createDecipheriv, hkdfSync } from "node:crypto";
import { Buffer } from "node:buffer";
import {
  onRequestPost,
  TEST_NOTICE,
} from "../../functions/api/push/test.js";
import {
  listSubscriptionsForDelivery,
  saveSubscription,
} from "../../functions/lib/subscriptions.js";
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
const authSecret = Buffer.alloc(16, 4).toString("base64url");
const makeEnv = () => ({
  ...createPushEnv(),
  VAPID_PUBLIC_KEY: vapid.publicKey,
  VAPID_PRIVATE_KEY: vapid.privateKey,
  VAPID_SUBJECT: "mailto:test@example.com",
});

const subscription = {
  endpoint: "https://fcm.googleapis.com/fcm/send/abc123",
  expirationTime: null,
  keys: {
    p256dh: client.publicKey,
    auth: authSecret,
  },
};

const postTest = (headers = { "x-auth-token": "secret" }, endpoint = null) =>
  new Request("https://pages.example.com/api/push/test", {
    method: "POST",
    headers,
    body: JSON.stringify(endpoint ? { endpoint } : {}),
  });

// Route the Miniflux admin call through the fake and everything else to the
// push-service handler the test supplies.
const withDelivery = (deliver, run) =>
  withFetch(async (input, init) => {
    const url = String(input);
    if (url.includes("reader.example.com")) return asAdminResponse();
    return deliver(url, init);
  }, run);

// RFC 8291 + RFC 8188: decrypt the aes128gcm body the endpoint posted so the
// test proves the fixed notice, not just that a push went out.
const hkdfExpand = (prk, info, length) => {
  const chunks = [];
  let previous = Buffer.alloc(0);
  for (let counter = 1; Buffer.concat(chunks).length < length; counter += 1) {
    previous = createHmac("sha256", prk)
      .update(Buffer.concat([previous, info, Buffer.from([counter])]))
      .digest();
    chunks.push(previous);
  }
  return Buffer.concat(chunks).subarray(0, length);
};

const decryptPayload = (body) => {
  const bytes = Buffer.from(body);
  const salt = bytes.subarray(0, 16);
  const keyIdLength = bytes[20];
  const ephemeralKey = bytes.subarray(21, 21 + keyIdLength);
  const ciphertext = bytes.subarray(21 + keyIdLength);

  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(Buffer.from(client.privateKey, "base64url"));
  const ecdhSecret = ecdh.computeSecret(ephemeralKey);
  // HKDF-Extract with the auth secret as the salt key.
  const prk = createHmac("sha256", Buffer.from(authSecret, "base64url"))
    .update(ecdhSecret)
    .digest();
  const info = Buffer.concat([
    Buffer.from("WebPush: info\0"),
    Buffer.from(client.publicKey, "base64url"),
    ephemeralKey,
  ]);
  const ikm = hkdfExpand(prk, info, 32);

  const cek = Buffer.from(
    hkdfSync(
      "sha256",
      ikm,
      salt,
      Buffer.from("Content-Encoding: aes128gcm\0"),
      16,
    ),
  );
  const nonce = Buffer.from(
    hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12),
  );
  const authTag = ciphertext.subarray(ciphertext.length - 16);
  const data = ciphertext.subarray(0, ciphertext.length - 16);
  const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
  decipher.setAuthTag(authTag);
  const plain = Buffer.concat([decipher.update(data), decipher.final()]);
  // aes128gcm padding is a 0x02 delimiter followed by zero octets.
  let end = plain.length - 1;
  while (end > 0 && plain[end] === 0) end -= 1;
  assert.equal(plain[end], 2, "aes128gcm padding delimiter missing");
  return JSON.parse(plain.subarray(0, end).toString("utf8"));
};

test("test push requires an authenticated instance admin", async () => {
  await withFetch(asAdminResponse, async () => {
    const response = await onRequestPost({
      request: postTest({}),
      env: makeEnv(),
    });
    assert.equal(response.status, 401);
  });
});

test("test push reports zero devices when nothing is subscribed", async () => {
  const env = makeEnv();
  const response = await withDelivery(
    async () => new Response(null, { status: 201 }),
    () => onRequestPost({ request: postTest(), env }),
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true,
    devices: 0,
    sent: 0,
    failed: 0,
    pruned: 0,
    delivered: null,
  });
});

test("test push sends the fixed notice through the push pipeline", async () => {
  const env = makeEnv();
  assert.equal(TEST_NOTICE.test, true);
  await saveSubscription(env, 1, subscription);
  const pushes = [];
  const response = await withDelivery(
    async (url, init) => {
      pushes.push(init);
      return new Response(null, { status: 201 });
    },
    () => onRequestPost({ request: postTest(undefined, subscription.endpoint), env }),
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true,
    devices: 1,
    sent: 1,
    failed: 0,
    pruned: 0,
    delivered: true,
  });
  assert.equal(pushes.length, 1);
  assert.equal(pushes[0].headers.authorization.startsWith("vapid t="), true);
  assert.deepEqual(decryptPayload(pushes[0].body), TEST_NOTICE);
});

test("test push reports partial delivery while preserving this device status", async () => {
  const env = makeEnv();
  const otherKey = jwkKey();
  await saveSubscription(env, 1, subscription);
  await saveSubscription(env, 1, {
    endpoint: "https://fcm.googleapis.com/fcm/send/other",
    expirationTime: null,
    keys: { p256dh: otherKey.publicKey, auth: authSecret },
  });
  const response = await withDelivery(
    async (url) =>
      new Response(null, {
        status: String(url).includes("abc123") ? 201 : 500,
      }),
    () => onRequestPost({ request: postTest(undefined, subscription.endpoint), env }),
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true,
    devices: 2,
    sent: 1,
    failed: 1,
    pruned: 0,
    delivered: true,
  });
});

test("test push logs failure reasons and returns 502 when every delivery fails", async () => {
  const env = makeEnv();
  await saveSubscription(env, 1, subscription);
  const logged = [];
  const originalError = console.error;
  console.error = (...args) => logged.push(args);
  let response;
  try {
    response = await withDelivery(
      async () => new Response(null, { status: 503 }),
      () => onRequestPost({ request: postTest(undefined, subscription.endpoint), env }),
    );
  } finally {
    console.error = originalError;
  }
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), {
    ok: false,
    error: "push_delivery_failed",
    devices: 1,
    sent: 0,
    failed: 1,
    pruned: 0,
    delivered: false,
  });
  assert.deepEqual(logged, [[
    "web_push_test_delivery_failed",
    { userId: 1, sent: 0, failed: 1, reasons: { "failed:503": 1 }, pruned: 0 },
  ]]);
});

test("test push prunes subscriptions the push service reports gone", async () => {
  const env = makeEnv();
  await saveSubscription(env, 1, subscription);
  const response = await withDelivery(
    async () => new Response(null, { status: 410 }),
    () => onRequestPost({ request: postTest(undefined, subscription.endpoint), env }),
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true,
    devices: 1,
    sent: 0,
    failed: 0,
    pruned: 1,
    delivered: false,
  });
  // The 410 pruned the stored subscription, not just the reported counter.
  assert.deepEqual(await listSubscriptionsForDelivery(env, 1), []);
});
