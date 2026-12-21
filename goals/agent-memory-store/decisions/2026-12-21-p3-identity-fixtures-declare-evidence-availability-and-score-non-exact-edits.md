---
title: "P3 identity fixtures declare evidence availability and score non-exact edits"
date: 2026-12-21
reversal: "Replace the declared synthetic fixture with a newly labelled public goals replay and record both measurements"
---

Labeller: the agent-memory-store-p3 implementation lane, for every synthetic
fixture in WriteIdentity.acceptance.test.ts, ObservationLog.test.ts and the P3
write-path tests. Six synthetic strata are split, merge, move+edit, reorder,
duplicate and paraphrase. Each has 512 non-exact true continuations and 512
independent rewrites. A split's retained child and a merge's retained source
claim are the continuation target; siblings are new claims. Before measurement,
every fifth true continuation is assigned no capture or handle (103/512);
others alternate captured operation and explicit handle. Independent rewrites
have no such evidence. We report abstention separately and do not treat
similarity candidate edges as continuation. This measures the declared evidence
availability envelope; it does not estimate capture coverage in real sessions.
The delete-and-rewrite control has 1,100 independent rewrites. No do-nothing
exact matches enter the AC-4 stratum denominator.

The near-duplicate negative sample has 1,010 distinct pairs whose goal id, path,
version and value differ. A reorder of the same tokens is a positive advisory
control. These tests are synthetic regression measurements, not a substitute
for the original spike's private data or a population-general false-flag claim.

The strengthened near-duplicate regression fixes four identifier strata before
its final measurement: count, path, version and symbol. Each pair changes only
that identifier token while retaining the same four-token context, instead of
changing every identifier at once. This makes boilerplate collisions visible.
Candidate similarity fuses token Jaccard (0.7) and character-trigram Jaccard
(0.3), with a 0.5 candidate threshold; it remains advisory at every score.
