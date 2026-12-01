# Submitter policy

Who may open a pull request against `tan-yong-sheng/nextflux`, and what happens to a
submission that does not meet the bar.

## Current state: no external submitters

Every PR in this repository's history as of 2026-11-30 (21 merged, 1 closed, 0 open) was
authored by `tan-yong-sheng` - the owner's own account, in a workflow the owner describes as
fully automated. There are no external contributors, and issues are disabled on this
repository.

There is therefore **no one to blacklist today**. A blacklist with entries in it would be
fiction, and a fiction in a policy file is worse than no policy: the next agent reads it as
evidence that a screening mechanism exists and working.

The control that this repo actually needs is the merge gate in `REVIEW.md` and the CI
`verify` workflow. `docs/lessons-learned.md` records what that gate missed.

## Blocklist

| Submitter | First seen | Reason | Status |
|-----------|------------|--------|--------|
| _(none)_ | | | |

The table is intentionally empty. Entries are added only when a submission actually
arrives from outside the owner's account.

## Rules for adding an entry

1. **One entry per account**, named by GitHub login, with the PR number that triggered it
   and one sentence of evidence.
2. **Only for conduct, never for disagreement.** A wrong patch, an unmerged PR, or a
   disagreeing review is not a blacklist entry. Wrong patches get a review comment.
3. **The bar is repeat and demonstrated.** One sloppy PR is a review comment. Two, from the
   same account, after a clear request to split the diff or show the test output, is a
   blocklist entry.
4. **Every entry is reviewable.** State what the submitter did, so a future agent can tell
   whether the entry still applies. An entry that cannot be checked against a PR number
   should be removed.
5. **The owner can override.** `tan-yong-sheng` is never blocked.

## What to do instead of blocking

In order of preference:

1. Ask for a smaller diff and the test output. Most low-quality submissions are
   unreviewable size, not bad intent.
2. Ask for the verification the repo's own skill defines (`.agents/skills/verify-nextflux`):
   `npm ci`, `npm test`, `npm run lint`, `npm run build`, plus a browser pass for UI.
3. Close the PR with a reason naming what was missing.
4. Block only after 2 and 3 have already failed.

## Out of scope

This file does not restrict pushes to the repository. It covers pull requests only.
Remotes: push to `tan-yong-sheng/nextflux`; `electh/nextflux` is read-only upstream.

## Note on the blocklist

The blocklist is empty, and that is the correct state rather than a gap. A GraphQL sweep
of every merged PR showed all 21 were authored by `tan-yong-sheng`, the owner's own
account, which runs the automated review bots. There was never a third-party
contribution to judge, so there is no one to block. If a first outside contributor
appears, that PR is reviewed under these rules like any other; the blocklist stays
empty until a submitter's conduct meets the criteria above, which needs the ask, the
close and the reason to have happened first.
