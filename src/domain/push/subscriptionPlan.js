/**
 * What to do when the app asks to subscribe this device.
 *
 * Pure so the ordering is testable: the decision happens before any
 * subscription work, and the caller cannot accidentally fetch a key or
 * subscribe before asking.
 *
 * - `subscribe`: the device may create a subscription and it has permission.
 * - `denied`: the device may subscribe, but the reader has not granted it.
 * - `adopt`: the device may not create a subscription, but already holds one.
 *   A subscription belongs to the origin, not to a window, so a browser tab
 *   shares the one an installed copy made. Adopting keeps the server push and
 *   the local sync notice from both firing for the same article.
 * - `unsupported`: nothing to create and nothing to adopt.
 */
export function subscriptionPlan({ eligible, permission, hasSubscription }) {
  if (!eligible) return hasSubscription ? "adopt" : "unsupported";
  if (permission !== "granted") return "denied";
  return "subscribe";
}
