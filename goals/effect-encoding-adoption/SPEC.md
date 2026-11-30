# Effect encoding adoption Spec

## Objective

Replace hand-written and third-party format code in production source with effect/encoding modules or the owning @beep format package

## Non-Goals

- Deleting or rebuilding engine code in `@beep/csv`, `@beep/jsonc`, `@beep/toml` or `@beep/yaml`.
- Deleting unused engine surface (`YamlLint`, `YamlVisitor`, `YamlToken`); it is recorded in research.
- Migrating tests, fixtures, `goals/` research scripts, `scratchpad/` or `.claude/skills` scripts.
- Reworking sites graded unlikely in the census.
- Bumping Effect to gain upstream `Yaml.stringify`, `Yaml.parseAll` or TOML 1.1.

## Source Hierarchy

1. User objective or issue that created this packet.
2. `AGENTS.md`, `CLAUDE.md`, and required skills.
3. Governing architecture/package standards.
4. This `SPEC.md`.
5. `PLAN.md`.
6. `GOAL.md`.
7. Supporting `research/`, `ops/`, and `history/` files.

Higher sources outrank lower sources when they conflict.

## Target Surfaces

- Production `src/` at every site graded clear, plausible or gap site in
  `research/2026-11-29-format-census.md`.
- `packages/foundation/modeling/schema/src/Xml.ts` and its four consumers.
- `packages/foundation/modeling/jsonl` framing.
- Lint policy carrying the import bans, and `EffectModuleNeeds.model.ts`.
- `package.json` dependency blocks and the root catalog for fast-xml-parser, fast-xml-validator,
  saxes, fflate and tar.

## Constraints

- Owned formats (CSV, JSONC, TOML, YAML) go through the `@beep` engine everywhere in production;
  `effect/encoding` Csv, Jsonc, Toml and Yaml are imported only inside the owning package and in tests.
- Other formats use the `effect/encoding` module directly, imported from its leaf path.
- A plausible site lands with a differential test that runs the old library and the Effect module
  over the same inputs; the test may keep the old library as a dev dependency.
- Journals and ledgers keep their crash behaviour: torn-tail tolerance, corrupt-line counting and
  fsync ordering are unchanged, proven by the existing tests.
- At most three PRs open at once; lanes are A owned formats and small encodings, B archives and
  XML, C NDJSON.

## Acceptance Criteria

- [ ] Every census site graded clear or plausible uses the Effect module or the owning `@beep`
      package, or has a decision file naming why it stayed.
- [ ] The three gap sites emit and edit through `@beep/yaml` and `@beep/toml`.
- [ ] No production file outside the owning package imports `effect/encoding` Csv, Jsonc, Toml or Yaml.
- [ ] fast-xml-parser, fast-xml-validator, saxes, fflate and tar are absent from every production
      `dependencies` block, or a decision file names the remaining user.
- [ ] The import bans are enforced by lint and `EffectModuleNeeds` names one owner per format need.
- [ ] Each plausible site has a differential test.
- [ ] No unrelated refactors or formatting churn.

## Verification Matrix

| Check | Command or evidence | Required result |
| --- | --- | --- |
| Packet launcher size | `test "$(wc -m < goals/effect-encoding-adoption/GOAL.md)" -le 4000` | Passes |
| Manifest JSON | `jq . goals/effect-encoding-adoption/ops/manifest.json` | Passes |
| Owned-format imports | `rg -l "from \"effect/encoding/(Csv|Jsonc|Toml|Yaml)\"" apps packages -g "**/src/**" -g "!packages/foundation/modeling/{csv,jsonc,toml,yaml}/**"` | No output |
| Removed libraries | `rg -l "from \"(fast-xml-parser|fast-xml-validator|saxes|fflate|tar)\"" apps packages -g "**/src/**"` | No output, or only files named in a decision |
| Touched packages | `bun run beep quality package-verify <@beep/package>` per touched package | Passes |
| Whitespace | `git diff --check -- goals/effect-encoding-adoption` | Passes |

## Stop Conditions

- Required source files are missing or materially contradictory.
- Any spend: purchases, paid services, quota top-ups or plan changes need the
  operator.
