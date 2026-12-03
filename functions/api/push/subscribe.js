import { json, readJson } from "../../lib/http.js";
import { requireMinifluxUser } from "../../lib/auth.js";
import {
  normalizeHiddenFeedIds,
  normalizeSubscription,
  saveSubscription,
} from "../../lib/subscriptions.js";

export async function onRequestPost({ request, env }) {
  const auth = await requireMinifluxUser(request, env);
  if (!auth.ok) return json({ error: auth.error }, { status: auth.status });

  const body = await readJson(request);
  const subscription = normalizeSubscription(body);
  if (!subscription) return json({ error: "invalid_subscription" }, { status: 400 });

  await saveSubscription(
    env,
    auth.user.id,
    subscription,
    normalizeHiddenFeedIds(body.hiddenFeedIds),
    // Left undefined when the device could not build a profile, so the server
    // keeps the copy it already has rather than wiping it.
    body.profile,
    // Optional: older clients send no stamp, and their write is applied as-is.
    typeof body.updatedAt === "number" ? body.updatedAt : undefined,
  );

  return json({ ok: true });
}
