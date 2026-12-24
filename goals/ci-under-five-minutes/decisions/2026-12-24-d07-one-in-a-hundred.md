---
title: "D7. Jobs are sized for 3:30 and one in a hundred may run over"
date: 2026-12-24
lane: "goals/ci-under-five-minutes"
reversal: "Restate the share, the hard maximum and the kill limit in SPEC.md"
---

Question: the first rulings asked for every job under 5:00 in twenty runs in a row, at a 3:30 median. Can GitHub's
runners do that?

Answer: no, so the rule changes. Jobs are sized for a 3:30 median. Across the twenty main runs at least 99 of 100 green
first-attempt jobs are under 5:00 and none is over 6:00. The automatic kill is seven minutes. Deploy jobs keep a longer
limit.

Evidence: 1,388 green first-attempt sharded Test Unit jobs since 2026-12-10, each compared with the median of its own
shard on the same day. The ratio is 1.28 at p95, 1.41 at p99 and 1.60 at most. At a 210 s median 0.72% of jobs pass
300 s and the slowest takes 336 s. If 60 jobs per run sat at that size, twenty clean runs would have a 0.02% chance.
One cancelled job ran on a machine two to three times slower in setup and is not in the sample.

Rejected: 3:00 with no exceptions, which the repo CLI tests probably cannot reach before great-deletion phase 7; 3:30
with no exceptions, which would probably never be provable.
