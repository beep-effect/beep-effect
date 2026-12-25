# Job times and causes, 2026-12-24

Source: the GitHub Actions jobs API. Up to 200 completed runs each of Check and
Heavy Admit, and up to 15 of every other workflow. Tables use green first
attempts created from 2026-12-10T03:08Z to 2026-12-24T17:09Z. Runner time is
`completed_at - started_at`. Percentiles use the nearest rank.

Seven readers looked for causes and two more tried to refute them. "Estimate"
marks anything nobody has run.

## Jobs over five minutes

| Job | n | p50 | p95 | Max | Outlives great-deletion |
| --- | ---: | ---: | ---: | ---: | --- |
| Property Laws Nightly | 4 | 29:12 | 34:55 | 34:55 | partly |
| Test Unit, repo-cli pairs on main | 37 each | 11:00 to 13:26 | 15:39 to 16:57 | 17:47 | partly |
| Heavy / Docgen in Check | 88 | 3:49 | 12:52 | 14:23 | partly |
| Test Unit, law-practice pairs on main | 37 each | 8:46 to 9:06 | 10:19 to 11:46 | 11:51 | almost nothing |
| Test Unit, package bins | 657 | 8:41 | 11:01 | 12:38 | partly |
| Heavy / Lint Policy in Check | 72 | 6:41 | 9:55 | 10:05 | partly |
| Test Unit, repo-cli shards | 726 | 7:15 | 9:46 | 12:13 | partly |
| Test Integration, law-practice pairs on main | 37 each | 3:54 to 7:42 | 4:26 to 9:25 | 12:28 | almost nothing |
| Test Integration, int-rest | 116 | 5:43 | 8:32 | 8:59 | partly |
| Repo Sanity | 112 | 6:53 | 8:06 | 8:30 | partly |
| Heavy / Coverage Regression | 83 | 5:29 | 7:44 | 7:49 | partly |
| Test Unit, law-practice shards | 447 | 5:16 | 6:39 | 7:33 | almost nothing |
| Property Laws, repo-cli slices | 231 | 4:53 | 6:38 | 7:07 | partly |
| Fleet Missed-Event Check | 3 | 6:25 | 6:25 | 6:25 | yes |
| Property Laws, foundation-drivers | 115 | 1:56 | 5:55 | 6:23 | partly |
| Heavy / Check in Check | 88 | 3:24 | 5:42 | 6:34 | partly |
| Heavy / Doctest in Check | 91 | 3:59 | 5:27 | 5:54 | partly |
| Property Laws, rest | 116 | 1:50 | 5:05 | 5:20 | partly |
| Labs | 115 | 3:30 | 4:36 | 5:47 | no |

Every other job stayed under five minutes. Cache Warm failed in its last four
scheduled runs. Release Desktop has never run.

## Runner speed

1,388 sharded Test Unit jobs, each divided by the median of its own shard on the
same day, in 59 groups of five or more:

| p95 | p99 | p99.5 | Max |
| ---: | ---: | ---: | ---: |
| 1.28 | 1.41 | 1.45 | 1.60 |

| Median | Share over 5:00 |
| ---: | ---: |
| 3:00 | 0.00% |
| 3:20 | 0.07% |
| 3:30 | 0.72% |
| 3:45 | 2.67% |
| 4:00 | 6.84% |

## Causes

