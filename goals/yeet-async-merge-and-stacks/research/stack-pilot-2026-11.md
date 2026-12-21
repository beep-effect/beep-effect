# Slice D pilot record: two-layer stacks, 2026-11-13 to 2026-11-26

**Stop routine stacking.** Two stacks qualified in fourteen days. The
minimum was four. The [decision](../decisions/2026-12-21-stop-routine-stacks.md)
keeps async merge and reuse of proof for unchanged rewrites. A future
trial needs a new decision and evidence of sustained demand.

All times are UTC. The census uses the GitHub Stacks API. The pull
request timelines, final-head checks and first-parent history supply the
landing evidence.

## Clock

The pilot began November 13, when #3224 brought `yeet publish --stack-on`
to `main`, and ended November 26, 2026. The clock included the empty
first week. Week one (November 13–19) had zero qualifying stacks. Week
two (November 20–26) had two. Both served the
[text and knowledge rebuild](../../text-knowledge-stack-rebuild/README.md).

## Kill criteria

From `SPEC.md`. Any one ends routine stack use and closes the goal at
slice B.

| # | Criterion | Measured as | Fires when |
| --- | --- | --- | --- |
| 1 | Fewer than two stacks a week get used | pilot stacks in the census | fewer than four in the fourteen days |
| 2 | The median stack waits more than two review windows | each pilot stack's window wait | the median is above 40 minutes, two windows at the 20-minute default |
| 3 | A stack needs an agent-side force-push to land | a pilot stack that landed only after a lane force-pushed or rebased a published branch, ran `gh stack rebase`, `sync`, `modify`, `submit` or `push`, or after someone pressed the browser's "Rebase stack" for it | one stack |

