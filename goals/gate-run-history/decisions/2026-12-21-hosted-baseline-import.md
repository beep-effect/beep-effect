---
title: "Import hosted baselines explicitly and retain their evidence by merge base"
date: 2026-12-21
reversal: "Remove the baseline command and snapshot reads; keep the additive SQLite table until a separately tested data migration."
---

P4 reuses MainFeed and its bounded first-parent lookup over hosted main push runs. The explicit gate baseline command takes task-outcomes job suffixes; no network runs on the verdict path. Schema version 3 adds an additive baseline snapshot table keyed by merge base, gate, subject and original report run id. Each hosted report, observations, retention and snapshot commit in the existing no-yield transaction. Snapshots remain outside ordinary history pruning so importing another merge base cannot silently erase the lane's comparison evidence. Closest hosted head wins; reports at that head on the selected input contribute retry evidence. The carrier head and main branch override cached report metadata. Ordinary imports remain idempotent on original run id. Existing schema and run rows are retained; reversal needs no destructive migration.

`HistoryAnswer.baselineDistance` is an optional count, defaulting to none when
older persisted answers decode. It carries the ancestor selection notice
separately from `baseline`, which remains an absence reason. The console renders
one baseline notice and preserves its existing budget and verdict behavior.
