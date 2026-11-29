# GitHub backup

Versioned backup of a Miniflux account's subscriptions to a GitHub repository. The repo is
dumb storage: no GitHub Action, no live sync, no server.

## Why not miniflux-sync

`revett/miniflux-sync` is a deprecated Go CLI that reconciles the *remote* Miniflux state
against a YAML file and **deletes every feed not present in that file**
(`diff/diff.go`, `DeleteFeed`). It is one-way, destructive, and needs a Miniflux API key in
GitHub. This feature is the opposite: one-way from Miniflux to the repo, and restore is
additive.

## Semantics

- **Backup** always reads `GET /v1/export` from Miniflux and writes the returned OPML. It
  never uses the local Dexie cache, so every device produces the same backup.
- **Restore** posts that OPML to `POST /v1/import`. Miniflux skips feed URLs that already
  exist, creates missing categories, and never deletes anything
  (`internal/reader/opml/handler.go`). Restore is a merge, not a rollback.
- **Versions** are git commits. Restore any commit, not only the latest.

## Repository layout

One repo may hold every account:

```
nextflux/
  <account-key>/
    meta.json
    subscriptions.opml
```

- `account-key`: first 12 chars of `base64url(sha256(account.id))`, where `account.id` is
  `accountId(auth)` in `src/domain/auth/accounts.js` — a JSON pair of the normalized
  server URL and the user id. Stable, filesystem-safe, and does not leak the server URL.
- `meta.json`: `{ version: 1, host, username, userId, exportedAt, feedCount, app }`.
  `host` is the hostname of the Miniflux server only, never the full URL. No tokens, no
  Miniflux credentials.

## Backup flow

1. `GET /v1/export` (existing `exportOPML()` in `src/api/resources/feeds.js`).
2. `GET /repos/{owner}/{repo}/contents/{path}?ref={branch}` → current blob `sha`, or 404.
3. Skip the commit when the content is byte-identical.
4. Write the OPML and `meta.json` in **one commit** through the git database API
   (`POST /git/trees` → `POST /git/commits` → `PATCH /git/refs/heads/{branch}`, or
   `POST /git/refs` for a brand-new, empty repository), with a
   message such as `backup: example.com user 2026-11-23 (142 feeds)`. The contents API
   creates one commit per file, which would double the history of every backup.
   A configured branch that is missing from a repository that already has commits is a
   configuration error, not a first backup: the request is rejected with `branchMissing`
   rather than starting an unrelated history.
5. On a failed ref update (409 or 422, the branch head moved), build the commit again on
   top of the current head and retry once; on a second failure, report and stop.

## Restore flow

1. `GET /repos/{owner}/{repo}/commits?path={path}&per_page=20&sha={branch}`.
2. `GET /repos/{owner}/{repo}/contents/{path}?ref={commitSha}` → base64 → OPML text.
3. Parse the OPML (the `outline` walk in `src/domain/github/opml.js`); collect
   `outline[xmlUrl]` and its category.
4. `GET /v1/feeds` → compare URLs.
5. Preview: `N added`, `M already present`. There are no removals by design.
6. `POST /v1/import` with the OPML body, then trigger a feed sync. The restore reuses the
   file and the diff that the preview already read, so it does not fetch them twice.

## Configuration and multi-account

Stored per account (keyed by `account.id`), not globally:

| Field | Default |
|---|---|
| `repo` (`owner/name`) | — |
| `branch` | `main` |
| `pathPrefix` | `nextflux` |
| `token` | — |

One PAT per account is allowed, so accounts can use different repos. Restore only ever
touches the active account's Miniflux server.

## Security

- Use a **fine-grained PAT**: `Contents: Read and write`, `Metadata: Read`, selected repo
  only. The access check (`GET /repos/{owner}/{repo}`) runs before a backup and rejects a
  token without `permissions.push`; the "Back up now" button stays disabled after such a
  check until the repository or the token changes.
