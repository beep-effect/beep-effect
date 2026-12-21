# Phase 3a handoff

Goal remains active. This lane owns phase 3a only. No credential source,
GitHub-state worker, phase 3b, check.yml, turbo.json, or sibling packet was
changed. Parent owns publication gaps, review, merge, and retirement.

## Implementation

- Shared `internal/github/FlakeClass.ts` holds the existing five-class domain,
  strict TS2589/timeout classifiers, decoration normalization, and failing-step
  isolation, reused by monitor and CI. Existing shape classifiers remain shared.
- CI adds shape/log classes to annotation-proven runner loss, requests logs
  only for unclassified failed jobs withholds log
  bodies on error, and refuses oversized/incomplete evidence.
- One job-name allowance follows all attempts and timestamp-identical copies;
  another run with the same job name at the same head conservatively consumes
  the allowance. The hard one-rerun and eight-attempt caps cannot be enlarged
  by CLI flags. Head and run attempt are re-read immediately before the POST.
- The original per-run concurrency group is retained: a SHA-wide group could
  replace a pending evaluation for a different workflow. Cross-run inventory
  prevents two same-head logical jobs from claiming independent allowances.
- The monitor's rerun POST is deleted. Its compatibility planner deduplicates
  notifications; the applier only prints and requires no GitHub client or
  process spawner. Covered matches name Rerun Runner Loss as owner; uncovered
  workflow/events explicitly require manual attention.
- Workflow default-branch checkout, script-free install, hosted runner, no
  untrusted code/artifact execution and job-scoped least privilege are retained.
  Untrusted summary metadata is neutralized before console output.

## Deliberately open acceptance

Read the P0 workflow decision and history before cutover. The old monitor had
no workflow/event allowlist. The hosted run census shows visibility, not proof
of historical POSTs. Eight PR workflow names and a safe three-workflow push
subset are explicit; manual/scheduled/production runs remain excluded. Exact
historical retry enumeration and full parity are not claimed complete.

No live rerun, seeded failure, GitHub mutation outside this PR, merge, or watch
was performed. The historical GITHUB_TOKEN completion-chain question and at
least one natural hosted monitor-class rerun remain open. Local fake API tests
do not satisfy that hosted gate. Phase 3b waits for its dependencies.

## Validation and publication

Validation receipts and final commit/PR state are recorded in the phase 3a
checkpoint and the durable orchestrator result. Full repo-cli audit/coverage
sweep was not requested on this constrained lane; scoped Node and Bun tests,
Node coverage, and package-verify --quick are the handoff checks. A standard
worker final-check is required before publication; no manual skipped gate is
authorized by this handoff.

Nothing needs Benjamin.