| Where | Cause | Evidence |
| --- | --- | --- |
| Setup on the heavy pool, 95 s | The patch of `@alchemy.run/aws` (#3386) took `bun install` from 7 to 8 s to 50 to 90 s. The package has about 35,700 files. That Bun is slow to copy a patched package of that size is inferred. | Main before: job 135239862196, 7.6 s. Main after, same fleet and Bun: 135247655803, 89.9 s. The pull request itself: 62 to 90 s in five jobs. |
| Setup on hosted runners, 51 s | `bun install` takes about 41 s, and 19 to 25 s in the jobs that skip third-party install scripts. | 327 jobs; which script costs the time is not measured. |
| Jobs that install poppler | `apt-get update` depends on the mirror: 8 to 115 s. | Eight logs, among them 159573426360 and 159424472032. |
| Checkout, 20 s | Writing 42,560 files. `goals/` and `explorations/` are half of them. History costs 2 to 3 s. | Job 159576219134. |
| Repo Sanity | `ci-classifier-differential.test.ts` replays 4,385 path sets on one thread, 106 to 203 s. `ownerForFile` sorts the owner list on every call. About 150 s of other steps run one after another. | Jobs 159565543907, 159573692701, 159468950353. |
| Lint Policy | 216 `lint:laws` processes, 613 to 697 task seconds, mostly startup. `lint:schema-first` takes 107 to 130 s and starts late. Two scans repeat Repo Sanity's. | Jobs 159535096715, 159446827426. |
| Docgen, cold | All 199 packages miss. Each builds its own TypeScript program and checks its examples in another. 4,048 s of package time. | Job 159135227800. |
| Doctest | The repo CLI's 56 files run one at a time. | Job 159377448129. |
| Check | Turbo runs two tasks at a time on a half-idle machine, then a 50 s census. | Job 159504989699. |
| Coverage Regression | Vitest starts again for each of 215 packages, once to list tests and once to recount sources. The comparison itself takes 0 to 3 s. | Jobs 159102614344, 159476730430. |
| Test Unit, repo-cli | 124 s outside Vitest. The committed shard plan has no weight for 164 of 589 files. 17 slow files hold 1,557 of 2,966 surviving file seconds. | Runs 51625459862, 51624637679, 51616392611, 51622212746, 51594572833, 51585738652. |
| Test Unit on main | Two shards share a job by design, under a 16-minute budget. | `CiPushLegs.ts`. |
| Package bins | Two packages at a time, each with its own Vitest start. | Run 51622212746. |
| Property Laws | The selector matches `fast-check` inside strings and comments, so whole ordinary test files run. Loading code is over half of the time. | Jobs 159573426109, 159504467065. |
| Property Laws Nightly | 170 package tasks in one job. | Jobs 159570147380, 158760421865. |
| Fleet Missed-Event Check | It sleeps 300 s between two reads, by design. | `FleetMissedEvent.schemas.ts`. |

## After the merges

One hosted run each, so these are single readings, not percentiles.

| Job | Before, p95 | After | Source |
| --- | ---: | ---: | --- |
| Property Laws, pull request | 5:05 to 6:38 | 2:14 to 3:32 | #3895 |
| Property Laws Nightly, slowest job | 34:55 | 3:41 | Run 51697207835 |
| Heavy / Docgen, pull request, slowest of three | 12:52 | 3:05 | #3890 |
| Heavy / Docgen, main, slowest of three | not measured | 2:07 | Run 51692708324 |
| Heavy / Coverage Regression | 7:44 | 1:36 to 1:39 | #3887 |
| Fleet Missed-Event Check, longest job | 6:25 | 1:34 | Run 51692466781 |
| Test Unit, repo CLI, slowest of 17 | 9:46 | 4:42 | Run 51725205950 |
| Test Unit, package bins, slowest of 13 | not measured | 4:10 | Run 51725205950 |

In run 51725205950 all 60 jobs passed below 5:00. Eight took 4:00 or more, all
of them Test Unit jobs. The median was 3:36 for the repo CLI shards and 3:30
for the package bins.

The same test files took 0.74 to 1.89 times their planned time, depending on
the GitHub machine. Shard 7 fell from 4:44 to 3:12 between two runs with no
change to its files. A single run therefore cannot judge one job.

## Refuted on the way

- The slow heavy-pool install did not come with the new fleet. It started on the
  old one, in the commit that added the patch.
- Running the classifier test only when its inputs change is not enough. 47 of 93
  commits since 2026-12-10 touched its inputs.
- A wider Turbo graph alone leaves cold Lint Policy above 6:20.
- The heavy pool's cap is five, not two.

## Limits

- Organization-wide runner use was measured in one window of 105 minutes. All 60
  hosted slots were busy for most of it, and `inventory-import` used 46% of the
  runner minutes.
- Two Docgen jobs held 17 and 18 minutes because their Spot machine was lost.
- Test Integration outside law-practice was measured but its cause was not read.
