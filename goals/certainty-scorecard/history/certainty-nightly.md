# Certainty nightly record

One row per scored UTC day from `.github/workflows/certainty-nightly.yml` on main (decision
`certainty-nightly-workflow`). Aggregates and run ids only: no head list, no branch name. Each recorded day's
aggregates-only summary is copied beside this file as `certainty-nightly/<day>.md`, because the run's artifact
expires after 90 days.

## Counting rule

- A day counts toward P2's seven when a run on main for that day concluded `success` and its `report.json` has
  `"certified": true`.
- A refused, failed or missing night breaks the streak unless a re-run of the same day certifies it: a new
  dispatch (`gh workflow run certainty-nightly.yml --ref main -f day=<day>`) or a GitHub re-run of the refused
  run (`gh run rerun <run-id>`). The row for that day says `yes` under Re-run and gives the run id and attempt
  number that counted; the refused or dropped scheduled night keeps its own row.
- Which day a run scores: the `day` input when given, otherwise the UTC day before the run's `created_at`. A
  GitHub re-run keeps the run's `created_at`, so it scores the same day as the night it repeats, however late it
  runs. A run whose own record cannot be read is refused.
- A main verdict that lands after the night's capture is picked up only by a re-run of that day; nothing re-polls
  main inside the 7-day horizon (PLAN.md execution notes).
- The first countable day is 2026-11-14, the first whole UTC day after both baseline breaks (d8326d55935 and
  3e822c71c5, both 2026-11-13).

## Recording a night

```sh
gh run list --workflow certainty-nightly.yml --branch main --limit 10 \
  --json databaseId,attempt,conclusion,event,createdAt
gh run download <run-id> --name certainty-report-<day>-attempt-<n> --dir ~/.cache/beep/certainty-nightly/<day>
gh run view <run-id> --json jobs --jq '.jobs[] | {name, startedAt, completedAt}'
jq '{certified, refusals, requestCount}' ~/.cache/beep/certainty-nightly/<day>/report.json
mkdir -p goals/certainty-scorecard/history/certainty-nightly
cp ~/.cache/beep/certainty-nightly/<day>/summary.md goals/certainty-scorecard/history/certainty-nightly/<day>.md
```

Job minutes are the `Certainty Nightly Report` job's `completedAt` minus `startedAt`, rounded up to whole
minutes as GitHub bills them. A row for a night that does not count keeps its conclusion and refusal, so the
streak can be audited.

## Nights

| UTC day | Run id | Attempt | Event | Re-run | Conclusion | Certified | GitHub requests | Job minutes | Code heads n / misses / superseded | SLO p50 / p95 | Main verdict rate |
| --- | --- | ---: | --- | --- | --- | --- | ---: | ---: | --- | --- | --- |
| 2026-11-12 | 43433123124 | 1 | workflow_dispatch | no | success | yes | 84 | 3 | 32 / 14 / 4 | 23.3 min / not-attained | 47.1% (8 of 17) |
| 2026-11-14 | 43713100782 | 1 | schedule | no | success | yes | 271 | 5 | 124 / 31 / 56 | 32.2 min / not-attained | 58.8% (30 of 51) |
| 2026-11-15 | 43873109188 | 1 | schedule | no | success | yes | 9 | 2 | 3 / 1 / 0 | 28.8 min / not-attained | 100.0% (4 of 4) |
| 2026-11-16 | 44096962205 | 1 | schedule | no | success | yes | 5 | 2 | 1 / 0 / 0 | 16.0 min / 16.0 min | 100.0% (1 of 1) |
| 2026-11-17 | 44314030099 | 1 | schedule | no | success | yes | 23 | 2 | 8 / 2 / 3 | 12.5 min / not-attained | 100.0% (3 of 3) |
| 2026-11-18 | 44538188130 | 1 | schedule | no | success | yes | 212 | 5 | 82 / 9 / 57 | 18.4 min / not-attained | 80.0% (24 of 30) |
| 2026-11-19 | 44745976023 | 1 | schedule | no | success | yes | 96 | 3 | 47 / 5 / 19 | 24.6 min / not-attained | 64.0% (16 of 25) |
| 2026-11-20 | 44906777806 | 1 | schedule | no | success | yes | 85 | 4 | 34 / 1 / 10 | 19.6 min / 85.7 min | 78.9% (15 of 19) |
| 2026-11-26 | 46015289067 | 1 | schedule | no | success | yes | 181 | 3 | 61 / 8 / 20 | 37.2 min / not-attained | 53.7% (22 of 41) |
| 2026-11-27 | 46150526144 | 1 | schedule | no | success | yes | 372 | 3 | 63 / 4 / 18 | 28.1 min / not-attained | 52.7% (29 of 55) |

2026-11-12 is the workflow's first run (dispatched by hand after #3266 merged) and is recorded for its cost and
shape. It does not count toward P2's seven: the first countable day is 2026-11-14.

2026-11-14 through 2026-11-20 are P2's seven consecutive certified nights: each is the scheduled run's first
attempt, concluded `success` with `"certified": true` and no refusals, so no re-run was needed. The SLO p95 is
`not-attained` on five of the seven nights; P2 counts certification, and the SLO itself is this goal's
reported number, not its gate.

2026-11-26 is recorded as acceptance evidence for the closeout, not for the streak. It was scored on main 75c299bf25,
after #3609, so it is the first report with the sibling-goal rows and the 7-day main horizon (156 non-docs commits,
55.8%). The nights 2026-11-21 to 2026-11-25 are not recorded here, because P2's seven were already met (the 2026-11-21 night, run 45024501609, concluded `failure`).

2026-11-27 is the criterion-2 night. It was scored on main 269e33d989, after #3647 (slice 19), so it is the first
report with every row of "Numbers the scorecard reports". The two new rows: empty-leg runner-minutes over 81
code-head check.yml runs (2 undetermined, 56 empty legs, p50 2.5 min, p95 4.7 min), and local publish and verify
`not-read` with n=0 and its censoring reason, as decision `criterion-2-rows-built-into-certainty` rules for a
hosted report. Its 372 requests include the new Test Plan and catch-all log reads.
