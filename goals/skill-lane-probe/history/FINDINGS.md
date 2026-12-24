# Findings, 2026-12-23

## 1. Verdict against the rule: Effect

The rule is the Decision Rule in [`SPEC.md`](../SPEC.md), on `main` since
2026-11-13 and not edited since. Its outcomes are checked in order:

| Check | Requirement | Result |
| --- | --- | --- |
| Incomplete | fewer than 10 tasks with 5 counted runs in both cells | no: 12 of 12 are complete |
| Detected | `p < 0.05`, 100,000 relabelings, seed 20261113 | yes: `p = 0.00001`, the smallest value the test can give |
| **Effect** | detected and `D >= 0.10` | **yes: `D = 0.151`** |

Loading `schema-first-development` raised the mean lane fraction from 0.511
to 0.662. The interval, which does not decide, is 0.120 to 0.181
(`SE` 0.015).

Consequences fixed by the rule:

- the source exploration reopens at `decompose` to size a corpus from the
  measured effect and variance;
- there is no prune proposal;
- the SkillOpt tombstones and the retirement disposition are unchanged.
  Nothing here restarts a trainer.

Records, commands and the per-task table are in
[`p2-scored-run/`](./p2-scored-run/README.md).

## 2. The effect sits in two of the four families

| Family | B | C | D | p, Holm-adjusted |
| --- | ---: | ---: | ---: | ---: |
| fn-schema | 0.456 | 0.757 | +0.301 | 0.00004 |
| getsomes-struct | 0.215 | 0.458 | +0.243 | 0.00004 |
| normalization | 0.642 | 0.684 | +0.042 | 0.371 |
| null-return | 0.733 | 0.750 | +0.017 | 0.677 |

- All 6 tasks of the first two families gained between 0.205 and 0.333.
- The other 6 tasks moved between -0.023 and +0.087. No effect was detected
  in either of their families, which is not evidence that there is none.
- **Generalisation line, no verdict attached:** the family-clustered interval
  is -0.076 to 0.377 and includes zero. The result covers these 12 tasks. It
  does not say that a fifth rule family would gain.

## 3. What changed in the output

Mean lane scores, exploratory:

| Lane | B | C |
| --- | ---: | ---: |
| completion | 0.659 | 0.763 |
| schema-first | 0.686 | 0.869 |
| tsgo | 0.615 | 0.744 |
| Biome | 0.967 | 1.000 |

- **fn-schema:** 15 of 15 cell B runs exported a bare `S.Struct` where the
  rules ask for a class schema; 0 of 15 cell C runs did.
- **getsomes-struct:** 10 of 15 cell B runs used the forbidden `R.getSomes`,
  against 3 of 15 in cell C. `@beep/utils` was imported in 6 cell C runs and
  in no cell B run.
- **One loss:** the required export `extensionOf` on
  `sfv4-normalization-001` was missing in 1 of 5 cell B runs and 5 of 5 cell C
  runs. The kept files show that those runs replaced the old helper with the
  schema decoder and did not keep its name. The task prompt asks to preserve
  the accepted input behavior but does not say that `extensionOf` must stay
  exported. The skill tells agents not to write helpers parallel to a schema,
  which is a likely reason, not a tested one. A sized corpus should name every
  export it checks for in the prompt.
- **The ceiling found by the first probe still holds.** 2 of 60 cell C runs
  and 0 of 60 cell B runs passed all lanes. No fn-schema run in either cell
  used `Fn(...)` with `.implementSync`. The skill moves runs closer to the
  contract; it rarely completes it.

The checks measure this repository's own idioms, and the skill teaches those
idioms. The result says the skill makes Opus 5.5 follow them more often than
the Code Laws alone do. It does not measure general code quality.

## 4. Fired rate and cost

- The skill fired in 55 of 60 cell C runs: 0.917 [0.846, 0.987]. That is
  above the 0.8 gate, so the pilot signal (17 of 24, 0.71) did not reproduce.
  3 of the 5 runs where it did not fire are on `sfv4-getsomes-struct-002`.
- Over fired cell C runs only, `D` is 0.172. The runs that did not fire count
  in the verdict, as the rule requires.
- The skill costs time: 11.8 turns against 9.4, 55 seconds against 44, and
  0.276 against 0.193 USD-equivalent per run.

## 5. Inputs for corpus sizing

- Difference: 0.151 overall; about 0.27 in the two families that moved and
  0.03 in the two that did not.
- Run-to-run standard deviation inside a task and cell (root mean square over
  tasks): 0.049 in cell B and 0.110 in cell C. The skill also makes results
  more variable.
- More runs per task will not narrow the family-clustered interval much. More
  rule families would.

## 6. Limits and disclosures

- **A 12-run rehearsal was seen first.** Before the scored run, 6 tasks were
  run once per cell to prove the pipeline (Claude Code 2.1.357, 2.88
  USD-equivalent). Its difference (+0.062) was seen. It is pilot data: it is
  not pooled, and no rule, threshold, task or setting of the analysis changed
  after it.
- **One extra run** checked where the harness keeps its directories. It is
  not scored.
- **The treatment is the December text.** The skill and laws hashes differ
  from November's, so the verdict covers the skill as it was on 2026-12-23.
- **Absolute scores do not compare with the November pilot.** The scorer
  profile is the same, but the toolchain under it moved: `effect` 4.1.4 to
  4.2.1, `@effect/tsgo` 0.68.1 to 0.74.4, and seven more Effect diagnostics
  reported as errors. Both December cells ran under one toolchain, so `D`
  compares like with like, but its size can still depend on the toolchain: a
  diagnostic may hit one cell more than the other. In `sfv4-fn-schema-001`,
  `TS377098` appears in all 5 B runs and in no C run. Only rescoring the same
  runs under both toolchains would show how much `D` moves, and that was not
  done.
- **Known-good solutions** for preflight were rebuilt from the November
  session. They match the SHA-256 values in the November
  [`preflight.json`](./preflight.json).

## 7. Run accounting

| Step | Runs | Scored evidence | Cost |
| --- | ---: | --- | ---: |
| Rehearsal, 6 tasks | 12 | no | 2.88 |
| Scored run | 120 | yes | 28.15 |

120 attempts of the 144 allowed; no run was excluded or rerun. Costs are
USD-equivalent on the existing plan. The report was run twice on the same
records with identical output, and the means, the per-family differences and
the permutation test were recomputed by a separate script.

## Ledger and gates

- Harness-ledger row: `hl-20261224-39f66e40`, `proposed`. It states the measured
  result. A human admits or rejects it. There is no prune proposal row.
- [Exploration map](../../../explorations/skillopt-corpus-headroom/MAP.md):
  the corpus-sizing gate is fired, the activation gate is not confirmed, and
  the exploration is reopened at `decompose`.
