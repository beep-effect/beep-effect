---
title: "P1 started; slice 2 replay published"
date: 2026-11-29
kind: checkpoint
lane: "t3/ci-main-verdict-replay"
reversal: "Set P1 back to pending and delete this checkpoint if the replay report is withdrawn."
---

P1 Implement is in progress. Slice 2 is released (decision `replay-stop-condition-lifted`) and built: `beep ci main-replay` in `@beep/repo-cli` replays a cached certainty corpus against the hosted 60-job ceiling, the heavy pool and the main concurrency group, fits the current layout over a heavy-slots × boot grid, and states the calibration error before any projection. The first report is `history/2026-11-29-merge-timestamp-replay.md` (2026-11-21..27). Next: slice 3 (the throughput layout) and slice 4 (re-dispatch) each add a `CiMainReplayScenarioId` literal and are admitted by paired deltas, not by the calibration error (decision `replay-gate-reads-paired-delta`). The policy projection at heavy cap 2 does not carry the week's heavy demand; that gap is reported, not acted on (decision `heavy-pool-stays-cap-two`).
