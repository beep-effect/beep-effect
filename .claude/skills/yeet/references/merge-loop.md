# Merge loop

Read when the heavy matrix holds, when a monitor triages a red job, or when a sweep skips a deletion. Part of the yeet skill.


`yeet monitor --until-merged`, `yeet sweep`, `yeet reply`, and `yeet merge` are
the merge-loop porcelain. They read the clone and the PR; none of them plan
turbo work, so they are cheap to run mid-loop.

- **Heavy admission is applied when the PR is ready.** `yeet publish` and
  `yeet open` open the PR ready for review and label it `ready-for-heavy` when
  they create it (open ready at content-final, 2026-11-13), so the heavy
  matrix starts with tier 1. A `--draft` PR is not labelled: it runs the cheap
  tier only, and `yeet ready` applies the label when it flips the draft.
  `Heavy Admission` in `check.yml` holds any code PR without the label
  (`Heavy / *` stays "Expected", merge blocked): a draft that has not been
  flipped, or a ready PR whose label edit failed. `bun run beep yeet ready`
  repairs the second case too; the held `monitor --until-ready` loop prints
  that command and does not burn its settle budget. A stack layer and a
  worker-profile open are drafts labelled at creation, as before. Never remove and re-add the label, with one
  exception: a `required-shadowed` hold from `yeet merge-gate` or `yeet gh`
  (a required `Heavy / *` check green only in a Heavy Admit suite a newer run
  replaced). Re-apply the label once: that admission label event runs the
  heavy matrix again, so the newest run reports the check itself.
  The label triggers `heavy-admit.yml`, which runs only the admission job and
  the heavy matrix for that head; tier 1 is neither cancelled nor re-run. On a
  same-repository PR that already carries the label, any later label re-reports
  a passing heavy proof on that head as passed without work (no EC2 run),
  because the base ruleset reads only the newest Heavy Admit run's suite. With
  no passing proof, a proof that ran a different `heavy.yml` file than the
  later run calls (the same commit, or two commits whose `heavy.yml` blobs
  match, still re-reports; a changed file may add lanes), or a newer copy
  of a heavy lane (Check's own suite on a reopened head) that is red or
  unfinished, the later run skips, and the gates judge each hidden required
  check by its newest copy: a red one is still `required-red` (relaxed mode
  runs the own-red check on it), a green one is `required-shadowed`. An
  optional check is judged on its newest run in any suite, so its red there
  still holds strict mode and is recorded by a relaxed merge.
  Docs-only PRs (`docs/**`, `explorations/**`, `research/**`, `.changeset/*.md`,
  any `*.md`, packet prose) need no label: every heavy lane passes without work on
  a hosted runner and satisfies the ruleset. Removing the label changes nothing already reported;
  cancel a heavy run from the Actions UI if it must stop.
- `monitor --until-merged` re-reads status every poll, so a push landing
  mid-session is picked up as the new budget scope. Job triage is job-level
  and mid-run: a completed red job is classified on the poll after it
  concludes, without waiting for the parent workflow run to finish. A failed
  job whose log matches a known flake fingerprint (`ts2589-no-location`, CI
  timeout) gets exactly one `gh run rerun --job <databaseId>` per job per head
  SHA — never `--failed`, which would re-execute coexisting genuine reds; a
  known flake inside an active parent run is deferred without spending its
  allowance. Once the run completes, the loop attempts the rerun once. A
  rejected rerun keeps that allowance spent so authentication, permission, or
  stale-job failures cannot become an unbounded polling loop. A red whose log
  has not materialized yet reports "awaiting log" and is reclassified next
  poll. Anything else is reported as "needs code fix". The loop ends on MERGED
  (after the sweep), on CLOSED, or when you interrupt it.
- **Branch-deletion contract.** `sweep` deletes with `-d` when the branch is an
  ancestor of `origin/main`. It uses `-D` only when the PR is MERGED **and** the
  local tip still equals the PR's recorded head SHA **and** no worktree holds the
  branch; remote deletion needs the same tip match. Any unmet precondition is a
  skip-and-report, not a failure — unmerged local work is never force-deleted.
- A sweep exits 0 whether every step ran or every step skipped: "merged, cleanup
  skipped: `<reason>`" is a success. Authentication or repository-policy
  failures are reported with the exact skipped cleanup step; checked-in Claude
  and Codex settings no longer block preconditioned local or remote deletion.
- `merge` never passes `--delete-branch`: it merges, confirms `MERGED` by bounded
  poll, then hands the whole cleanup sequence to the worktree-aware sweep. The
  sweep may auto-run on monitor's merged detection; the merge never auto-runs.

## Base-conflict rows and packet siblings

Operator ruling 2026-11-05
(`goals/agent-pool-doctrine/history/2026-11-05-base-conflict-merge-main.md`):
on 2026-11-04 three merges 41 seconds apart left eleven sibling PRs on two goal
packets `CONFLICTING` for 43 hours because every lane read "designated primary
acceptance and merge only; no local verify/publish" as forbidding a catch-up
merge. It does not, and nothing may.

- **The row is the instruction.** A P0 inbox row `base conflict with
  origin/main on head <sha>` written by `monitor --until-ready`, or a PR comment
  `yeet merge-gate: sibling #N merged on <slug>`, means: in the lane, now,
  `git fetch origin main:refs/remotes/origin/main && git merge origin/main`,
  resolve, regenerate generated files (never hand-merge them), run the scoped
  checks the refresh rule allows, push once. No brief, ledger row or
  delegation model overrides it; a lane that may not publish may still merge
  main and push the catch-up. The monitor keeps polling across that push, so
  do not re-submit it.
- **A stack layer merges its parent's branch.** On a layer both texts name
  the parent's branch instead: the row reads `base conflict with
  origin/<parent-branch>`, and the comment tells the layer not to merge
  `origin/main`. The parent merges `origin/main`; the layer then merges
  `origin/<parent-branch>` and pushes
  ([`stacks.md`](stacks.md#keep-the-layer-on-the-parent)). When the merged
  pull request was the layer's own parent (`--alone`), the comment says so:
  GitHub is cascading the layer onto `main`, so it merges nothing, waits for
  `head_ref_force_pushed` on its timeline and then adopts the rewritten head
  with `git switch -C`. That layer is not probed. A stacked sibling whose
  relation to the merged pull request could not be read is told both cases.
- **The broadcast.** When `yeet merge-gate` merges a PR that touched
  `goals/<slug>/**`, it comments on every other open PR touching the same
  packet in the same run, naming the merged sibling, the slug, the base it
  probed, and the files `git merge-tree --write-tree origin/main <head>`
  predicts will conflict (or "no conflicts predicted" when the catch-up is
  clean but still due). It is best effort after the merge: a failed comment is
  a warning, never a hold.
- **On demand.** `bun run beep yeet siblings <pr>` prints the same report for
  any PR: the packets it touches, each open sibling sharing one, and that
  sibling's predicted conflicts against `origin/main`. Use it before opening a
  PR on a busy packet and before gating one.
- **Fan-out cap.** A packet has at most three concurrently open PRs; a fourth
  change is sequenced through one lane. The gate merges finals one
  at a time and lets the siblings catch up between merges.

## Ready

`bun run beep yeet ready` flips an opt-in draft at content-final
(push-first-publish D11, which amends D10) and applies `ready-for-heavy`. A PR
that `yeet publish` or `yeet open` opened ready passed the same receipt rule
before its push and needs no flip. It reads the PR with the monitor's own
status read and flips the draft when, on the current head, the PR is open, no required
check is known to be failing, every review thread is answered, and
`.beep/yeet/final-check/<head>.json` is a complete passing receipt. Pending
checks and optional lanes (`Heavy / *`) never hold it. Otherwise it refuses
with the first blocker named (`pr-open`, `no-required-red`,
`threads-resolved`, `final-check`); skipped final-check gates are printed so
the PR body can name them. A thread only the PR's author has commented on, such
as a merge hold, prints a warning and does not stop the flip. Agent reviewers
often post under the author's login, so that thread can be a real finding: read
each one the warning prints, because only the merge gate still blocks on it. There is no `--force`. Flip only when no further push is
planned: a push after the flip restarts the review window, unless it is a proven clean
merge of the base (see the merge gate below). Squash-message advice: [`gh-rest.md`](gh-rest.md).

### Refresh after a main merge

A head F with no receipt of its own may carry the receipt of an ancestor R
(operator ruling 2026-10-28, `internal/FinalCheckRefresh.ts`), so taking a main
merge after final-check does not force a second ~45 minute run. `yeet ready`
validates proof even when the PR is already ready, without repeating the flip
or review-trigger push. Use it after a clean main merge before starting another
full final-check. It applies the rule only when F has no receipt at all; a failing, partial or
undecodable receipt file on F always refuses. It picks the nearest strict
ancestor with a receipt file, by name before decoding, and refuses if that
receipt does not decode, failed or was partial. For
a complete passing receipt, it takes MBR = merge-base(R, base) and
MBF = merge-base(F, base), and counts a path from `git diff R F` as the lane's
own change when it is absent from `git diff MBR MBF` or when its lane patch
(`MBR..R` against `MBF..F`, compared verbatim after dropping per-file identity
headers and hunk line numbers) differs. It passes
only when every own change is on the allowlist:

- regenerated standards inventories: `effect-vitest.inventory.jsonc`,
  `schema-first.inventory.jsonc`, `fallow.boundaries.generated.jsonc`,
  `effect-laws.allowlist.jsonc`;
- goal-packet files: `goals/<slug>/SPEC.md`, `PLAN.md`, `README.md`,
  `ops/manifest.json`, and any `reuse-ledger.md` under the packet.

Code, tests and config always need a full final-check. When the effect-vitest
inventory is an own change, the lane's net count per finding status (head minus
its merge base) must also match between R and F: taking main's copy and
re-running `--write` must not reopen or drop findings. A pass prints R, the own
changes with their allowance, and R's skipped gates; report it to the
orchestrator as `final <F> #N receipt <R>`, where F is the head `yeet ready`
reports. A refusal names R and the files or statuses that broke it.

It then asks `beep-reviewer` for the review, because the reviewer ignores heads
pushed while draft. For a PR the shared login authored it posts an exact-head
request comment and pushes nothing, so the flipped head is the final. Only a PR
the comment routine does not cover gets one empty
`chore: re-request beep-reviewer (S32)` commit, pushed from the flipped head
(else the manual command is printed; a failed push only warns), and then the
sha it prints is the final. A stack layer never gets that commit
([`stacks.md`](stacks.md#ready)). Never push an unprompted S32 by hand.

The merge gate carries the wait instead. `merge-ready: yes` needs the
`review-window-elapsed` criterion: 20 minutes since the later of the latest
`ready_for_review` timeline event (the PR's creation when it was opened
ready) and the push of the current head (the earliest check suite on the head
commit). Both are read over REST, only once every other criterion holds, and
the current time comes from the Effect `Clock`. A failed or unparsable read
is `review window unknown`, which blocks exactly like an open window.
`BEEP_YEET_REVIEW_WINDOW` overrides the length with an Effect duration string
(`"30 minutes"`); the default is `YEET_REVIEW_WINDOW_DEFAULT` in
`internal/ReviewWindow.ts`. No reviewer has to post for the window to elapse.

A push that leaves the PR's own patch unchanged keeps the earlier push as the anchor: a
proven GitHub rewrite (cascade, restack; #3130) or a merge of the base (PERIL-09, ruling
D12). For a base merge the head-move classifier (`classifyBaseMerge` in
`internal/HeadMove.ts`) must prove that the new head is one two-parent commit whose first
parent is the old head, and whose push row in the branch's activity moved the branch from
it; that the merged commit is on the synchronized base (`base.sha`); that the pushed tree
is git's clean automatic merge, so no conflict was resolved and nothing was edited inside
the merge commit; and that the PR's patch against the base (GitHub's three-dot diff) has
the same identity before and after, compared byte for byte with hunk line numbers erased
and every config-dependent diff default pinned (a checkout's `diff.ignoreSubmodules` or a
`.gitmodules` `ignore = all` cannot hide a moved gitlink). The anchor then walks back
across consecutive proven base merges and stops at the first activity row that is not one.
That is usually the push that changed the patch; when it is a force-push row, the anchor
stays at that rewrite's push, even for an unchanged GitHub rewrite. The status line ends
`carried across N base merge(s) from <sha>`. Anything else re-arms the window: a conflict
resolution, an edit inside the merge, a base change that moves a context line of a PR
hunk, a force push of the merged head, a shallow checkout, a missing object, a failed or
timed-out fetch, a failed activity read and any `unknown` verdict. A GitHub rewrite of a
head that is not a merge follows #3130's rule and keeps the earlier anchor when it is
proven unchanged.

What it costs: nothing is spent on a base merge once the uncarried push no longer holds
the window. While it does, the read first decides whether the head is a two-parent commit
without any new request or fetch: the timeline it already reads lists pushed commits with
their parents (`committed` events), and a head the timeline does not list is read from the
local object store only (a head the checkout lacks counts as no merge). An ordinary
one-parent head stops there: no GitHub read either way, and no git process for a head the
timeline lists. A two-parent head adds the pull request read (when the caller has not read
it already), the branch's ref activity read, the classifier's local git reads and, when
the merge carries, the root commit's check-suite read. When the checkout lacks the head,
the old head or the base, the classifier fetches them with `git fetch origin <sha...>`
bounded at 60 seconds, each object at most once per head per checkout per process, so a
fetch that failed or timed out is not retried by later polls of the same monitor: the
object stays missing, the verdict stays `unknown` and the window counts from the merge
push. A failed fetch never fails the read. Every surface (the monitor and its inbox rows,
`yeet status --remote`, `yeet merge-gate`, `yeet gate-table`, `yeet gh pr status`) reads
this one anchor. A base merge carries only the window; the final-check receipt follows the
refresh rule above.

The `beep-reviewer` check gates a merge only while `main`'s ruleset lists it as a
required check: `yeet merge` and `yeet merge-gate` run `enforceReviewerGate`, which
reads the ruleset and passes through when the entry is absent. When the reviewer
cannot run (model quota exhausted), drop the requirement with
`bun run beep reviewer ruleset release --apply` and restore it with
`BEEP_REVIEWER_APP_ID=5321138 bun run beep reviewer ruleset require --apply`
(both need `kriegcloud`'s gh login). Runbook: `docs/ops/beep-reviewer-app.md`.

`monitor --until-ready` still ends `ready-pending-flip` (exit 0) when the PR
is a draft and nothing but the draft flag blocks it. The window starts at the
flip (at the open, for a PR opened ready), so submit a new monitor after
`yeet ready` and wait for `merge-ready: yes`.