- The same blocker repeats after reasonable investigation.

Scope growth, destructive side effects and policy calls are not stops: decide
them and record each as a decision file.

## Decision log

Record each decision as its own file under `decisions/` (`bun run beep goals
decisions add effect-encoding-adoption --title "..." --reversal "..."`); the block below is
generated from that directory and never edited by hand.

<!-- beep:decisions:begin -->
_Generated from [`decisions/`](./decisions/) by `bun run beep goals decisions write --slug effect-encoding-adoption`; add a `kind: decision` file there, never edit this block._

### Clear and plausible sites both move, plausible ones proven first, 2026-11-29

Operator ruling 2026-11-29 (round 3). A plausible site gets a differential test that runs the old library and the Effect module over the same inputs before the swap. fast-xml-parser, fast-xml-validator, saxes, fflate and tar leave production dependencies once unused. Sites graded unlikely stay and are listed with the reason in research/2026-11-29-format-census.md. Rejected: clear sites only; everything including unlikely.

Lane feat/effect-encoding-adoption

Reverse: Revert the site and restore the dependency from git history.

### Enforcement is import bans plus the needs map, 2026-11-29

Operator ruling 2026-11-29 (round 3). As each family finishes, a lint rule bans production imports of the removed libraries and of effect/encoding Yaml, Jsonc, Toml and Csv outside the owning @beep package and tests; EffectModuleNeeds names one owner per need. Hand-written patterns are not linted. Rejected: also linting hand-written shapes; no enforcement.

Lane feat/effect-encoding-adoption

Reverse: Delete the lint rule entries and restore the previous EffectModuleNeeds rows.

### Hand-written YAML and TOML emission and edits move to the @beep engines, 2026-11-29

Operator ruling 2026-11-29 (round 2). The rule is no hand-written format code: the Effect module, or the @beep package where one owns the format. Goals/Decisions.ts and the repo-workspaces pnpm-workspace templates move to @beep/yaml stringify; Skills.command.ts moves to @beep/toml edit. Rejected: leave them and list them.

Lane feat/effect-encoding-adoption

Reverse: Revert the site to its string template.

### The work runs as one goal packet, 2026-11-29

Operator ruling 2026-11-29 (round 1). Decisions live here, the census is research, and work lands as at most three concurrent PRs. Rejected: exploration packet first; plain PRs with no packet.

Lane feat/effect-encoding-adoption

Reverse: Close the packet and continue as plain PRs with per-package decisions.

### Scope is every effect/encoding module, 2026-11-29

Operator ruling 2026-11-29 (grilling round 1). The sweep covers Csv, Jsonc, Json5, Toml, Yaml, Ini, Xml, JsonArray, Ndjson, Hex, Base64, Base64Url, Sse, Tar, Zip and SchemaBinary. Rejected: the seven named modules only; the seven named with a census of the rest.

Lane feat/effect-encoding-adoption

Reverse: Narrow SPEC Target Surfaces to the seven modules first named and drop the other lanes' sites.

### NDJSON is a lane of this goal, routed per site, 2026-11-29

Operator ruling 2026-11-29 (round 2). Streamed reads move to effect/encoding Ndjson. Journals and ledgers that append, tail or tolerate bad lines move to @beep/jsonl, whose framing is rebuilt on Ndjson where behaviour is identical. Rejected: a separate follow-on goal; stream sites only.

Lane feat/effect-encoding-adoption

Reverse: Split the NDJSON sites into a follow-on packet and drop them from this SPEC.

### CSV, JSONC, TOML and YAML have one parser each, the @beep engine, 2026-11-29

Operator ruling 2026-11-29 (round 2). Effect ships only a plain parser for these formats and it disagrees with ours (Jsonc rejects trailing commas, Yaml rejects most tags, Csv is strict-only), so a file must parse the same way everywhere. The production files calling Effect Yaml or Toml directly move to the engine, which also removes the Effect.try(Yaml.parse) defect waiting on the next Effect bump. Effect modules stay as test oracles. No engine code is deleted. Evidence: research/2026-11-29-owned-engines-vs-effect.md. Rejected: Effect for plain reads and the engine for the rest; rebuilding the engines on Effect parsers.