**Census.** `GET /repos/beep-effect/beep-effect/stacks` (API version
`2026-03-10`) is the count of record. A pilot stack is one created inside the
clock on base `main` whose two layers each carry a lane's own change. The
test stack (#3052), the probe stacks (#3150, #3156, #3159, #3238, #3239) and
the acceptance stack (#3190) do not count, and neither does this record's
own stack (#3244), whose two layers are the record itself. A stack that is unstacked
or closed with nothing merged is listed with its reason and does not count
as used.

**Window wait.** The minutes during which a review window was the only thing
holding the stack. It runs from the moment every other gate criterion was met
on both layers (required checks complete on the final heads, no draft, no
unresolved thread except the lane's own hold thread) to the moment the later
of the two windows elapsed. It is zero when both windows had already elapsed
by then. `yeet merge-gate <top> <sha> --dry-run` prints each layer's window
age, and the hold reason `review-window` when the window is what holds.

## Pilot stacks

The December 21 read of every page returned ten stacks. The test stack
#3052 predates the clock. Five used throwaway bases (#3150, #3156,
#3159, #3238 and #3239). The two remaining exclusions are the acceptance run and this
record's probe, described below. Both qualifying pairs merged in full.

| Stack | Linked | Dependency | Parent merged | Layer merged | Window wait | Main Check runs |
| --- | --- | --- | --- | --- | --- | --- |
| #3450 | Nov 20 09:57:30 | #3449 bound identity entries to the term registry and codec added in #3439 | #3439 on Nov 23 02:50:55 at `0b8fef9171` | #3449 on Nov 23 07:23:44 at `ac77308b10` | 0 min | 2 |
| #3517 | Nov 23 10:17:37 | #3516 built the annotation layer on the text anchors from #3511 | #3511 on Nov 23 14:21:14 at `c660085fda` | #3516 on Nov 23 22:32:54 at `c402896ccd` | 0 min | 2 |

Each pair landed bottom-up. Each parent was already on `main` when the
upper layer reached its final head. GitHub recorded automatic base changes
on #3449 at 02:50:57 and #3516 at 14:21:17 on November 23. No timeline
for those four PRs records a force-push. The two final parent heads
(`419e7aa701` and `10c4ed9a6e`) are ancestors of their respective layer
heads (`d2c65a37f4` and `85fc8d4835`). Both layers also merged updates
from `main`. Five other commits landed on `main` between the first
pair's merges and eight between the second pair's merges.

### Review windows and other holds

The median window-only wait was zero minutes. The parent had merged in
each case. The layer was ready before its final push, and finishing
Commitlint on that head gives a conservative upper bound for the push.
Even adding twenty minutes to that bound leaves required checks running.

| Layer | Ready | Final Commitlint finished by | Window elapsed by | Required Heavy / Check still running until |
| --- | --- | --- | --- | --- |
| #3449 | Nov 22 02:32:48 | [Nov 23 05:39:22](https://github.com/beep-effect/beep-effect/actions/runs/45118931453/job/137508008797) | 05:59:22 | [06:14:04](https://github.com/beep-effect/beep-effect/actions/runs/45118931453/job/137509822323) |
| #3516 | Nov 23 19:08:50 | [Nov 23 19:27:21](https://github.com/beep-effect/beep-effect/actions/runs/45249004306/job/137953346868) | 19:47:21 | [20:02:24](https://github.com/beep-effect/beep-effect/actions/runs/45249004306/job/137954374015) |

Neither lane filed its local gate output. The exact hold reasons and why
the authors chose separate reviews are unknown. The #3516 author reported
fixing a test that pinned the previous release. The gap between merges
includes new pushes and checks, so it cannot measure a window hold.
Neither pair shows evidence of an agent-side force-push. Usage alone
settles the decision.

### Main run census

The workflow-runs API returned one event per squash when filtered by
`check.yml`, `event=push`, `branch=main` and the full `head_sha`. That is
two runs per pair, including the separate probe. The count includes runs
that started even if they later stopped.

| PR | Squash | Check run | Created in 2026 (UTC) |
| --- | --- | --- | --- |
| #3241 | `07c88c1c42` | [43401377513](https://github.com/beep-effect/beep-effect/actions/runs/43401377513) | 11-13 09:26:45Z |
| #3243 | `4fc0207a4b` | [43407658396](https://github.com/beep-effect/beep-effect/actions/runs/43407658396) | 11-13 10:14:25Z |
| #3439 | `0b8fef9171` | [45102554302](https://github.com/beep-effect/beep-effect/actions/runs/45102554302) | 11-23 02:51:22Z |
| #3449 | `ac77308b10` | [45130778550](https://github.com/beep-effect/beep-effect/actions/runs/45130778550) | 11-23 07:23:49Z |
| #3511 | `c660085fda` | [45193303808](https://github.com/beep-effect/beep-effect/actions/runs/45193303808) | 11-23 14:21:21Z |
| #3516 | `c402896ccd` | [45280733246](https://github.com/beep-effect/beep-effect/actions/runs/45280733246) | 11-23 22:32:59Z |

## Excluded reference stacks

| Stack | Parent, layer | Opened to merged | Landed | Rewrites (cause) | Window wait | `main` Check runs | Gate holds | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| #3190, slice C's acceptance run | #3188, #3189 | 2026-11-13 03:23Z to 04:40Z, 77 minutes | from the top, one push, `238dc10536` and `b634505651` | 0 | 0: the windows elapsed at 04:05Z and 04:11Z, hosted CI finished at 04:39Z | 1 | `stack-below-top` (a dry run on the parent), `required-pending`, `threads-unresolved` (the lane's own hold threads) | both layers were code; each lane pushed once after review, which restarted both windows; record in [`../history/2026-11-13-slice-c-stack-landed.md`](../history/2026-11-13-slice-c-stack-landed.md) |
| #3244, this record's own stack | #3241, #3243 | linked Nov 13 07:13:15, parent merged 09:26:39, layer merged 10:14:21 | bottom-up via `merge-gate 3241 --alone`, then an ordinary merge | 1 cascade on #3243 at 09:26:45 | #3241 waited 10 min, #3243 waited at most 16 min 41 s | 2 | #3241 reported `stack-below-top`, `review-window-open`, `required-pending` and a `skills-lock.json` conflict with #3225. #3243 had the lane's own hold. | The layers recorded the pilot itself. |

#3243's last commit `0246a8dea3` was authored on November 13 at 09:51:16.
The final required Repo Sanity job finished at 09:57:26. The owner
released the hold at 10:14:07 after the window elapsed. That puts the
window-only wait at no more than 16 minutes 41 seconds. The probe is
excluded from both usage and the median.

## Does GitHub restack a layer when the trunk moves?

The observed trunk moves did not trigger an automatic restack. The
throwaway probes and #3244 distinguish a rewrite immediately after a
parent merged alone from a later move of the trunk. The two qualifying
pairs show that GitHub can also retarget the base without rewriting
the head. One earlier rewrite remains unattributed.

| Case | Stack | Trunk | Trunk moves watched | Rewrites that followed |
| --- | --- | --- | --- | --- |
| Unmerged, two layers, ready | #3190 | `main` | 11 pushes in 77 minutes | 0 |
| Unmerged, two and three layers, drafts | #3238, #3239 | throwaway | 1 direct push, watched for 3 minutes | 0 |
| Lower layer merged alone, one layer left: the `--alone` shape | #3238 | throwaway | 4: a pull request merge 1 second after the cascade, a second pull request merge, 2 direct pushes | 0 |
| Lower layer merged alone, two layers left: the stack test's shape | #3239 | throwaway | 3: a pull request merge, 2 direct pushes | 0 |
| Lower layer merged alone, one layer left | #3150 (#3149) | throwaway | 1: stack #3159 merged into the base 105 seconds before #3149 did | 0 |
| Lower layer merged alone with `--alone`, one layer left | #3244 (#3243) | `main` | 4 after the cascade (#3252, #3253, #3228 and #3242) | 0 |
| Lower layer merged alone, two layers left | #3052 (#3050, #3051) | `main` | 1: #3041 at 02:53:40Z on 2026-11-10 | 1, at 02:54:20Z, not attributed |

### The probe, 2026-11-13

- A throwaway base, `probe/stack-d-base`, cut from `main` at `90f65cef7b`.
  No ruleset targets it and no workflow runs on a pull request to it, so
  nothing reached `main` and no runner was spent.
- Six docs-only draft pull requests, one commit each through the contents
  API: #3232 and #3233 (stack #3238), #3234, #3235 and #3236 (stack #3239),
  and #3237, unstacked, to move the base the way a landing pull request does.
- 06:51:59Z: one direct push to the base with both stacks unmerged. Three
  minutes later no layer had a `head_ref_force_pushed` event.
- 06:55:13Z and 06:55:18Z: #3232 and #3234 were merged alone through
  `merge-async`. The cascade followed each in 4 to 5 seconds, on drafts as on
  ready pull requests: `automatic_base_change_succeeded` and then
  `head_ref_force_pushed` on the layer above, and `head_ref_force_pushed`
  alone on the third layer. Cascade commits are unsigned and committed under
  the author's own no-reply address, as in the stack test.
- #3234's merge moved the base one second after #3233's cascade. The base
  then moved three more times: #3237 merged at 06:55:52Z, and direct pushes
  landed at 06:57:42Z and 06:59:50Z. The three remaining layers were flipped
  ready at 06:57:38Z, so the last two moves found them ready.
- Each layer still showed exactly one `head_ref_force_pushed`, the cascade,
  when the probe closed. The second rewrite in the stack test came 40 seconds
  after its trunk move.

### What that leaves of the second rewrite in the stack test

- It is the only rewrite that followed a trunk move in any case above, and
  that move was the only one its stack saw while partially merged. The same
  shape on `main` on 2026-11-13, with the moves attributed, saw none.
- Its commits differ from a cascade's. They are committed by GitHub and
  signed, where a cascade's are unsigned and committed under the author's
  address. So it was a different server-side operation from the cascade. The
  timeline credits the shared login.
- GitHub's troubleshooting page for stacked pull requests gives two remedies
  when the trunk has moved ahead: `gh stack rebase` followed by
  `gh stack push`, or the "Rebase stack" button in the merge box. It
  describes no automatic rebase for that case.
- The organization's audit log is not available on this plan
  (`GET /orgs/{org}/audit-log` answers 404), so no person or session can be
  named. The likeliest cause is "Rebase stack" pressed on the shared login.
  That stays an inference.

On `main`, 2026-11-13: #3241 merged alone at 09:26:39Z. GitHub retargeted
#3243 at 09:26:41Z and force-pushed it at 09:26:45Z. `main` then stood still for
20 minutes. #3252 landed at 09:46:57Z, and three minutes later #3243 still
had one `head_ref_force_pushed` event, the cascade. Three more commits
reached `main` before #3243 merged as `4fc0207a4b` at 10:14:21Z. Its
timeline still shows only that first rewrite. The lane made an ordinary
push to finish the record, which restarted its review window.

## What this record's own stack showed

Stack #3244 was the first run of `--stack-on`, `--alone` and the cascade
through the merged tooling, by a lane other than the one that built it. Its
two layers are this record, so it is a probe and does not count.

- **`--alone` and the cascade work.** `merge-gate 3241` without the flag held
  as `stack-below-top`. With it the gate merged #3241 as `07c88c1c42`. The
  cascade replayed only the layer's own commit, although the parent had
  pushed three times after the layer was cut and the layer had never merged
  the parent's branch. The lane adopted the new head with `git switch -C`.
  Nobody force-pushed.
- **The review window did not carry across the cascade.** The layer's
  patch-id was the same before and after, and the new tree is exactly the old
  commit replayed on the new base. The window still restarted at the force
  push (09:26:45Z) instead of running on from the ready flip (07:42:29Z). The
  head-move classifier also requires the new base to contain everything the
  layer's old base had, and the parent had changed its own lines after the
  layer was cut: two review fixes and one dropped step. Merging the parent's
  branch into the layer would not have helped, because a merge commit fails
  the same classifier. So a bottom-up landing keeps its window only when the
  parent does not change after the layer is cut. Otherwise it costs the layer
  one more window.
- **The sibling comment was wrong for the cascaded layer.** Seven seconds
  after the cascade the gate told #3243 to merge `origin/main` and predicted
  conflicts in five files, read from the head the layer had just left. #3254
  fixes that.
- **Label and Heavy on the layer.** The layer's own diff was one Markdown
  file. It got `ready-for-heavy` because the range above `main` held the
  parent's `skills-lock.json` change. Its Heavy Admit run ran only the
  admission job, with every `Heavy / *` lane skipped.
- **The trunk went red under an open stack.** `--stack-on` read `main` green
  at 07:11Z. At 07:16Z `Heavy / Coverage Regression` failed on `main`. It is
  not a required context, so a merge from the top could still have tolerated
  it. A required red would have left `--alone` with `--relaxed` as the only
  way down.
- **A draft is not a hold.** The shared login flipped both layers ready at
  07:42Z, before the layer's content was final. The hold threads kept them
  from merging.
- **The parent was pushed four times after it opened.** Once for the
  `skills-lock.json` hash that a one-line skill edit needs; once for a review
  fix, which also recomputed that hash after `main` had moved; once to merge
  `main` when #3225 rewrote the same hash line, the only base conflict; and
  once for a second review fix. The last three restarted the window. None of
  this came from the stack: the skill edit and its lock would have cost an
  ordinary pull request the same. The step moved to #3254.

## The two items slice C left for the pilot

| Item | State | Reason |
| --- | --- | --- |
| A base-conflict row on a layer says "merge `origin/main`" | fixed in #3254 | the row is an instruction, and on a layer it is the wrong one |
| A docs-only layer on a code parent is labelled `ready-for-heavy` | left as is | it costs one Heavy Admit run whose jobs skip |

**The base-conflict row before #3254.** The monitor built the row from the
run's base, and for a layer that is the trunk, because Yeet's `--base` keeps
meaning the trunk. The row therefore reads `base conflict with origin/main`
and the settle line reads `merge origin/main and push`. GitHub computes a
layer's conflict against the parent's branch. Merging `main` into the layer
does not clear that conflict. It puts `main`'s changes into the layer's diff
until the parent catches up, and the next poll writes the row again on the
new head. `references/merge-loop.md` tells the owner that the row is the
instruction, and `AGENTS.md` makes it unconditional. This record's own stack met the same fault in the sibling comment, as the section above says. #3254
corrects the row, the settle line and the comment, and adds the layer
exception to `AGENTS.md` and the yeet skill.

**The label on a docs-only layer.** `yeet publish` decides the label from the
whole range above `main`, so a docs-only layer on a code parent gets it. In
hosted CI the label does not start a Heavy matrix on such a layer: Change
Profile reads the layer's own diff, because a layer's `pull_request.base` is
its parent's head, and both the Check run and the label's Heavy Admit run
then set `verdict=skip-satisfied`. The stack test's three hand-labelled
docs-only layers showed exactly that, and all three merged through the
ruleset. The cost is one Heavy Admit run whose jobs skip. Deciding the label
from the layer's own paths would save that run and add a second diff range
to the label step. This record's own layer, #3243, showed the same on
2026-11-13. Revisit it if a pilot row shows a labelled docs-only layer
running a Heavy lane or holding on a required `Heavy / *` context.
