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

  const subscriptions = await listSubscriptionsForDelivery(env, auth.user.id);
  if (subscriptions.length === 0) {
    return json({ ok: true, devices: 0, sent: 0, failed: 0 });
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
  const failed = results.filter(({ outcome }) =>
    outcome.startsWith("failed"),
  ).length;
  return json({
    ok: true,
    devices: results.length,
    sent,
    failed,
    pruned: gone.length,
  });
}
