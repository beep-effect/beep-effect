# Execution friction

## 2026-12-21 — stale lane and unavailable CLI before install

P0 started from an older assigned worktree without node_modules. `bun run beep
session open` failed with `Cannot find module '@beep/utils'`. Updating to the
required base initially refused because pre-existing agent-wiring edits
intersected main. A private binary diff and byte-for-byte file backup preserved
those edits while the lane fast-forwarded; the interrupted server run required
restoring the preserved files afterwards. No stash was changed. Preparing
assigned lanes at the admitted base with installed dependencies would avoid the
bootstrap cost. Heavy installation and checks use the parent's bounded shared
lock wrapper; no parallel heavy command is launched by this lane.

## 2026-12-21 — upstream REST quota

GitHub REST commit discovery returned `403: rate limit exceeded`. `git
ls-remote` and reads at the resulting immutable commit supplied source evidence.
A source-evidence workflow that discovers immutable refs without REST avoids
blocking research on the API budget.

## 2026-12-21 — tiny checks queued behind heavy proofs

The six routing canaries and frozen install waited about twenty minutes on the
shared heavy lock; once admitted, the canaries took 1.4 seconds and frozen
installation took about 4 seconds. The parent directed this lane to retain its
queued jobs, and both passed without resubmission. This was resource admission
delay, not a code failure. A bounded low-memory queue for tiny checks, separated
from package-wide proofs, would avoid this head-of-line delay while preserving
the parent's memory and CPU limits.

## 2026-12-21 — phase status validation

The manifest projection passed locally, then two hosted CLI test shards on
#3786 reported `GoalPhaseStatus` at `phases[0].status`. The projection checks
the research file list. The manifest codec accepts `complete` for a finished
phase. Run the tracked census in `goals-manifest-capabilities.test.ts` after
changing a phase so an invalid value is caught before publication.

## 2026-12-21 — verify a patch from a clean install

Hosted Repo Sanity and Lint Policy on #3786 identified a stale generated
root projection and an unrecorded patch. Run `tsconfig-sync --check` and
`holds lint` whenever a root patch changes. The hold runbook still describes
the imported v1 envelope. The ledger service writes v2 core and evidence
events, so an admission command would reduce the risk of writing legacy rows.

The first dry run returned `Inconclusive` because the Bun script environment
lacked `INIT_CWD`. Resolving the checkout from `npm_config_local_prefix`
and passing the scratch package path explicitly reproduced the expected
failure on both sides. Check the dry-run verdict as well as its exit status.
