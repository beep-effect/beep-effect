# Hosted CI policy checks

`bun run beep ci workflow-lint` checks parsed workflows for writer-environment isolation, trusted caller guards, explicit artifact retention and non-cancelling main-push concurrency. `bun run beep ci held-group` reports an old waiting main Check run with a pending successor, includes its pending-deployment count and exits nonzero. API errors and truncated results report unknown, never clean. Neither command changes GitHub settings or cancels runs.

`bun run beep ci ruleset --capture` reads ruleset 10240248, compares required contexts with `CI_LANE_DESCRIPTORS` (a lane behind `Gate` counts as `Gate`) and regenerates the dated context snapshot. `--check` performs the read-only comparison.
On pull requests, `--check` also accepts live contexts matching the snapshot at `BEEP_CI_PR_BASE_SHA` and reports the proposed additions and removals so the required-check change can merge before InfraGithub applies it.

## Merge queue on main

Read the rules that actually apply with
`gh api repos/beep-effect/beep-effect/rules/branches/main`. A `merge_queue`
entry switches `bun run beep pr merge <number> --head <full-sha>` to enqueue.
Keep using that command in either mode. An `ENQUEUED` response gives a
position. Verify the eventual merge commit separately. If admission returns
an ambiguous error, check queue membership before trying again.

### Before enabling

1. Save the live JSON for ruleset 10240248 and the applied branch rules
   outside the checkout with private permissions. Run
   `bun run beep ci ruleset --check`. Stop on drift or an existing queue.
2. Leave the infrastructure-managed ruleset intact. Rehearse a separate
   branch ruleset with only the merge queue rule, no bypass actors and one
   unused exact branch name. Enable it, read it back, disable it and remove
   that rehearsal ruleset. Compare the original writable fields again.
3. Check that the Check workflow accepts `merge_group.checks_requested`.
   Gate runs even when a dependency fails. Secret Scanning runs unconditionally.
   The full group profile selects Security, including dependency review.
   Run the gate, event-base and runner-security tests before rollout.
4. Rehearse entry, withdrawal and landing on `queue-lab` first. GitHub runs
   [pull_request workflows](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request)
   from the PR merge commit. Verify that it contains the reviewed
   `queue-owner-hold.yml` from main, including the `labeled` and `enqueued`
   triggers. The isolated branch has its own history. A copy on main alone
   cannot run this test. Leave the public repository's Actions policy intact.
   The lab ruleset normally parks build concurrency at 0. Set
   `max_entries_to_build` to 1 before admission and restore it to 0 after
   the rehearsal, including on failure. Read back the ruleset each time.
   Apply the hold during a slow group check. Require a successful withdrawal
   job with the matching entry ID in its log, an absent queue entry and an
   open PR before removing the hold and readmitting the same head. Record
   the resulting lab merge. A skipped job or successful no-op proves nothing.
5. Target only `refs/heads/main` with the separate rule. Use squash, ALLGREEN,
   one build and one entry per merge, zero batching delay and a 60-minute
   check timeout. Save its ID and disabled request body privately. Verify
   that the applied rules add only the queue.

Only the withdrawal job requests both `contents: write` and `pull-requests: write`
for the dequeue mutation. It runs a pinned script without checkout and skips forks,
whose token is read-only. For forks rely on the independent main merge-group
Gate hold check. Do not assume automatic withdrawal for them.

### Verify and reverse

Use a reviewed change for the first admission. Confirm a stale head is
refused. For a withdrawal test, apply `owner-merge-hold` while checks are
running and confirm the queue entry disappears and the PR remains open.
Remove the test hold only after verifying withdrawal. Admit the current
head through the gate again. Check Gate, Secret Scanning and Security on
the **merge group head SHA** and compare the landed tree with that candidate.
A green PR run alone cannot prove this.

If a required context fails to report, the group identity differs or a hold
fails, stop admissions and withdraw queued entries before disabling the rule.
Verify its ID, target and sole rule against the saved copy. PUT the disabled
body to `repos/beep-effect/beep-effect/rulesets/<queue-id>`. Compare the
applied branch rules with the saved baseline and run
`bun run beep ci ruleset --check` again. Preserve unrelated changes and
investigate differences before resuming direct gated merges.

