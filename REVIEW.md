# Reviewing Nextflux

What failure looks like in this repo, and what a reviewer should check. This file is
for the fresh-context reviewer; it is not a style guide.

Facts a reviewer needs up front: the user's fork is `tan-yong-sheng/nextflux` (push target);
the original upstream is `electh/nextflux` (read-only). Remote names differ between
checkouts - check the URL, not the alias.

## What this repo is

Nextflux is a React + Vite Progressive Web App that reads a Miniflux RSS server. JavaScript
with JSX (no TypeScript), Tailwind CSS, nanostores for state, Dexie for IndexedDB. It has a
service worker (`src/sw.js` source, built to `dist/sw.js` via `injectManifest`), i18n in four
locales, and OPML import/export.

The Miniflux API client and resource calls live under `src/api/` (`miniflux.js`, `client.js`);
`src/services/*` consumes them. A separate Cloudflare Pages Functions backend lives in
`functions/` - but only on the web-push branches, not on `main`.

## The gate

CI (`.github/workflows/quality.yml`) installs dependencies and then runs three checks on
Node 22:

```
npm ci
npm test        # node --test
npm run lint    # eslint .
npm run build   # vite build
```

A change that does not pass all three checks is not reviewable. Run them and show the output before
pushing; do not claim they pass.

There is a push-time size gate: more than 1000 changed lines or 20 changed files against the
PR base blocks the push unless `PI_PR_SIZE_EXCEPTION` explains why. Stacked PRs trip it because
the count is measured against `main` and includes every lower layer. A justified exception is
not a defect - check the justification, not the number.

## Failure modes seen in this repo

These are real bugs that reached review. Treat each as a pattern to look for.

1. **Base UI parts outside their Root.** A `FieldLabel` / `FieldDescription` rendered outside a
   `Field.Root` ancestor crashes the whole route at runtime with
   `Base UI: FieldRootContext is missing. Field parts must be placed within <Field.Root>.`
   Lint and build both pass. Found in `src/components/Settings/GitHubBackup.jsx` on the
   `feat/github-backup` branch, which is not at `main`. Check any new
   settings row: the label must sit inside the field wrapper, and horizontal checkbox rows use
   `Field orientation="horizontal"` + `FieldContent`.

2. **Awaiting `serviceWorker.ready` unconditionally.** `navigator.serviceWorker.ready` never
   settles when no worker is registered, so every call stalls for the full timeout on builds
   without a worker. The correct shape is: `getRegistration()` first, return `null` if there is
   none, and only race `ready` against a timeout when a registration exists.

3. **Per-device filtering must use the entry's own feed id.** In the push backend,
   `buildNewEntriesNotice` filters on `entry.feed_id`. The webhook payload's `feed.id` is not
   guaranteed to match it, so a feed-level early return silently suppresses visible articles.
   Filter per entry, and keep the webhook feed id out of the decision.

4. **Unvalidated id lists.** `hiddenFeedIds` must accept only integers and digit strings.
   `Number()` coerces `null`, `""` and `false` to `0` and `true` to `1`, which would hide feed 1.
   Do not reintroduce a silent cap that drops ids past a limit.

5. **Push delivery must report its own failure.** When `sent === 0 && failed > 0` the webhook
   returns 502 with `push_delivery_failed` and logs the per-device reason histogram. A silent
   zero-send is a defect.

6. **Secrets and credentials.** Never hardcode a Miniflux URL or API token. Authenticated flows
   read credentials from the environment or the user at run time and stop to ask when they are
   absent. Check that no token or VAPID private key is committed, logged, or
   embedded in a client bundle. (The GitHub token is gone with the GitHub backup; a PR that
   reintroduces one reintroduces this item.)

7. **Locales must stay in sync.** Every new `t("...")` key needs an entry in all four locale
   files (`en-US`, `zh-CN`, `fr-FR`, `tr-TR`) under `src/i18n/locales/`. A missing key renders
   the raw key string to the user.

8. **Do not offer a feature the deployment cannot deliver.** The push backend lives in
   `functions/`, so a Docker deployment has no `/api/push/*` at all. A client that checks only
   `serviceWorker && PushManager && Notification` will offer a toggle that leads to a 404, and
   the reader is the one who finds out. The gate must cover both the platform
   (`src/domain/push/eligibility.js`: installed app or Android) and the deployment
   (a reachable push backend). Same shape as a "Sign in with Google" button on a build with no
   OAuth client: the UI has to know what the server can answer.

## Process failures seen in this repo

These are not code defects. They are the reason the merge gate exists, and they are the
failures a reviewer is most likely to wave through because the diff itself looks fine.

