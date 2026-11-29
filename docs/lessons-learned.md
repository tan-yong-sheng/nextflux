# Lessons learned from this repo's automated merges

This is the record of what the merge gate in `REVIEW.md` was built to stop, written from the
actual PR history. Every claim here is traceable to a merged or closed PR in
`tan-yong-sheng/nextflux`.

## How this repo's PRs are produced

All 11 merged PRs (and the one closed prototype) were authored by `tan-yong-sheng` - the
repository owner's own account, in a workflow the owner describes as fully automated. There
is no external contributor and no dependabot merge in the history. Two consequences:

- The threat model is not a hostile submitter. It is **unreviewed agent output that the
  author also merges**.
- A contributor blacklist has nothing to list. There is only one author, and they are the
  owner. The control that matters is the merge gate, not a blocklist.

## Which PRs should not have merged as they did

These are the merges that a human reading the diff could not have caught, because the
problem was the process, not the code.

| PR | Size | What went wrong | Cost of the fix |
|----|------|-----------------|-----------------|
| #7 `feat: back up Miniflux subscriptions to a GitHub repository` | +2414/-0, 21 files | Over both size gates (1000 lines, 20 files) and merged with 64 review comments, 18 still unresolved | PR #14 re-landed the fixes (+347/-31) 44 minutes later |
| #3 `feat: Web Push backend for Cloudflare Pages Functions` | +1199/-68, 20 files | Over the line gate, merged before the client half (#4) it must agree with | Cross-half consistency was never checked by anyone |
| #13 `fix: sanitize feed HTML, sandbox iframes, and add CSP headers` | +1007/-19, 14 files | Over the line gate; a security fix merged with no human reading the result | n/a - but the gap was real |
| #2 `feat: add opt-in system notifications for new articles` | +454/-12, 19 files | 1 unresolved review thread still open: cubic P2 on `src/stores/syncStore.js:75` - `pendingNoticeArticles` snapshots `status` at sync time, so a retried notice can announce an article the user already read | Still live on the `main` branch of `tan-yong-sheng/nextflux`; no fix landed |

Three patterns, in order of how often they bit:

1. **The size gate was crossed three times, and the one that crossed it twice (lines *and*
   files) is exactly the one whose review comments were left open.** The gate exists to
   force a split; a split is also what makes a review possible.
2. **A security fix and the feature it fixes merged in the same 2-hour burst** (#13 at
   16:01, #3 at 16:12, #4 at 17:15 - 74 minutes apart). No one checked that the CSP and the
   push backend agreed.
3. **Findings were fixed in a later PR but the threads were never resolved**, so the repo now
   reports 18 open review threads on a merged PR. A check on 2026-11-29 found 14 already
   fixed by #14 and the last 5 (three `docs/github-backup.md` statements and missing
   `_one`/`_other` plural forms in `en-US`/`fr-FR`) fixed by PR #18 and this PR - documentation
   defects plus user-facing string defects: the locale forms rendered "1 feeds" / "1 abonnements", and
   PR #18 also touched `src/components/Settings/GitHubBackup.jsx` for the count option.
   PR #14's own body claims all 19 threads
   were resolved; the API disagrees. Treat an open thread on a merged PR as a pointer, not as
   a live defect - verify first.

## Which verification was insufficient

- **CI was green and the diff was still too large to review.** `verify` (npm ci, test, lint,
  build) passed on every one of these PRs. It is a necessary gate, not a sufficient one. It
  cannot see a 2414-line diff.
- **Bot review is volume, not judgment.** coderabbitai, cubic-dev-ai and greptile-apps left
  64 comments on #7, 77 on #3, 52 on #4, 51 on #2 and #13. Every one was "Minor". A comment
  count is not a review; it is a work queue that nobody worked.
- **A stale `node_modules` produced false failures.** In a long-lived working copy, 9 test
  files failed with `ERR_MODULE_NOT_FOUND` for `jsdom`, `nanostores`, `@nanostores/persistent`
  and `@block65/webcrypto-web-push` - all declared in `package.json`. A fresh `npm ci` on the
  same commit passed 281/281 with clean lint and a successful build. Conversely, a green
  run against a stale install is equally worthless. **`npm ci` first, then judge.**
- **Unit tests did not cover the failure the reviewers were pointing at.** #7's large-file
  OPML path passed the whole suite while being wrong, and #2's notification queue shipped a
  stale-status defect the suite never exercised.

## Rules that follow

These are the rules the history argues for. They are deliberately few.

1. **Never merge a PR that crosses the size gate without splitting it.** The gate is
   1000 changed lines or 20 changed files; the push-time escape is `PI_PR_SIZE_EXCEPTION`
   with a written justification, matching `REVIEW.md`. Crossing it - even with the
   exception - still means a reviewer reads the diff file by file before merge.
2. **Do not merge a feature half and its partner half in the same window.** If #3 and #4
   must ship together, ship them as one PR or wait for a human to read both.
3. **Resolve the review thread, or record why not.** A merged PR with open threads makes the
   next agent re-fix shipped code. This is the single cheapest fix in this document.
4. **Before reporting test health, run `npm ci`.** Then report the numbers: tests passed
   out of total, plus lint and build output.
5. **A green CI run on a large diff is not verification.** It is a filter. Verification of
   behaviour is the verify-nextflux skill's Tier 2 browser pass, and for `functions/` it is
   an integration check.
6. **Review the author, not just the diff.** Whether the author is a person or an agent,
   "the author says it works" is not evidence; the output shown in the transcript is.

## What this repo did right

Worth keeping, so a future cleanup does not remove it:

- `REVIEW.md` records real failure modes with the exact error text, so a fresh-context
  reviewer can pattern-match instead of rediscovering.
- The `.agents/skills/verify-nextflux` skill defines a credential-free Tier 1 gate and a
  credentialed Tier 2 browser pass, and states plainly that secrets must never be invented.
- PR #14 is the model to copy: it takes the review findings from #7 and lands them as a
  focused diff with a written account of what changed and why.
- The secret-hygiene rules are real: no Miniflux token, VAPID key or GitHub token is
  committed, logged, or embedded in the client bundle.

## Tooling notes that cost time

- `gh pr create` in this repo has refused with "you must first push the current branch"
  even after the push succeeded. Pass `--head <branch> --base main` explicitly.
- `git add -A` is refused by a harness guardrail here. Add the paths you mean:
  `git add REVIEW.md docs/lessons-learned.md`.
- `npm run lint` can resolve a global ESLint 6.4.0 on a fresh checkout and then exit 2
  with "ESLint couldn't find a configuration file". The project's ESLint is v9; run
  `node node_modules/eslint/bin/eslint.js .` and report that number.
- A test run against a stale `node_modules` reports failures that do not exist. Run
  `npm ci` first, then report the counts.