## Job time budget

No CI job may have a median runner time over four minutes. `bun run beep ci job-budget` reads the finished runs of the last 30 days through the GitHub API and fails when a job is over. It counts only first attempts: green jobs, and jobs cut off after five minutes or more with the time they ran. The CI Job Budget workflow runs it every day at 10:37 UTC, and its job summary lists every job it read with its median and slowest time, and names the ones that were never measured. After a rename or a new split, the old job names can keep it red until the workflow has a run more than three days newer than the last one that lists them. Those of a workflow that no longer runs count until its runs are 30 days old or its file is deleted. To check by hand, run the command with a signed-in `gh`; it takes one to two minutes and changes nothing.

The rules for what counts are in [the decision](../../packages/tooling/tool/cli/decisions/2026-12-24-ci-job-budget-judges-past-runs.md).

When it fails, bring the named job back to [a median of 3:30](../../packages/tooling/tool/cli/decisions/2026-12-24-jobs-are-sized-for-a-median-of-three-and-a-half-minutes.md), so that at least 99 of 100 green first-attempt jobs still end in under five minutes:

1. Make the job cheaper first. Every piece of a split pays for checkout and setup again.
2. Do not weaken, delay or drop a check to save time. [A check leaves a job only when another job proves the same thing on the same commit](../../packages/tooling/tool/cli/decisions/2026-12-24-no-check-is-dropped-to-make-a-job-faster.md), and the pull request names that job.
3. Before a split, count the GitHub-hosted jobs of a full pull-request run. The ceiling is [70](../../packages/tooling/tool/cli/decisions/2026-12-24-a-full-run-asks-for-at-most-seventy-hosted-jobs.md), and no check enforces it.
4. Give the pieces one aggregate job that keeps the check's name and fails when a piece is missing or red.

A job that is not a deploy is killed after [seven minutes](../../packages/tooling/tool/cli/decisions/2026-12-25-every-job-but-a-deploy-is-killed-at-seven-minutes.md) at the latest; some jobs have a shorter limit.

## The job Gate

`Gate` in `check.yml` gives one verdict over the checks a merge needs, and its log names each red one. [The ruleset requires `Gate`, `Secret Scanning` and `Security`](../../packages/tooling/tool/cli/decisions/2026-12-26-gate-is-the-required-check.md). The names behind `Gate` are in `BehindGate.ts`. A job that becomes necessary for a merge, or gets a new reason to be skipped, must be added to its `needs` and its script, with a case in `ci-gate-job.test.ts`.

## Heavy workflow merge proof

`check.yml` calls `heavy.yml@main`, under the runner group's trusted-workflow restriction. A PR changing `heavy.yml` proves the previous main version. Every such PR requires a post-merge Heavy probe before its workflow change is accepted:

1. Record the exact merge SHA and the Check main-push run for that SHA.
2. Require successful Heavy Check, Doctest and Build jobs and a skipped Heavy Lint Policy job. The hosted Laws job must succeed on the same code run.
3. Record writer environment attachment only on Turbo lanes and the trusted-push cache mode from their logs. Save the short-lived Turbo summary artifacts as evidence.
4. If the run is stuck, use `ci held-group` and route remediation to the orchestrator. If it fails, attribute the failure and repair it once on main. The lane remains unqualified until a successful probe.

## Trust posture

Most required contexts use PR-ref workflows. A same-repository author can modify those workflows. This repository deliberately accepts that single-operator posture; the trusted reusable Heavy workflow and environment-only writer secret are independent boundaries. Reconsider this posture when independent contributors or maintainers become regular users.

Cache-writer expressions stay in trusted caller workflows. The composite setup action and its environment exporter execute PR code and may only receive the already-guarded tuple. No label starts the Heavy lanes for a fork. Somebody with write access reads the change, pushes it to a branch of this repository and opens a ready pull request from there.
