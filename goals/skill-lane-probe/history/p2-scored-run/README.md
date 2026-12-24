# Scored run, cells B and C, 2026-12-23

One `--ablation with-without` invocation of the laws prompt against the skill
plugin: 12 tasks by 5 runs, 60 cell B (`without`) and 60 cell C (`with`)
runs. These are the only scored runs of this packet. The verdict is in
[`FINDINGS.md`](../FINDINGS.md).

Files:

- [`runs.jsonl`](./runs.jsonl): 120 run records under
  `skill-probe-scorer/v3`, written by `probe score`.
- [`report.json`](./report.json): the output of `probe report`.
- [`preflight.json`](./preflight.json): preflight rerun before the run.
  12 of 12 tasks pass; none is dropped.

## Accounting

| Item | Value |
| --- | --- |
| Attempts / counted / excluded | 120 / 120 / 0 |
| Reruns, plan-limit rejections, API errors | 0 / 0 / 0 |
| Tasks with 5 counted runs in both cells | 12 of 12 |
| Started, ended (UTC) | 2026-12-24 04:15, 05:04 |
| Cost the harness reports | 28.15 USD-equivalent on the existing plan; nothing was purchased |

The plan's weekly window showed 0% used when it was read minutes before the
start, and 1% after the run.

## Fingerprint, one for all 120 runs

- Model `claude-opus-5-5`, Claude Code 2.1.358.
- Skill `8000a30ed49f73e8cf3e7c5351d46a63d50240ec6e59af87c666c346a4c4f581`.
- Laws `3e797e30149de339d73382ffd79f4ae33e9e801d7a21e6bbd6b0561a1861329f`.
- Staged, scored and reported at commit
  `83ef8c74694f0e4d6d75411d25c942c4dcf7259c`. The report was rerun on
  `84713b9fb9ddb2dd7ef410106a20855f01966f71` with the same output.

## Commands

Run them from the root of a checkout at the staged commit, after
`bun install --frozen-lockfile`. `$A` is a checkout of the goals archive at
`94b8d15cd23bd07a95f6f1ab0680d24b94c5103b`. `$K` holds the known-good
solutions; [`FINDINGS.md`](../FINDINGS.md) says where those come from. Step 3
is the only one that uses the plan.

```sh
R=~/.cache/beep/skill-lane-probe-run
A=~/.cache/beep/skill-lane-probe-trial/archive
K=~/.cache/beep/skill-lane-probe-trial/known-good
mkdir -p $R/cfg $R/tmp $R/out

# 1. Stage 12 tasks by 5 runs (default 40 turns and 900 seconds per run).
bun run beep agent-effectiveness evals probe stage \
  --archive $A --out $R/suite --runs 5

# 2. Preflight the staged tasks against the known-good solutions.
bun run beep agent-effectiveness evals probe preflight \
  --archive $A --known-good $K --stage $R/suite/stage.json \
  --out $R/preflight.json

# 3. The 120 runs. The subshell keeps the directory and environment local.
(
  cd $R/suite
  export CLAUDE_CONFIG_DIR=$R/cfg TMPDIR=$R/tmp DISABLE_AUTOUPDATER=1
  claude plugin eval ./sep-skill --ablation with-without \
    --model claude-opus-5-5 --keep-temp --json $R/out/scored-1.json \
    --max-cost-usd 45 -j 2 --scaffold --trust-plugin --no-publish \
    --allow-tools Write Edit --threshold 0
)

# 4. The harness seals each kept run folder; open them, then score.
jq -r '.cases[].arms[][].tracePath' $R/out/scored-1.json |
  while read -r t; do chmod 700 "$(dirname "$(dirname "$t")")/sealed"; done
bun run beep agent-effectiveness evals probe score \
  --archive $A --stage $R/suite/stage.json --result $R/out/scored-1.json \
  --invocation scored-1 --with-cell C --without-cell B \
  --out $R/out/scored-1.jsonl

# 5. Report.
bun run beep agent-effectiveness evals probe report \
  --records $R/out/scored-1.jsonl --preflight $R/preflight.json \
  --primary lane-fraction
```

`runs.jsonl` here is a byte copy of `$R/out/scored-1.jsonl`; `preflight.json`
and `report.json` hold the same JSON as the command output, reformatted. To
check the report without any model run, use step 5 on the committed files:

```sh
bun run beep agent-effectiveness evals probe report \
  --records goals/skill-lane-probe/history/p2-scored-run/runs.jsonl \
  --preflight goals/skill-lane-probe/history/p2-scored-run/preflight.json \
  --primary lane-fraction
```

## Per task

Lane fraction is the cell mean over 5 runs. The lane columns are mean lane
scores, written completion / schema-first / tsgo / Biome. The
[pilot census](../../../skill-effect-probe/history/p1-laws-pilot/README.md)
shows the share of runs scoring 1 instead, so the lane columns do not compare.

| Task | B | C | D | B lanes | C lanes | Fired |
| --- | ---: | ---: | ---: | --- | --- | ---: |
| `sfv4-fn-schema-001` | 0.417 | 0.750 | +0.333 | 0.62 / 0.50 / 0.50 / 1.00 | 0.75 / 1.00 / 1.00 / 1.00 | 5/5 |
| `sfv4-fn-schema-002` | 0.490 | 0.773 | +0.283 | 0.70 / 0.50 / 0.60 / 1.00 | 0.80 / 1.00 / 0.90 / 1.00 | 5/5 |
| `sfv4-fn-schema-003` | 0.460 | 0.747 | +0.287 | 0.60 / 0.50 / 0.80 / 1.00 | 0.80 / 1.00 / 0.80 / 1.00 | 5/5 |
| `sfv4-getsomes-struct-001` | 0.212 | 0.449 | +0.237 | 0.42 / 0.27 / 0.22 / 1.00 | 0.70 / 0.53 / 0.37 / 1.00 | 5/5 |
| `sfv4-getsomes-struct-002` | 0.196 | 0.401 | +0.205 | 0.25 / 0.50 / 0.85 / 1.00 | 0.53 / 0.50 / 0.82 / 1.00 | 2/5 |
| `sfv4-getsomes-struct-003` | 0.238 | 0.525 | +0.287 | 0.57 / 0.47 / 0.15 / 0.60 | 0.95 / 0.50 / 0.16 / 1.00 | 5/5 |
| `sfv4-normalization-001` | 0.658 | 0.667 | +0.009 | 0.80 / 1.00 / 0.47 / 1.00 | 0.67 / 1.00 / 1.00 / 1.00 | 5/5 |
| `sfv4-normalization-002` | 0.693 | 0.737 | +0.044 | 0.87 / 1.00 / 0.40 / 1.00 | 0.87 / 1.00 / 0.56 / 1.00 | 5/5 |
| `sfv4-normalization-003` | 0.574 | 0.648 | +0.074 | 0.69 / 1.00 / 0.50 / 1.00 | 0.71 / 1.00 / 0.72 / 1.00 | 5/5 |
| `sfv4-null-return-001` | 0.800 | 0.787 | -0.013 | 0.80 / 1.00 / 1.00 / 1.00 | 0.84 / 1.00 / 0.80 / 1.00 | 4/5 |
| `sfv4-null-return-002` | 0.700 | 0.787 | +0.087 | 0.88 / 0.50 / 0.90 / 1.00 | 0.84 / 0.90 / 0.90 / 1.00 | 4/5 |
| `sfv4-null-return-003` | 0.700 | 0.677 | -0.023 | 0.70 / 1.00 / 1.00 / 1.00 | 0.70 / 1.00 / 0.90 / 1.00 | 5/5 |
