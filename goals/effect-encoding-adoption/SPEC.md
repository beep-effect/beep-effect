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

### Laws/CommentStrip.ts keeps its TSV split, 2026-11-30

Lane A. `Laws/CommentStrip.ts` splits git's tab-separated output, which is unquoted. `@beep/csv` would treat a `"` in a path or line as a quote and formula-guard on write, so the result is not byte-identical and the site stays. Rejected: switching git to a quoted output format.

Lane feat/encoding-lane-a-owned-formats

Reverse: Move the site to @beep/csv once it has an unquoted TSV mode.

### Goals/Decisions.ts keeps its YAML frontmatter template, 2026-11-30

Lane A. A styled `YamlDocument` reproduces every frontmatter line `Goals/Decisions.ts` writes except the `redAttribution` entries: the stringifier writes `{context: …}` where existing decision files carry `{ context: … }` (for example `goals/citation-extraction-engine/decisions/2026-11-13-final-2966-attributed-reds.md`), and it has no brace-padding option. New files would differ from every committed attributed-red decision, so the site stays. Rejected: re-rendering committed decision files, or a flow-map post-processing regex.

Lane feat/encoding-lane-a-owned-formats

Reverse: Move the site to @beep/yaml stringify once the stringifier can pad flow-map braces.

### Lane A final #3700 attributes its Coverage Regression red to #3691, 2026-11-30

Run 46340125364 on head cada66d957b reds Heavy / Coverage Regression on five rows, all in files #3691 (kit-no-throw) changed on main: `@beep/identity` totals branches 98.99 < 99, `schema/src/internal/ProtobufInt64Input.ts` functions 80 < 87.5, and `utils/src/Array.ts` functions 82.6 < 88.46, lines 92.68 < 96.36 and statements 90 < 93.65. #3700 changes no file in `@beep/identity`, `@beep/schema` or `@beep/utils` (`git diff --name-only origin/main...HEAD` lists none), and its own rows (`GitHubContent.ts`, mcp-kit `client.ts`) pass on this run. The fix is #3706 (fix/kit-no-throw-coverage-floors); this lane does not copy it.

Attributed reds for #3700: Heavy / Coverage Regression (inherited, fix #3706)

Lane feat/encoding-lane-a-owned-formats · PR #3700

Reverse: Delete this file once #3706 lands and Coverage Regression is green on #3700's head.

### Ci/LaneTimings.ts keeps its hand-written TSV, 2026-11-30

Lane A. With a tab delimiter, `@beep/csv` quotes any cell holding a double quote and formula-guards cells such as `-1`; on read, a stray `"` swallows the following lines. The lane-timing TSV is unquoted, so the engine output is not byte-identical and the site stays. Rejected: changing the TSV format consumers read.

Lane feat/encoding-lane-a-owned-formats

Reverse: Move the site to @beep/csv once it has a no-quote, no-formula-guard TSV mode.

### Skills.command.ts keeps its TOML string edits, 2026-11-30

Lane A. `packages/tooling/tool/cli/src/commands/Skills/Skills.command.ts` edits `.codex/config.toml`. `TomlFormat.modify` rewrites `enabled = true` in place byte for byte, but it cannot append a `[[skills.config]]` entry (array-of-tables index out of bounds), and it creates a missing `[skills]` table only as an inline table. The indented block layout of the existing file cannot be reproduced, so the edit is not byte-identical and the site stays on its string edits. Changing the engine is outside lane A (engine internals are fixed). Rejected: accepting an inline-table rewrite of the operator's Codex config.

Lane feat/encoding-lane-a-owned-formats

Reverse: Move the site to @beep/toml once TomlFormat.modify can append array-of-tables entries and create an indented block table.

### Tesseract.schema.ts keeps its TSV row parsing, 2026-11-30

Lane A. `packages/drivers/tesseract/src/Tesseract.schema.ts` reads Tesseract's TSV output, which is unquoted. Under `@beep/csv` with a tab delimiter, a `"` inside recognised text opens a quoted field and swallows later rows, so the parse is not equivalent and the site stays. Rejected: pre-escaping Tesseract output to fit CSV quoting.

Lane feat/encoding-lane-a-owned-formats

Reverse: Move the site to @beep/csv once it has an unquoted TSV mode.

### pnpm-workspace templates accept the engine's form for control-character keys, 2026-11-30

