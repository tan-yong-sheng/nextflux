# Web Push and notifications

Two different mechanisms are called "notifications" in this app. They have
different platform and deployment requirements, so they are documented apart.

## 1. In-app system notifications

The app raises a system notification for new articles it discovers during its
own sync. It needs the browser Notification API and nothing else.

- Supported: every browser with the Notification API (Chromium, Firefox,
  Safari).
- Delivery: only while a tab of the app is open and syncing.
- Deployment: none. This works on a Docker deployment.

This is the default behaviour of the "New article notifications" switch, and it
is what a plain desktop browser gets.

## 2. Background push

The server pushes an article notice to the device, so it arrives while the app
is closed. This needs the app's own push backend.

### Client-side platform requirement

Background push is offered only where the app is used away from the tab:

| Environment | Background push |
|---|---|
| Installed PWA (desktop, iOS, Android) | yes |
| Android browser | yes |
| Plain desktop browser | no, in-app notifications only |
| iOS Safari tab (not installed) | no |

The reason is not a browser limitation. Desktop browsers do implement Web
Push, but a desktop reader keeps the tab open, and the in-app notice already
covers that case. Background push pays for itself where the app is not
running, which is where the app gets installed.

The check lives in `src/domain/push/eligibility.js`.

### The gate does not revoke

An ineligible device that already holds a subscription keeps it. A push
subscription belongs to the origin, not to a window: a browser tab shares the
one an installed copy made, so a tab that "cleaned up" on startup would
silently kill the installed app's push. `subscribeToPush()` therefore adopts an
existing subscription instead of returning `unsupported`, which also keeps two
other things correct:

- the sync run stays quiet, so an article is not announced twice (once by the
  server push, once by the local notice in `syncStore`);
- `syncPushHiddenFeeds()` keeps running, so the server's hidden-feed record
  follows the reader instead of going stale.

Adoption re-sends the subscription to `/api/push/subscribe` before trusting it,
after checking that the VAPID key it was made with is still the one this
deployment serves. Both checks matter: the server can have lost the endpoint
(a reset namespace, a redeploy, or an earlier subscribe that failed), and a
key rotation leaves a subscription the push service will reject. A device
that stayed quiet for a push that never arrives is worse than one that shows
the local notice, so either failure falls back to `unsupported` and keeps the
local notice. The stale subscription is left in place: it belongs to the
origin, and the eligible copy sharing it replaces it on its own sync.

An ineligible device with no subscription gets `unsupported` and the in-app
notice, which is the intended state. Every path that answers without a
delivering subscription clears the remembered one, so a subscription revoked
since the last start cannot keep suppressing the local notice.

### Deployment requirement

The push backend is a set of Cloudflare Pages Functions under `functions/`:

- `functions/api/push/vapid-public-key.js`
- `functions/api/push/subscribe.js`
- `functions/api/push/unsubscribe.js`
- `functions/api/push/test.js`
- `functions/api/webhook/miniflux.js`

A **Docker deployment has no push backend**. The Docker image serves the static
build with Caddy and no function runtime, so `/api/push/*` does not exist.

There is no cheap client-side way to ask whether the endpoint exists, so the
settings UI cannot know. It shows the switch and the test button based on the
platform gate alone, and an eligible client on Docker (an installed app or an
Android browser) will see them. Pressing "Send test notification" there reports
that push is unavailable on this deployment, and the sync-driven system
notification keeps working while the app is open. `sendTestPush()` returns
`unavailable` for exactly this case; it is not an error.

### Where a tap lands

The payload carries the URL a tap opens, because the push service has no other
way to name a page. A new-article notice points at the unread list - the URL
is query-only (`?filter=unread&notice=1,2,3`) so the service worker resolves it
against the app's own scope, which also keeps a subpath deployment inside its
own path. `notice=` names the announced entry ids, for the entries the notice
has titles for. `buildNewEntriesNotice` owns that URL (`noticeUrl` in
`functions/lib/notice.js`); the in-app notice builds the same shape in
`src/domain/notifications/newArticleNotice.js`.

`notificationclick` in `src/sw.js` navigates an app window that is already open
and focuses it; focusing alone would leave the reader on whatever page was
showing, which is what a bare `focus()` does. A link that names entries
(`notice=`) always loads: the app reads the pin from the URL and strips it, so
an open window cannot apply a new pin from the address it already shows. Any
other link only navigates when the window is somewhere else, and an identical
URL is only focused. A test notification never navigates an open window - it
focuses it, or opens the app root when nothing is open. A window that refuses
navigation falls back to opening a new one, and a payload URL outside the
worker's scope falls back to the app root.

The app reads the link once per page load
(`src/stores/noticeArticlesStore.js`), drops the `notice` and `filter`
parameters from the URL,
and pins those entries above the list. `pinArticlesAtTop` keeps the page below
them full, so the pin costs no rows. The pin is read through the same feed and
filter rules as the list, so an entry the reader hid or already read never comes
back through the notification, and a notice whose entries have not synced yet
simply pins nothing until the sync writes them.

## Configuration

The push backend needs these Cloudflare secrets and one binding:

| Name | Kind | Purpose |
|---|---|---|
| `VAPID_PRIVATE_KEY` | secret | Signs the push requests |
| `VAPID_PUBLIC_KEY` | secret | Served to the browser by `vapid-public-key.js` |
| `VAPID_SUBJECT` | secret | The VAPID `sub` claim, usually `mailto:` or an HTTPS URL |
| `MINIFLUX_WEBHOOK_SECRET` | secret | Authenticates the Miniflux webhook |
| `MINIFLUX_URL` | secret | Base URL of the Miniflux instance, used to identify the owner |
| `NEXTFLUX_PUSH` | KV namespace | Stores the device subscriptions |

`wrangler.toml` ships the namespace IDs of the deployment this repository
builds. A fork must create its own namespace and put its IDs there, or the
Pages build fails to bind `NEXTFLUX_PUSH`:

```bash
npx wrangler kv namespace create NEXTFLUX_PUSH
npx wrangler kv namespace create NEXTFLUX_PUSH --preview
```

Each command prints the `id` to paste into `wrangler.toml`: the first into
`[[kv_namespaces]].id` and the second into `[[kv_namespaces]].preview_id`,
which is also the `id` of the `[[env.preview.kv_namespaces]]` entry.

The VAPID key pair is generated once, for example:

```bash
npx web-push generate-vapid-keys
```

The Miniflux webhook posts to:

```
POST https://<your-deployment>/api/webhook/miniflux
```

with the shared secret in the `x-miniflux-signature` header. The webhook
signs the raw request body with HMAC-SHA256; `functions/lib/signature.js`
verifies it.

Only the admin user of the Miniflux instance may register a device:
`functions/lib/auth.js` checks the credentials the app already sends against
`/v1/me` and requires `is_admin`. The webhook then fans out to that user's
devices only.

## Verifying a deployment

1. Enable "New article notifications" on an installed app or Android device.
2. Open Settings > General and press "Send test notification".
3. "Sent" means the device reached the push service. It does not prove the
   Miniflux webhook is configured; only a real new article does that.
