# Hosted CI policy checks

`bun run beep ci workflow-lint` checks parsed workflows for writer-environment isolation, trusted caller guards, explicit artifact retention and non-cancelling main-push concurrency. `bun run beep ci held-group` reports an old waiting main Check run with a pending successor, includes its pending-deployment count and exits nonzero. API errors and truncated results report unknown, never clean. Neither command changes GitHub settings or cancels runs.

`bun run beep ci ruleset --capture` reads ruleset 10240248, compares required contexts with `CI_LANE_DESCRIPTORS` and regenerates the dated context snapshot. `--check` performs the read-only comparison. Knip's context, job and descriptor must be removed in the orchestrator's coordinated merge window; recapture immediately afterward.
On pull requests, `--check` also accepts live contexts matching the snapshot at `BEEP_CI_PR_BASE_SHA` and reports the proposed additions and removals so the required-check change can merge before InfraGithub applies it.

## Job time budget

No CI job may have a median runner time over four minutes. `bun run beep ci job-budget` reads the finished runs of the last 30 days through the GitHub API and fails when a job is over. It counts only first attempts: green jobs, and jobs cut off after five minutes or more with the time they ran. The CI Job Budget workflow runs it every day at 10:37 UTC, and its job summary lists every job it read with its median and slowest time, and names the ones that were never measured. After a rename or a new split, the old job names can keep it red until the workflow has a run more than three days newer than the last one that lists them. Those of a workflow that no longer runs count until its runs are 30 days old or its file is deleted. To check by hand, run the command with a signed-in `gh`; it takes one to two minutes and changes nothing.

The rules for what counts are in [the decision](../../packages/tooling/tool/cli/decisions/2026-12-24-ci-job-budget-judges-past-runs.md).

When it fails, bring the named job back to [a median of 3:30](../../packages/tooling/tool/cli/decisions/2026-12-24-jobs-are-sized-for-a-median-of-three-and-a-half-minutes.md), so that at least 99 of 100 green first-attempt jobs still end in under five minutes:

1. Make the job cheaper first. Every piece of a split pays for checkout and setup again.
2. Do not weaken, delay or drop a check to save time. [A check leaves a job only when another job proves the same thing on the same commit](../../packages/tooling/tool/cli/decisions/2026-12-24-no-check-is-dropped-to-make-a-job-faster.md), and the pull request names that job.
3. Before a split, count the GitHub-hosted jobs of a full pull-request run. The ceiling is [70](../../packages/tooling/tool/cli/decisions/2026-12-24-a-full-run-asks-for-at-most-seventy-hosted-jobs.md), and no check enforces it.
4. Give the pieces one aggregate job that keeps the check's name and fails when a piece is missing or red.
5. When you split a required job, or change its shards, add the new layout to `CI_EFFECTIVE_LANE_SPECS` in `LaneTimings.ts`. Without it, the timing report is wrong and gives no error: a newly split job counts as failed on every green run, a shard with a new name is left out of the time, and a Lint or Docgen run with fewer shards counts as incomplete. No test compares that list with the workflows.

A job that is not a deploy is killed after [seven minutes](../../packages/tooling/tool/cli/decisions/2026-12-25-every-job-but-a-deploy-is-killed-at-seven-minutes.md) at the latest; some jobs have a shorter limit.

## Heavy workflow merge proof

`check.yml` and `heavy-admit.yml` call `heavy.yml@main`, under the runner group's trusted-workflow restriction. A PR changing `heavy.yml` proves the previous main version. Every such PR requires a post-merge Heavy probe before its workflow change is accepted:

1. Record the exact merge SHA and the Check main-push run for that SHA.
2. Read its jobs and require all seven `Heavy / *` matrix lanes to execute successfully. A docs-only skip does not qualify.
3. Record writer environment attachment only on Turbo lanes and the trusted-push cache mode from their logs. Save the short-lived Turbo summary artifacts as evidence.
4. If the run is stuck, use `ci held-group` and route remediation to the orchestrator. If it fails, attribute the failure and repair it once on main. The lane remains unqualified until a successful probe.

## Trust posture

Most required contexts use PR-ref workflows. A same-repository author can modify those workflows. This repository deliberately accepts that single-operator posture; the trusted reusable Heavy workflow and environment-only writer secret are independent boundaries. Reconsider this posture when independent contributors or maintainers become regular users.

Cache-writer expressions stay in trusted caller workflows. The composite setup action and its environment exporter execute PR code and may only receive the already-guarded tuple. Fork Heavy execution requires both admission labels; fork documentation changes stay held rather than marking required contexts satisfied without proof.