Lane A. The repo-workspaces `pnpm-workspace.yaml` templates now go through `@beep/yaml` (`internal/workspaceYamlText.ts`). A property test proves the bytes match the old JSON-quoted template for every string without C0/C1 controls, U+2028/2029 or a BOM. That covers every valid package name, version, URL and path. For text holding those characters, the engine writes a line-break key as an explicit `? key` / `: value` pair and escapes C0 controls YAML-style (`\x01`). Both forms parse to the same value, so two hostile-input tests now pin the engine form. Rejected: keeping a string template beside the engine for inputs no package manager accepts.

Lane feat/encoding-lane-a-owned-formats

Reverse: Restore the JSON-quoted string templates in packedInstallPlan.ts and configDependencyFetch.ts.

### DocText keeps its fflate and saxes DOCX reader, 2026-11-30

CodeRabbit on #3701 found that effect/encoding/Zip reads entries from local headers only and fails with Unsupported on a stored (uncompressed) entry written with a data descriptor, because nothing in the local header gives its length. A test that writes word/document.xml through fflate's ZipPassThrough proved it: the fflate Unzip reader returned the document text and the Effect Zip reader failed with file-extraction-failed. Streaming writers produce that layout, and the goal ruling is that a site moves only once its migration is proven, so DocText.service keeps main's fflate Unzip/UnzipInflate plus SaxesParser reader with its caps unchanged, fflate and saxes stay in @beep/doc-text dependencies, and DocText.service.ts is exempt from no-replaced-archive-xml-imports. test/DocText.service.test.ts keeps the stored data-descriptor case as a regression test. Rejected: a central-directory pre-pass in front of Effect Zip, which would be a second ZIP parser kept beside the one the goal adopts.

Lane feat/encoding-lane-b-archives-xml · PR #3701

Reverse: Move DocText.service to effect/encoding/Zip and Xml once Effect Zip can frame stored entries with data descriptors, restore its differential test and drop its biome.jsonc exemption.

### Generated XML and XLSX fixtures come from Xml.encodeString and Zip.encode, 2026-11-30

pinnedFontconfig builds its document as Xml events and now returns an Effect; for plain names it writes the template's exact bytes, and names that need escaping decode to the same elements (test/PdfTools.fontconfig.differential.test.ts). The LeJeune synthetic XLSX parts are Xml element trees encoded with Xml.encodeString and stored with Zip.encode at a fixed mtime. The encoder writes empty elements as a start and end tag, so the XLSX bytes changed and its digest is re-pinned to ca4bc5606f66c5b79bbc38cffac244def17669c9ea322781c45f1eef065279e6 in Bundle.ts, fixture-manifest.json and Bundle.test.ts; goals/ history evidence keeps the digest it recorded. test/Sources.ooxml.differential.test.ts checks every part decodes to the template's events. strToU8 becomes a TextEncoder copy (src/domain/Utf8.ts) because jsdom's realm rejects a TextEncoder Uint8Array as S.Uint8Array. Rejected: keeping the templates, which the census grades plausible sites.

Lane feat/encoding-lane-b-archives-xml

Reverse: Restore the string templates and fflate zipSync in Sources.ts and PdfTools.service.ts and re-pin the XLSX digest.

### Lane B carries the #3691 coverage rows as inherited, 2026-11-30

The Coverage Regression rows on #3701 for @beep/identity, @beep/schema src/ProtobufInt64Input.ts and @beep/utils src/Array.ts come from #3691 on main, not from this lane; #3706 fixes them on main and this lane merges main rather than copying the fix. Rows for files this lane changed are fixed here with tests.

Attributed reds for #3701: Heavy / Coverage Regression (inherited, fix #3706)

Lane feat/encoding-lane-b-archives-xml · PR #3701

Reverse: Delete this file once #3706 is on main and the lane's Coverage Regression run is green.

### fflate, saxes and fast-xml-validator are banned in production source by a GritQL rule, 2026-11-30

