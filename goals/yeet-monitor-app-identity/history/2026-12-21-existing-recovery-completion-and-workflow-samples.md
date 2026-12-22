# Existing recovery completion and workflow samples

The coordinator supplied these public, read-only observations on 2026-12-21
from existing Actions metadata, annotations and workflow decisions. This lane
did not dispatch a run, request a retry or retrieve raw logs for this record.

## A second completion event under the existing configuration

The subject was pull-request Check at
`48ed141a025b157ec7c179a08d13f247ff0fc22e`. Times below are UTC on 21 December.

1. [Check attempt 1](https://github.com/beep-effect/beep-effect/actions/runs/50821458756/attempts/1)
   ended in failure at 15:22:35. Its
   [Heavy / Check job](https://github.com/beep-effect/beep-effect/actions/runs/50821458756/job/156856031400)
   had one lost-communication annotation and no failed steps. A separate
   coverage job failed a step.
2. [Rerun Runner Loss](https://github.com/beep-effect/beep-effect/actions/runs/50833084286/job/156885142486)
   was created at 15:22:37 through `workflow_run`. Its decision names subject
   run `50821458756`, attempt 1, reason `runner-loss` and a completed rerun
   request for job `156856031400`. The
   [recorded workflow](https://github.com/beep-effect/beep-effect/blob/429877dbf49b8b39d73add00b49dbaea7b5855f2/.github/workflows/rerun-runner-loss.yml#L64-L71)
   supplies the built-in token; the
   [recorded CLI](https://github.com/beep-effect/beep-effect/blob/429877dbf49b8b39d73add00b49dbaea7b5855f2/packages/tooling/tool/cli/src/commands/Ci/CiRerunRunnerLoss.ts#L416-L423)
   waits for a successful request before reporting the rerun.
3. [Attempt 2](https://github.com/beep-effect/beep-effect/actions/runs/50821458756/attempts/2)
   started at 15:26:18 with triggering actor `github-actions[bot]`. The
   [replacement Heavy / Check](https://github.com/beep-effect/beep-effect/actions/runs/50821458756/job/156887739597)
   ran from 15:45:53 to 15:51:44 and passed. Coverage remained red; the run
   ended in failure at 16:15:22. Some copied jobs acquired fresh IDs while
   retaining earlier execution times. The replacement's changed times and
   outcome distinguish it from those copies.
4. A [second completion evaluation](https://github.com/beep-effect/beep-effect/actions/runs/50843670143/job/156922142313)
   was created at 16:15:25. Its decision names the same run, attempt 2 and
   reason `no-runner-loss`; it requested no further rerun.

This establishes subsequent completion delivery under the existing recovery
configuration. The original failed job had six successful, two skipped and
eleven null step conclusions. The
[existing monitor shape rule](https://github.com/beep-effect/beep-effect/blob/429877dbf49b8b39d73add00b49dbaea7b5855f2/packages/tooling/tool/cli/src/internal/github/JobShape.ts#L267-L283)
requires a nonempty all-null set; the
[existing CI annotation rule](https://github.com/beep-effect/beep-effect/blob/429877dbf49b8b39d73add00b49dbaea7b5855f2/packages/tooling/tool/cli/src/commands/Ci/RunnerLossRerun.ts#L651-L663)
accepts an annotation when no step failed. This observation is annotation-path
evidence. It does not prove a natural monitor-class retry, historical parity,
simultaneous recovery of multiple jobs or operation of the proposed expansion.

## Source coverage and completed-run examples

The coordinator's inventory at main
`46dd86423b15e7250d3bc4e57d8b14949a2b02f2` contained 34 workflows. The
proposed trigger at `b528dd1ed6e6008feda00f5ca6d1a677e7ab0521` and runtime
rules in reviewed blob `9b104008b848a6c5c03f482de35d5e5ea7164465` name the
same eight PR workflows. Both restrict push recovery to Check, Hub pipe
security and Storybook. Eleven other push workflows, including Vercel Deploy,
remain excluded; existing permissions and executable steps are retained.

A read-only lookup requested one completed run for each admitted pair between
1 October 00:00 and 21 December 19:00 UTC, 2026. Each returned example had the
expected name and event.

| Workflow | Event | Example run | Created in UTC |
| --- | --- | --- | --- |
| Catalog Regeneration | `pull_request` | [50872893937](https://github.com/beep-effect/beep-effect/actions/runs/50872893937) | 2026-12-21T18:46:29Z |
| Check | `pull_request` | [50872894475](https://github.com/beep-effect/beep-effect/actions/runs/50872894475) | 2026-12-21T18:46:30Z |
| Check | `push` | [50871452145](https://github.com/beep-effect/beep-effect/actions/runs/50871452145) | 2026-12-21T18:38:44Z |
| Heavy Admit | `pull_request` | [50872329124](https://github.com/beep-effect/beep-effect/actions/runs/50872329124) | 2026-12-21T18:43:31Z |
| Hub pipe security | `pull_request` | [40827426466](https://github.com/beep-effect/beep-effect/actions/runs/40827426466) | 2026-10-29T06:08:28Z |
| Hub pipe security | `push` | [40835632217](https://github.com/beep-effect/beep-effect/actions/runs/40835632217) | 2026-10-29T07:28:17Z |
| Job Context Contract PR | `pull_request` | [50849606052](https://github.com/beep-effect/beep-effect/actions/runs/50849606052) | 2026-12-21T16:45:08Z |
| Skills Update Train | `pull_request` | [48481430161](https://github.com/beep-effect/beep-effect/actions/runs/48481430161) | 2026-12-10T05:41:16Z |
| Storybook | `pull_request` | [50872893985](https://github.com/beep-effect/beep-effect/actions/runs/50872893985) | 2026-12-21T18:46:29Z |
| Storybook | `push` | [50875080502](https://github.com/beep-effect/beep-effect/actions/runs/50875080502) | 2026-12-21T18:58:22Z |
| Vercel Deploy | `pull_request` | [50859929989](https://github.com/beep-effect/beep-effect/actions/runs/50859929989) | 2026-12-21T17:37:48Z |

These samples establish occurrence of the named event pairs. Runner-loss
signatures, recovery, event completeness, deployment effects and parity with
previous monitor writes remain untested for them. The deployed completion
workflow in the recorded evidence covers only Check and Heavy Admit.

## Later bounded sample

A follow-up read at 22:56 UTC covered completed Check and Heavy Admit runs
created from 19:00:01 through 22:50:00 UTC on 21 December. It returned
27 Check and three Heavy Admit runs; none had a second attempt. The only red
run, [Check 50885126428](https://github.com/beep-effect/beep-effect/actions/runs/50885126428/attempts/1),
listed 50 distinct jobs and one failed job with a failed step. It supplies no
additional natural retry evidence, excludes unfinished runs and cannot
establish historical parity.

The draft and operator-only hand-merge hold remain. These observations do not
authorize activation, dispatch, induced failure or retry. Historical parity,
excluded-event/terminal coverage, competing ownership, natural monitor-class
recovery, multiple-job recovery and proposed-implementation reachability
remain open; no rollout waiver is adopted.
