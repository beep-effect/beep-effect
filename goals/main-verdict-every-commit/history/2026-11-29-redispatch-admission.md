# Re-dispatch admission gate on 2026-11-21..27: refused at the cap-2 pair

Slice 4 (HOST-01 c). The replay gate ran before any workflow was built. Re-dispatch passes every percentile
bound. It fails the cap-2 rule, because it offers the heavy pool more work. No re-dispatch job or subcommand is
built. The `redispatch` replay scenario lands so that a later capacity decision can re-read the gate.

## Scenario

`redispatch` is the throughput layout (slice 3, now on `main`) plus the re-dispatch policy the PLAN describes:

- A main run's completion inside the window is the trigger, like the `workflow_run` trigger of
  `rerun-runner-loss.yml`.
- When the group then has no waiting main run, the newest non-docs main commit that has arrived and has no
  verdict is re-run into the free waiting place. If nothing is running, it is admitted at once.
- Each commit is re-dispatched at most `CI_MAIN_REPLAY_REDISPATCH_ATTEMPTS` (2) times.
- A re-dispatched run waits like any other main run. A newer push replaces it under GitHub's own group rule.
  Re-dispatch never cancels a run and never takes the waiting place from a pending run.
- No re-dispatch is made after the window ends.

Each projection now also reports the main re-dispatches it made and its offered heavy demand. Offered heavy
demand is the heavy job-hours per day of every admitted in-window run, started or still queued at window end.
Decision `cap-two-pair-reads-heavy-demand` reads that number at the cap-2 pair.

## Replay

Same cached corpus as slices 2 and 3 (`corpus-2026-11-21_28.json`, not re-captured, no GitHub reads):

```sh
bun run beep ci main-replay --corpus ~/.cache/beep/main-verdict-replay/corpus-2026-11-21_28.json \
  --calibration-heavy-slots <h> --calibration-boot-minutes <b> --json
```

Paired deltas at the fit and its four neighbours (redispatch minus `current-layout @ calibrated`, same
capacity):

| Heavy slots, boot | PR first-wave pickup p95 | Heavy wait p95 | Heavy wait p50 | Main verdicts | Re-dispatches | Offered heavy job-h/day |
| --- | --- | --- | --- | --- | --- | --- |
| 5, 7 (fit) | −0.03 min | +0.85 min | +0.17 min | 85 → 129 | 128 | 23.38 → 26.78 (+3.41) |
| 4, 7 | +0.14 min | 0 | +0.43 min | 67 → 107 | 107 | 22.26 → 25.25 (+3.00) |
| 6, 7 | +0.31 min | −0.67 min | 0 | 92 → 132 | 126 | 23.86 → 26.97 (+3.11) |
| 5, 6 | −0.03 min | +0.50 min | +0.47 min | 90 → 134 | 129 | 23.80 → 27.11 (+3.30) |
| 5, 8 | +0.03 min | +0.70 min | +0.30 min | 81 → 120 | 119 | 23.16 → 26.06 (+2.90) |

The cap-2 pair (redispatch at heavy 2 minus `current-layout @ policy`, at each boot of the neighbourhood):

| Boot | PR first-wave pickup p95 | Heavy wait p95 | Heavy wait p50 | Main verdicts | Re-dispatches | Offered heavy job-h/day |
| --- | --- | --- | --- | --- | --- | --- |
| 7 (fit) | 0 | 0 | 0 | 13 → 13 | 11 | 18.22 → 18.22 (0) |
| 6 | 0 | 0 | +4.90 min | 14 → 19 | 18 | 18.41 → 18.69 (+0.28) |
| 8 | 0 | 0 | 0 | 8 → 8 | 6 | 17.99 → 17.99 (0) |

## Verdict: refused

| Condition | Result |
| --- | --- |
| PR first-wave pickup p95 paired delta ≤ 1 min at the fit and its four neighbours | Pass. Worst is +0.31 min (6, 7). |
| Heavy-wait p95 paired delta ≤ 1 min at the fit and its four neighbours | Pass. Worst is +0.85 min (the fit). |
| Cap-2 rule (1): pickup p95 delta ≤ 1 min | Pass. 0 at every boot. |
| Cap-2 rule (2): offered heavy demand no greater than the baseline arm | **Fail.** At boot 6, offered demand grows by 0.28 job-hours a day. |
| Cap-2 rule (3): literal heavy-wait p95 delta ≤ 1 min | Pass, but read beside (2) only. |

The boot-7 and boot-8 cap-2 rows pass (2) only by accident. Each of their 11 and 6 re-dispatches waited and was
replaced by a newer push before it ran, so none was admitted. When the queue lets one through (boot 6), it adds
a whole Check run's heavy jobs to a pool that already diverges. Re-dispatch exists to add main runs, so any
admitted re-dispatch adds heavy work. The rule's own text covers this case: "a slice that adds heavy jobs which
stay queued fails it". At the fit, the added work is 3.4 heavy job-hours a day, about 15% more than the current
layout. Started heavy slot-hours rise from 23.3 to 26.7.

## Residual: an operator money question

Re-dispatch works where heavy capacity allows it. At the fitted effective capacity of 5, it lifts the projected
main verdict rate from 44.3% (85 of 192) to 67.2% (129 of 192), and costs about 3.4 heavy job-hours a day. PR
pickup and heavy-wait p95 stay within 1 min. At the policy cap of 2, the week's heavy demand does not fit even
without re-dispatch. Re-dispatch cannot be admitted there without adding demand to a queue that never drains.

Under decision `heavy-pool-stays-cap-two`, the residual goes to the operator: heavy capacity above cap 2 (or a
larger runner class), sized against the scorecard's post-diet heavy-queue residual. If the operator raises the
cap, re-run this gate at the new policy cap with the commands above. The `redispatch` scenario is already in
`beep ci main-replay`, and a pass then admits the slice as the PLAN describes: a separate job on the
`rerun-runner-loss.yml` `workflow_run` trigger, a re-dispatch subcommand with its decision tests, and a
kill-switch repository variable.

## Not covered

Everything in the slice-2 report's "Not covered" list still applies. Two items matter here:

- **Re-run duration.** A re-dispatched run replays its commit's template jobs at recorded wall time. A real
  re-run of a cancelled run may hit warmer caches.
- **The real trigger.** The model makes a re-dispatch only at a main completion inside the window. The real
  trigger also fires when a waiting run is cancelled. In that case a newer pending run always exists, so the
  real job would refuse it too.