1. **The largest diff in the repo's history merged with its review findings open.** PR #7
   (`feat: back up Miniflux subscriptions to a GitHub repository`) was +2414/-0 across 21
   files - over the 1000-line and 20-file size gate - and carried 64 review comments, 18 of
   which were left unresolved. The fixes landed afterwards in PR #14
   (+347/-31), but the GitHub threads were never marked resolved at the time. On 2026-11-29
   all 18 were dispositioned: 13 were already fixed by PR #14 and the other 5 were fixed by
   PR #18 (`fix: correct GitHub backup docs and add missing i18n plural forms`) and PR #19 -
   three `docs/github-backup.md`
   statements (branch creation and the `branchMissing` rejection of a missing branch in a
   non-empty repository, restore `sha={branch}`, the 403 row) and missing `_one`/`_other`
   plural forms in the `en-US`/`fr-FR` locales, which rendered "1 feeds" / "1 abonnements".
   A GraphQL sweep of every merged PR on 2026-11-30 found no unresolved, non-outdated review
   thread. Consequence for reviewers:
   an "unresolved threads" count on a merged PR overstates the live defect count at the
   moment it is read, because fixes can land without the thread being closed. Before
   treating a thread as unfixed, check whether a follow-up PR already landed the change, then
   resolve the thread. Do not re-fix what #14 already fixed. The feature these findings were
   about was removed wholesale afterwards, so the code is gone; the review discipline
   (disposition every thread, write down which PR fixed it) is the part that carries over.

2. **Three of the eleven PRs merged by 2026-11-27 exceeded the size gate.** PR #3 (+1199/-68, 20 files),
   PR #7 (+2414/-0, 21 files) and PR #13 (+1007/-19, 14 files) all passed 1000 changed lines.
   Only PR #7 also exceeded the 20-file limit. A large diff is not automatically wrong, but it
   is the diff where a fresh-context reviewer stops reading - so it is the diff that most needs
   a written justification and a split.

3. **Ten PRs merged in one 2-hour burst.** On 2026-11-27, PRs #2, #3, #4, #7, #8, #9, #11,
   #12, #13 and #14 merged between 15:47 and 17:53 UTC. Each one was reviewed by bots
   (coderabbitai, cubic-dev-ai, greptile-apps) and passed `verify` + Cloudflare Pages, but no
   human read the combined result before it landed. The burst is how a security fix (#13) and
   the feature it fixes (#3, #4) can land in the same burst with nobody checking they agree.

4. **Every PR in this history was authored by `tan-yong-sheng`.** All 21 merged PRs (as of
   2026-11-30) and the one closed prototype (#6) carry the owner's own GitHub identity; nothing in the repo shows
   whether the author is a person or an agent. There is no external contributor and no
   dependabot merge in this repo's history. Either way the consequence is the same: unreviewed
   self-merged output is unverified until a second reviewer checks it. Do not accept "the
   author says it works" as evidence.

5. **Verification claims were not reproducible from the checkout.** `node_modules` in a long-
   lived working copy goes stale. A stale copy produced 9 bogus `ERR_MODULE_NOT_FOUND` test
   failures for packages that `package.json` does declare (`jsdom`, `nanostores`,
   `@nanostores/persistent`, `@block65/webcrypto-web-push`), while a fresh `npm ci` on the same
   commit passed 281/281. A test run against a stale install is not evidence in either
   direction. Always `npm ci` before reporting test health.

## Reviewer checklist

- Does `npm test`, `npm run lint`, and `npm run build` actually run, with output shown?
- Was that output produced after a fresh `npm ci`, in a clean checkout? A stale
  `node_modules` gives false failures and false passes.
- Does the diff exceed the size gate (1000 changed lines or 20 changed files)? If so, is there
  a written justification, and could it be split into independently reviewable PRs?
- Are there unresolved, non-outdated review threads on the base PR? Each one is either fixed in
  this diff or answered with a reason; "the bot commented" is not a resolution.
- Does the diff weaken a check it is subject to, or merge a security fix and the feature it
  fixes without anyone checking they agree? Both are blockers.
- Does the diff touch auth, token storage, the service worker, IndexedDB, or the `functions/`
  backend? Those are high risk: require tests plus an integration check, not just unit tests.
- Does any new UI have a screenshot or a scripted browser check? A UI change with no visual
  evidence is not verified.
- Does the change weaken a check it is subject to (tests, lint config, CI workflow)? That is a
  blocker, not a nit.
- Are remotes respected? Push only to the user's fork `tan-yong-sheng/nextflux`; never push to
  `electh/nextflux`. Match by remote URL, not local alias - this checkout may call the fork
  `upstream` while another calls it `origin`.
