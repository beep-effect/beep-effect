# Cache baseline review: lane C journals frame through @beep/jsonl

Date: 2026-11-30. Lane: `effect-encoding-adoption` lane C (branch `feat/encoding-lane-c-ndjson`, PR #3704).

## What changed

Lane C moves the journal and ledger writers onto `Line.frame`, `Line.records`, `Line.frameAfterBreak`
and `Line.frameAppend` from `@beep/jsonl`. It adds `"@beep/jsonl": "workspace:^"` to the `dependencies`
of `@beep/law-practice-server`, `@beep/m365-mcp`, `@beep/nlp-mcp`, `@beep/qa-capture` and
`@beep/practice-identify`. `bun run config-sync` added the matching project references.
`@beep/repo-cli` already depended on `@beep/jsonl`. A policy tool in `@beep/repo-cli` now imports
`@beep/jsonl/Line`, so `bun run beep lint policy-fingerprint --write` added the `@beep/jsonl` sources
and manifest to the policy-fingerprint inputs in `turbo.json`.

## Finding

`bun run beep quality cache-policy` reported 24 blocking findings and one review finding:

- `configuration-drift` on the build, check, lint:deprecated-apis and test tasks of
  `@beep/law-practice-server`, `@beep/m365-mcp`, `@beep/nlp-mcp`, `@beep/practice-identify` and
  `@beep/qa-capture`, on `@beep/law-practice-server#doctest`, and on `test:property` of
  `@beep/m365-mcp` and `@beep/nlp-mcp`: each task that depends on its package's dependencies gained
  the `@beep/jsonl` upstream edge.
- `configuration-drift` on `//#lint:policy-fingerprint`, and `configuration-source-drift` on
  `turbo.json`: the new `@beep/jsonl` input paths.

## Review

Every drift is an edge to the one new workspace dependency or a new policy-fingerprint input path.
No command, cache flag, output, environment entry or pass-through variable changed in any subject.
The subjects are recorded on the live `.bun-version` profile, under the existing epoch and lint
scope. The record grants no qualification and adds no exception row.

## Subjects

`//`, `@beep/law-practice-server`, `@beep/m365-mcp`, `@beep/nlp-mcp`, `@beep/practice-identify`,
`@beep/qa-capture`.

## Re-record after merging origin/main 7f4101df35f

The merge brings lane A's (#3700) root record, whose policy-fingerprint inputs name the `@beep/toml`
and `@beep/yaml` sources. `bun run beep lint policy-fingerprint --write` on the merged tree keeps
both lanes' inputs, so `bun run beep quality cache-policy` reports one blocking finding,
`configuration-drift` on `//#lint:policy-fingerprint`, and one review finding,
`configuration-source-drift` on `turbo.json`. The package subjects above merged cleanly and report
no drift. Only the root is re-recorded, on the same profile, epoch and scope; no qualification and
no exception row.