The noRestrictedImports deny table from #3681 bans fast-xml-parser and tar in every file, tests included, and an oracle suite gets an allowlist override; the @beep/schema/Xml allowlist moved from src/Xml.ts to test/Xml.differential.test.ts. fflate, saxes and fast-xml-validator stay test fixture builders and oracles, so a table row would ban them in tests too; @beep/lint-rules no-replaced-archive-xml-imports bans them in packages/**/src/**, apps/**/src/** and apps/**/server/** instead. Three files are outside its scope: Models.locator.service.ts, a U site; Library.evidence.ts, where #3681 kept SyntaxValidator in front of its effect/encoding/Xml decode; and DocText.service.ts, which keeps fflate and saxes (2026-11-30-lane-b-doctext-stays-on-fflate-and-saxes.md). #3681 also moved the tar and fast-xml-parser sites this lane had planned (FreeLawProject, the cache pilot archive readers, CiCachePilotInputs, the Quality README table, and Knowledge.service, a U site), so main's versions stand and this lane carries no differential test for them. Rejected: a second noRestrictedImports override for production source, which must restate the 50-row table and which the deny-table test rejects as an undeclared allowlist.

Lane feat/encoding-lane-b-archives-xml

Reverse: Delete rules/no-replaced-archive-xml-imports.grit, its registry entries and its biome.jsonc override.

### Lane B accepts +2657 schema check-census instantiations, 2026-11-30

The strict `@beep/schema` check-census row grows from 389808 to 392465 instantiations (+2657, types +1076) against the baseline main measured at 7bb668d because `Xml.ts` now decodes through `effect/encoding/Xml` and `effect/Stream`. Measured locally: the Stream/Xml decode accounts for about 1514 and the `Match.valueTags` event dispatch, which the native-runtime law requires instead of a `switch`, for about 1143. No form of the migration stays within the 32-instantiation noise floor, and lane B's rulings require Effect Xml here, so the growth is accepted and `standards/check-census.regression-baseline.jsonc` is re-measured with `check-census --write-baseline` at the lane head. The other rows are unchanged, except `@beep/repo-cli` (+42030, inside its 10% band), whose re-measure also resets its cumulative band.

Lane feat/encoding-lane-b-archives-xml · PR #3701

Reverse: Return @beep/schema Xml to fast-xml-parser and re-run check-census --write-baseline

### @beep/schema/Xml keeps the fast-xml-parser shape on effect/encoding/Xml and takes its XML 1.0 strictness, 2026-11-30

XmlTextToUnknown and decodeXmlTextAs now build the fast-xml-parser object model (declaration and processing-instruction keys, text-only elements as strings, repeated siblings as arrays, trimmed #text, attributes without a prefix) from effect/encoding/Xml events, so every schema built on them decodes the same values. test/Xml.differential.test.ts runs both decoders over IPC, CPC, Nice, ISO 4217, RDF, OOXML and claim-text samples and edge shapes, and pins four deliberate differences. Character references are decoded (&#233; becomes é) where fast-xml-parser kept them literal; attribute values are whitespace-normalized; adjacent text and CDATA merge into one text run; and an undeclared named entity such as &nbsp;, or an entity a DOCTYPE declares, is rejected instead of passed through or expanded. The one consumer fixture that held an undecoded reference (ClaimSelfCheck.public, &#xb0;) now expects the decoded degree sign. The output shape is unchanged, so no major changeset; the package is private. Rejected: keeping fast-xml-parser for the shape, which the deny table's own allowlist named as the reason; reproducing fast-xml-parser's lenient entity handling, which XML 1.0 forbids.

Lane feat/encoding-lane-b-archives-xml

Reverse: Restore the fast-xml-parser and fast-xml-validator decoder in packages/foundation/modeling/schema/src/Xml.ts and move both back to dependencies.

### Zip readers read local headers only and drain every body against a total inflation budget, 2026-11-30

effect/encoding/Zip reads entries from their local headers, never the central directory, and inflates every body it passes. The repo-cli readers (CiFeedArtifact, RouteCorpus, the MatchPerson model store) go through src/internal/archive/ZipEntries.ts, which keeps only the entries a caller names, caps each kept entry, and fails with ZipInflateLimit once the archive's inflated bytes exceed a total (16 times the download cap for the CI feeds, 1 GB for the model archive). A stored entry whose central-directory size disagrees with its local header is now read from the local header; the CI feed test that expected a rejection expects the read. DocText.service is not migrated; 2026-11-30-lane-b-doctext-stays-on-fflate-and-saxes.md records why. test/zip-entries.differential.test.ts runs the fflate implementation as its oracle. Rejected: trusting declared sizes to skip bodies, which a forged archive controls.

Lane feat/encoding-lane-b-archives-xml

Reverse: Restore the fflate unzipSync and Unzip readers in CiFeedArtifact, RouteCorpus and MatchPerson.model-store and move fflate back to @beep/repo-cli dependencies.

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
