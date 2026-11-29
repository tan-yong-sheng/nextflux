import { json } from "../../lib/http.js";
import { requireMinifluxUser } from "../../lib/auth.js";
import { deliverPush } from "../../lib/push.js";
import {
  listSubscriptionsForDelivery,
  pruneSubscriptions,
} from "../../lib/subscriptions.js";

// A fixed payload exercises the whole delivery path — subscription lookup,
// VAPID signing, the push service — without needing a real article. The
// service worker renders it as a localized "test" notice, not new articles.
export const TEST_NOTICE = { count: 1, titles: [], url: "/", test: true };

export async function onRequestPost({ request, env }) {
  const auth = await requireMinifluxUser(request, env);
  if (!auth.ok) return json({ error: auth.error }, { status: auth.status });

  // The caller names its own subscription so the result can say whether *this*
  // device was reached; a delivery to another phone proves nothing here.
  const body = await request.json().catch(() => null);
  const endpoint = typeof body?.endpoint === "string" ? body.endpoint : null;

  const subscriptions = await listSubscriptionsForDelivery(env, auth.user.id);
  if (subscriptions.length === 0) {
    return json({ ok: true, devices: 0, sent: 0, failed: 0, pruned: 0, delivered: null });
  }

  const results = await Promise.all(
    subscriptions.map(async (subscription) => ({
      endpoint: subscription.endpoint,
      outcome: await deliverPush(env, subscription, TEST_NOTICE),
    })),
  );

  const gone = results
    .filter(({ outcome }) => outcome === "gone")
    .map(({ endpoint }) => endpoint);
  if (gone.length) await pruneSubscriptions(env, auth.user.id, gone);

  const sent = results.filter(({ outcome }) => outcome === "sent").length;
  const failures = results.filter(({ outcome }) => outcome.startsWith("failed"));
  const failed = failures.length;
  if (failed > 0) {
    const reasons = {};
    for (const { outcome } of failures) {
      reasons[outcome] = (reasons[outcome] ?? 0) + 1;
    }
    console.error("web_push_test_delivery_failed", {
      userId: auth.user.id,
      sent,
      failed,
      reasons,
      pruned: gone.length,
    });
  }
  // null means this device has no subscription on the server, so the caller
  // reports that instead of claiming a delivery it cannot see.
  const own = endpoint
    ? results.find((result) => result.endpoint === endpoint)
    : null;
  const delivered = own ? own.outcome === "sent" : null;
  if (sent === 0 && failed > 0) {
    return json(
      {
        ok: false,
        error: "push_delivery_failed",
        devices: results.length,
        sent,
        failed,
        pruned: gone.length,
        delivered,
      },
      { status: 502 },
    );
  }

  return json({
    ok: true,
    devices: results.length,
    sent,
    failed,
    pruned: gone.length,
    delivered,
  });
}
