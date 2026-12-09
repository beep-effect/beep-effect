---
title: "SCHE-02 carries a CPU admission term: hybrid concurrency with a 4-CPU minimum run"
date: 2026-12-09
reversal: "Supersede with a new decision; the protocol's cpu key defaults off, so turning it off restores memory-only admission without a code revert."
---

Benjamin's rulings of 2026-12-08, asked once the fleet host budget was installed on every host (dankstation-ops `chg-fleet-host-budget-rollout-20261208`) and concurrent quality runs already split the host's widths (#3733):

1. **Placement.** A limit on how many heavy local runs start at once lives in `QualityScheduler`, not in T3 Code, consistent with `2026-11-09-extend-quality-scheduler`. Rejected: T3 Code admission (covers every repo but has no per-host settings), waiting for more data.
2. **Scope.** It is built as SCHE-02 plus a CPU term: root quality tasks and `yeet final-check` go through `QualityScheduler.admit`, with nested children passing through their parent's lease. Rejected: admitting root `check` alone and leaving final-check for later.
3. **Policy.** Hybrid: a host admits at most `max(1, floor(agent_pool_cpus / 4))` CPU-holding runs at once, widths are split only among admitted runs, and the rest queue. Rejected: strict "sum of `run_cpus` <= pool" (serializes every worker: tbk-worker, tom-pc-1-wsl and beep-worker all run one check at a time) and a fixed per-host count with today's split.
4. **Process.** The design is written into SPEC.md's SCHE-02 CPU section and reviewed with Benjamin before implementation.

Design review rulings, same day (SPEC.md SCHE-02 CPU section, "Settled in review"):

5. **Share at start.** A run keeps the widths it computed when admitted; a later run gets the share left at its start. Brief oversubscription during overlap is accepted; a lone run never leaves CPUs idle. Rejected: a fixed `pool / slots` share.
6. **Slot holders.** `quality-task`, `final-check-gate` and Yeet full-proof hold a slot; review-fix, publish and Cache admit on memory only. Rejected: gates only; every admitted kind.
7. **Light tasks.** A root task holds a slot only when its planned width (turbo x vitest) is at least `minRunCpus` (4). Rejected: every root task.
8. **Deadline.** CPU waits share SCHE-05's typed backpressure and its 600 s deadline (publish pushes to hosted; a plain local check keeps waiting and reports why). Rejected: no deadline; a shorter CPU-only deadline that starts at reduced width.
