# Fourteen-day main verdict read

The window opened with the throughput layout at 2026-11-29T13:24:48Z and closed at 2026-12-13T13:24:48Z. The collector ran once against freshly fetched main at `2b177e4878d`.

```sh
git fetch origin main:refs/remotes/origin/main &&
gh api rate_limit &&
bun run beep ci certainty --since 2026-11-29T13:24:48Z --until 2026-12-13T13:24:48Z --max-requests 2500 --json
```

| Hosted measure | Fourteen-day result |
| --- | ---: |
| Certified capture | 971 requests, 0 partial reads, 0 refusals |
| Main commits | 92, including 9 docs-only |
| Non-docs main commits with verdicts | 70/83 (84.34%) |
| Additional verdicts to reach 95% | 9 |
| Cancelled main runs | 13 |
| GitHub concurrency queue / explicit / unattributed / unread cancellations | 13 / 0 / 0 / 0 |
| Non-docs commits without a run / open / unread | 0 / 0 / 0 |
| PR first-wave pickup p95 | 3.65 min (235 observations) |
| Admission to heavy p95 | 14.45 min (217 observations) |

The residual to 95% is 10.66 percentage points (9 additional verdicts at this denominator) and belongs to merge-queue-activation. The D9 smoke-per-PR candidate remains gated. The first seven days yielded 62/75 (82.67%). The fourteen-day total includes those seven days. Both windows measure the deployed throughput layout. Slice 4 is still awaiting implementation.
