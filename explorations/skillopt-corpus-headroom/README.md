# SkillOpt Corpus Headroom

## Status

<!-- BEGIN GENERATED: EXPLORATION STATUS -->
Stage: `decompose`
Status: `active`
<!-- END GENERATED: EXPLORATION STATUS -->

Source: [`ops/manifest.json`](./ops/manifest.json)

## Spark

The harness-evidence-ledger rerun showed that the SkillOpt corpus cannot
separate a better skill from noise at Opus 5.5. The 2026-11-10 review found a
question underneath that one: nobody had measured whether the skill changes
the model's output at all.

## Next Open Question

How large must a corpus be, and which rule families must it cover, for the
measured skill effect to hold beyond the 12 archived tasks?
[`goals/skill-lane-probe`](../../goals/skill-lane-probe/README.md) returned
Effect on 2026-12-23 and fired the corpus-sizing gate in [`MAP.md`](./MAP.md).
Its [findings](../../goals/skill-lane-probe/history/FINDINGS.md) give the
effect size and the variance to size from.

## Read This First

1. [`ops/manifest.json`](./ops/manifest.json) - machine state: stage, status, open questions.
2. [`BRIEF.md`](./BRIEF.md) - the shaped pitch for the first probe, and the lane-probe addendum.
3. [`MAP.md`](./MAP.md) - the two graduated goals and three gated follow-ups.
4. [`DECISIONS.md`](./DECISIONS.md) - the park, the unpark and the grilling log.
5. [`RESEARCH.md`](./RESEARCH.md) - the native eval harness and the in-repo bricks.
6. [`CAPTURE.md`](./CAPTURE.md) - the original evidence and the 2026-11-10 review.

## Trail

- 2026-12-23: `skill-lane-probe` closed with the verdict Effect and fired the
  corpus-sizing gate, reopening this packet at `decompose`. The pilot's
  activation signal did not reproduce.
- 2026-11-13: `skill-effect-probe` closed Insensitive and fired the
  activation gate, reopening this packet at `decompose`. The operator chose
  the lane probe first; four design questions were settled and it graduated
  as `goals/skill-lane-probe`.
- 2026-11-10: operator review found the packet stale (trainer retired in
  PR #1898, deferred candidates tombstoned) and its diagnosis too coarse.
  Unparked, researched, grilled, shaped and graduated into
  `goals/skill-effect-probe`. Three follow-ups stay gated in the map.
- 2026-10-01: packet opened and parked from the harness-evidence-ledger close
  (PR #1362).