- The stored token is removed when the account is deleted (`cleanupAccountData`).
- The token is kept in memory for the session by default. Persisting it to
  `localStorage` requires the explicit "remember token" checkbox; anything stored
  there can be read by any script running on the page.
- Never write the token, Miniflux URL, or credentials to the repo. The GitHub
  configuration lives in its own per-account storage key
  (`accountStorageKey(account, "githubBackup:v1")`), outside the Nextflux settings
  backup, so the settings backup cannot export the token.
- Recommend a private repo: an OPML file reveals reading interests.

## When backups run

- **Manual** always available (the "Back up now" button).
- **Automatic backup is not implemented in the first version.** The plan is a debounced
  30 s after a feed is added, removed, or OPML is imported, plus a run on app start when
  the last backup is older than 24 h. It would only run while the app is open; nothing
  runs when Nextflux is closed.

## UI

Settings → Backup, new "GitHub backup" section: repo, branch, path, token, *Test*,
*Back up now*, *Restore…*, and a "remember token" checkbox. Restore opens a commit list
(date, message, feed count) → preview → confirm. Show the resulting commit link on success.

## Failure handling

| Status | Meaning | Action |
|---|---|---|
| 401 | bad or expired token | ask to re-enter |
| 403 | missing scope or rate limit | show a permission/rate-limit message and offer retry; the API does not name the missing scope |
| 404 | repo, branch, or path missing | verify repo/branch; create the path on first backup. A missing branch in a non-empty repository is rejected as `branchMissing`; a branch is created only for an empty repository |
| 409 / 422 | branch head moved since the read | rebuild the commit on the current head, retry once |
| offline | network error | toast, retry on next trigger |

A failed backup never blocks feed operations.

## Out of scope

- Deleting feeds on restore. Deleting a feed destroys its article history.
- GitHub OAuth or a GitHub App. The OAuth web flow needs a client secret, which cannot
  live in a static SPA; a fine-grained PAT is the only viable client-side credential.
- A server-side cron or GitHub Action.
- YAML / feeds-as-code. OPML is richer and already supported by Miniflux.
- Article archiving (see below).

## Article archiving: why not in GitHub

Miniflux permanently deletes entries on a schedule: `CLEANUP_ARCHIVE_READ_DAYS` defaults
to 60, `CLEANUP_ARCHIVE_UNREAD_DAYS` to 180, `CLEANUP_FREQUENCY_HOURS` to 24, and `-1`
disables each. Bookmarked or shared entries are never archived — starring is the built-in
keep-forever mechanism. Archiving deletes both the row and its content and leaves a
tombstone, so the API cannot return a purged entry later.

Storing article links in GitHub does not solve that:

1. **It does not preserve the article.** The content is what was deleted; a URL is only a
   bookmark, and links rot or change.
2. **Volume.** A few hundred feeds produce roughly 10³ entries per day. Daily commits grow
   git history forever; GitHub repos are soft-limited to about 1 GB and files to 100 MB.
   Git is not an append-only data store.
3. **Rate limits and noise.** Thousands of per-article commits would exhaust the 5000
   requests/hour token budget and make the repo unreadable.
4. **Copyright.** Storing full text redistributes publisher content.
5. **Redundant.** Nextflux already keeps cached entries after the server purges them
   (`docs/synchronization.md`), and Miniflux keeps starred entries indefinitely.

Better answers, in order: set the cleanup days to `-1`; star what matters; run a scheduled
`pg_dump` (or restic/Borg) to R2/S3 for full disaster recovery. If a portable article
export is ever wanted, write compressed JSONL to object storage from the server, not to
git.

## Testing

- Unit: account key derivation, OPML parsing, added/present diff, GitHub client against a
  mocked `fetch` (missing path → create, ref conflict → retry, base64 round-trip,
  identical content → no commit, one commit for both files).
- Manual: one private repo, backup, verify the commit, restore an older commit into a
  disposable Miniflux account.

## Open decisions

1. Token persistence: session-only unless "remember" is checked (proposed).
2. Automatic backup: opt-in, default off (proposed).
3. Settings backup must exclude the token fields (required).