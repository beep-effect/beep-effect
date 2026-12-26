# CI Under Five Minutes Plan

## Status

Status: `complete`

## Phases

| Phase | Status | Goal | Exit criteria |
| --- | --- | --- | --- |
| P0 Research | complete | Measure every job, find each cause, settle the rules. | [`research/measurements-2026-12-24.md`](./research/measurements-2026-12-24.md) and D1 to D12. |
| P1 Implement | complete | Steps 1 to 10 below. | Every job that outlives great-deletion has a 3:30 median cold, as far as 70 hosted jobs allow. |
| P2 Verify | complete | Step 11, after great-deletion phase 5. | The acceptance criteria in `SPEC.md` hold. |
| P3 Yeet: PR to mergeable | complete | Drive each pull request through yeet. | Required checks green and no open review thread. |
| P4 Close | complete | Reflection and closeout. | #3980 records the closeout. After it merges, `goals completion refresh` must print verified before the folder goes. |

## Steps

The p95 column is the job today. Expected results are estimates until a hosted
run confirms them.

| Step | Status | Change | p95 today |
| --- | --- | --- | --- |
| 1 | complete | Open this packet and close ci-lane-economics. | |
| 2 | complete | Turn off Bun's file cloning on the install step (#3867). The fleet install drops from 77 s to 6 s, so the `@alchemy.run/aws` patch stays. | five jobs |
| 3 | complete | Cut hosted setup (#3868): an install-script allowlist, a pinned poppler package, the CI binary for jobs that run one small command. | every job |
| 4 | complete | Repo Sanity (#3885): speed up the classifier differential test, then run the other steps side by side. The first full hosted run took 3:08. | 8:06 |
| 5 | complete | Lint Policy (#3877): one process for the package laws, no scans that Repo Sanity already runs. Its own full run took 4:36, so no split yet. | 9:55 |
| 6 | complete | Cheaper work first (#3884): a faster example check in Docgen, a wider Check, parallel Doctest. Cold, Check took 2:11 and Doctest 3:22. Coverage Regression recounts in a few warm processes (#3887) and takes 1:36 to 1:39. Docgen runs on three fleet machines (#3890); the slowest took 3:05. | 12:52, 7:44, 5:42, 5:27 |
| 7 | complete | Test Unit: compiler fixtures built once per file (#3880), then cheaper coverage, 17 repo CLI shards and 13 package bins (#3898). In the first full run of that layout the shards took 3:01 to 4:42 and the bins 2:39 to 4:10. A green run of it has 52 hosted jobs. | 9:46, 16:57 paired |
| 8 | complete | Property Laws (#3895): fix the selector, then split. The pull-request slices take 2:14 to 3:32. The nightly is a matrix of 19 slices; the slowest took 3:41. | 6:38, 34:55 nightly |
| 9 | complete | Fleet Missed-Event Check (#3888): two short jobs around the five-minute gap. The longest took 1:34. Cache Warm is deleted. | 6:25 |
| 10 | complete | Add the four-minute budget check: `beep ci job-budget`, once a day over the finished runs of every workflow. A run by hand on 2026-12-26 was red for eight jobs, all of which steps 8 and 11 had already replaced. (The first daily run, on 2026-12-25, named 13.) Their old names stay in its window until about 2026-12-28. | |
| 11 | complete | After great-deletion phase 5: 14 repo CLI shards and eight package bins instead of 17 and 13, one shard per job on `main` too, a kill limit of at most seven minutes on every job that is not a deploy (#3945). Each shard job divides the CLI tests itself, by saved timings (#3957). A connection that GitHub does not answer ends after 20 s (#3961). The 26 full runs from #3945 on meet the target; the README has the figures. | 11:01 |

## Order Rules

- Make a job cheaper before splitting it. A split pays checkout and setup again.
- Before each split, count the hosted jobs of a full pull-request run. The
  ceiling is 70.
- Measure a lever on a hosted run before the next step builds on it.
- Set a kill limit on a lane only after its measured times fit under it.

## Neighbours

| Work | What it changes | Rule here |
| --- | --- | --- |
| [great-deletion](../great-deletion/README.md) | Removes the citation, labs, Nix, Storybook and desktop jobs, and shrinks the repo CLI. | Do not tune what it deletes. |
| Pull request #3861 | Cheaper `schema-idioms-command` and `ci-runner-security` tests. | Leave those two files alone. |
| Pull request #3862 | Dependency catalog and lockfile. | Merge `main` after it lands and before step 2's lockfile change. |

## Verification Commands

```sh
test "$(wc -m < goals/ci-under-five-minutes/GOAL.md)" -le 4000
jq . goals/ci-under-five-minutes/ops/manifest.json
git diff --check -- goals/ci-under-five-minutes
```

## Closeout Checklist

1. Write a reflection with the `/reflect` skill in `history/reflections/`.
2. Run `bun run beep lint reflection-artifacts`.
3. With the final pull request open, run
   `bun run beep goals set-status ci-under-five-minutes completed-retained`.
4. After the merge, `bun run beep goals completion refresh --slug ci-under-five-minutes`
   must print verified.
5. Delete the packet, as D4 rules.

## Checkpoints

<!-- beep:decisions:begin -->
_Generated from [`decisions/`](./decisions/) by `bun run beep goals decisions write --slug ci-under-five-minutes`; add a `kind: checkpoint` file there, never edit this block._

_No checkpoint files yet._

<!-- beep:decisions:end -->