Lane feat/effect-encoding-adoption

Reverse: Allow direct effect/encoding imports for these formats again by removing the import ban and reverting the moved call sites.

### Only production source is migrated, 2026-11-29

Operator ruling 2026-11-29 (round 3). Only src/ of apps and packages changes. Tests change where a migrated production API forces it. Oracle libraries and fixture builders (yaml, smol-toml, jsonc-parser, SheetJS, fflate and tar in tests) stay as dev dependencies. Rejected: production and package tests; everything tracked.

Lane feat/effect-encoding-adoption

Reverse: Extend SPEC Target Surfaces to package tests under a new decision.

### Third-party format libraries are replaced where Effect covers the site, 2026-11-29

Operator ruling 2026-11-29 (round 1). A call site moves when the Effect module does everything it needs; a dependency is removed once its last production user is gone. Sites needing a feature Effect lacks keep the library and are listed with the missing feature. Rejected: hand-written code only; replace all and port every gap.

Lane feat/effect-encoding-adoption

Reverse: Restore the dependency and the call site from git history.

### Unused engine surface is recorded, not deleted, 2026-11-29

Operator ruling 2026-11-29 (round 2). YamlLint with rules (about 4,700 lines) and YamlVisitor/YamlToken (about 600) have no consumer outside @beep/yaml; they are listed in research and left alone. Rejected: deleting YamlLint here; deleting all proven-unused surface.

Lane feat/effect-encoding-adoption

Reverse: Open a deletion PR for the recorded surface under a new decision.

### Lane C first PR merged over an inherited Coverage Regression red, 2026-11-30

#3696 (head 00de976) merged as dfd4b46 with Heavy / Coverage Regression red (run 46326242474, job 141548918139). Every regression row was in @beep/repo-cli, which the coverage lane selected only as a dependent of @beep/jsonl; #3696 changed no repo-cli file. SchemaFirstScan.ts lost function, line and statement floors after #3685's chunked semantic pass; EffectIdiomHints.ts and IdiomSource.ts arrived uncovered with #3681. #3697 (e812d75ea3) covers both idiom hint files and restores the SchemaFirstScan.ts floors.

Attributed reds for #3696: Heavy / Coverage Regression (inherited, fix #3697)

Lane feat/encoding-lane-c-ndjson · PR #3696

Reverse: Delete this file; the red attribution for #3696 then has no record and goal closeout refresh reports it unverified.

### Census line splits that are not NDJSON framing stay, 2026-11-30

apps/practice-kg-mcp/src/smoke.ts:365,465,517 index a smoke run's few response lines by position. packages/tooling/tool/cli/src/commands/Yeet/internal/Handler.ts:1485 finds the last job record in mixed child output. packages/tooling/tool/cli/src/commands/Identity/Registry.ts:332 collapses pretty-printed JSON arrays. packages/tooling/tool/cli/src/commands/Worktree/internal/ResidueReapDrain.ts:200 splits git output. None of them reads or writes a JSON Lines journal or stream.

Lane feat/encoding-lane-c-ndjson

Reverse: Move a site to @beep/jsonl Line.records or Ndjson if it becomes a journal or a JSON line stream.

### Tolerant line streams stay off Effect Ndjson, 2026-11-30

packages/foundation/modeling/utils/src/Stream.ts:64 (streamFilterJson) and packages/foundation/capability/mcp-kit/src/client.ts:998 (decodeLines feeding layerProtocolNdjson) drop lines that do not decode: streamFilterJson by its documented contract, the MCP client so stray stdout from a host does not end the transport. effect/encoding/Ndjson fails the whole stream at the first line that is not JSON, so moving either site changes behaviour. Both already frame with Stream.splitLines, which is the Channel.splitLines that Ndjson.decodeString uses.

Lane feat/encoding-lane-c-ndjson

Reverse: Move the two sites to Ndjson.decodeString once it offers a mode that skips undecodable lines, or accept that one bad line ends the stream.

<!-- beep:decisions:end -->

## Exception Ledger

| Exception | Scope | Owner | Rationale | Removal condition |
| --- | --- | --- | --- | --- |
| None | N/A | N/A | N/A | N/A |
