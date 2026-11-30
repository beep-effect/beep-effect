---
title: "Window 6 preview breaches on wait, driven by heavy and main-push queueing"
date: 2026-11-29
kind: checkpoint
lane: "docs/ci-lane-economics-window-6-preview"
reversal: "Delete this checkpoint; the census on 2026-12-03 is the record"
---

Preview of window 6 (2026-11-26T21:10Z to 2026-12-03T21:10Z) over 2026-11-26T21:10Z to 2026-11-29T21:16:55Z, from `bun run beep ci lane-timings --window --preview --workflow check.yml --event all` at 830d940380. All 15 required contexts were present, against ruleset 10240248.

Every required context breaches on wait p95. No duration p95 breaches: the longest is Docgen at 16m36s. The queue tripwire passes, with worst shard pickup p95 at 3m13s (n=6353). Peak CI-active branches reached 9 on 2026-11-29 and stayed at 5 or fewer on earlier days, so the window never reached the 15 to 20 branch load the pass condition names.

| Required lane | Duration p95 | Wait p95, all | Wait p95, PR | Wait p95, push |
| --- | ---: | ---: | ---: | ---: |
| Check | 5m41s | 57m09s | 43m38s | 61m52s |
| Codegen Drift | 1m44s | 29m29s | 7m28s | 50m40s |
| Commitlint | 0m38s | 26m14s | 1m29s | 48m03s |
| Docgen | 16m36s | 64m58s | 48m08s | 71m50s |
| Doctest | 4m29s | 56m37s | 42m58s | 61m31s |
| JSDoc Ratchet | 3m07s | 30m27s | 8m08s | 50m35s |
| Lint | 3m19s | 29m39s | 8m21s | 51m18s |
| Nix Shell | 2m00s | 44m25s | 7m39s | 50m58s |
| Professional Desktop IPC Stdio | 3m00s | 34m38s | 8m23s | 51m27s |
| Repo Sanity | 5m54s | 32m03s | 10m17s | 53m04s |
| SAST | 2m08s | 27m53s | 3m28s | 49m04s |
| Secret Scanning | 0m37s | 26m15s | 1m45s | 48m00s |
| Security | 1m42s | 27m59s | 3m43s | 49m08s |
| Test Integration | 8m59s | 35m26s | 11m29s | 55m23s |
| Test Unit | 12m06s | 37m35s | 15m45s | 57m40s |

The pull-request series breaches only on the three heavy lanes: Check, Docgen and Doctest. The push series breaches on every lane, including lanes that run in under a minute, because a main push run waits pending in its concurrency group behind the active main run, and the active run is bounded by the heavy lanes. Push runs are about a quarter of the samples, so they set the all-events p95.

The split at the annotated events tells the same story. The pre-event segment (to 06:23:08Z on 11-29) breaches everywhere. The Effect-bump segment (to 13:24:48Z), which had lighter load, breaches only on Check, Docgen, Doctest, Nix Shell and desktop IPC. The leg-layout segment at cap 2 (to 20:47:06Z) breaches everywhere again.

Verdict: the window cannot realistically pass. Wait samples at or over 20 minutes are already near a tenth of each light lane's series, and the census allows a twentieth. Every heavy lane breaches on its pull-request series alone.

The capacity question that the window-6 checkpoint anticipated has been answered. The operator ruled "Raise to 5" on 2026-11-29, recorded in main-verdict-every-commit, and the heavy pool cap went from 2 to 5 live at 20:47:06Z. That is window event 4, annotated and not a restart, under the window-6 ruling recorded in decisions/2026-11-29-window-6-annotate-not-restart.md, which overrides the SPEC window-restart rule for this window. Events after the preview cutoff, each at its squash commit's committedAt: event 5, pin #3684 (beep-ci-406ff56f7b76), 2026-11-29T21:36:16Z; event 6, #3690 (the cap of 5 in source), 21:42:47Z; event 7, #3687 (RoutePlan registry for change-profile, coverage and lint-policy scopes), 23:15:43Z; events 8 to 11, #3689 at 23:27:55Z, pin #3694 (beep-ci-b914202e3033) at 23:28:14Z, #3681 at 23:29:16Z and #3685 at 23:29:30Z. The census on or after 2026-12-03T21:10Z splits the series at each event and reports the cap-5 segment on its own.
