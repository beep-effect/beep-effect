# Format census: hand-written and third-party format code outside effect/encoding

Read-only sweep on 2026-11-29 at `origin/main` 830d940380c, effect 4.1.7. Tracked
`.ts/.tsx/.mts/.js/.mjs` only; `node_modules`, `dist`, `.repos`, `_generated` and the internals of
`@beep/csv`, `@beep/jsonc`, `@beep/toml`, `@beep/yaml`, `@beep/jsonl` are excluded. "Prod" means `src/`
outside `goals/`, `scratchpad/`, `explorations/` and `.claude/`. Line numbers are as of that commit.

Grades: **C** clear replacement, **P** plausible (output shape or limits differ; needs a differential
test), **U** unlikely (stays, reason given).

## What effect/encoding 4.1.7 offers

| Module | Surface |
| --- | --- |
| Csv | decode/encode strings or streams, schema variants; `delimiter`, `headers`, `columns`, `newline` |
| Jsonc, Json5, Toml, Yaml, Ini | `parse` only; no stringify or edit; Jsonc rejects trailing commas |
| JsonArray | streamed JSON array decode/encode, schema variants |
| Ndjson | Channel encode/decode/duplex, schema variants, `ignoreEmptyLines`, `maxLineBytes`; a bad line fails the stream |
| Hex | `encode`, `decode`, `decodeString`, `random` |
| Base64 | `encode`, `decode`, `decodeString`, `encodeUnpadded`, `decodeLenient` |
| Base64Url | `encode`, `encodePadded`, `decode`, `decodeString` |
| Sse | `decode`, `decodeSchema`, `makeParser`, `encode`, `Event`, `Retry` |
| Tar | `decode`/`encode` entries, headers; no gzip |
| Zip | `decode`/`encode` entries, `file`, `fileStream`, `directory` |
| Xml | event decode, `elements`, `encodeString`, `toEvents` |
| SchemaBinary | binary codecs, `int32`/`int64` fields, stream encoder/decoder |

## Dependency declarations

- Root catalog (`package.json`): fast-xml-parser, fast-xml-validator, fflate, jsonc-parser, tar, yaml.
- Prod deps: `packages/foundation/modeling/schema` (fast-xml-parser, fast-xml-validator);
  `packages/tooling/tool/cli` (fast-xml-parser, fast-xml-validator, fflate, tar);
  `packages/drivers/doc-text` (fflate, saxes); `apps/labs/lejeune-bolt-workbench` (fflate).
- Dev deps used as test oracles: config-file (jsonc-parser, smol-toml, yaml), jsonc (jsonc-parser),
  toml (smol-toml), yaml (yaml), xlsx (SheetJS tarball).
- Undeclared: saxes is a prod dep missing from the catalog;
  `.claude/skills/ontology-foundational-auditor/scripts/validate_artifacts.ts:15` imports `yaml`
  without declaring it.
- No `Bun.TOML`/`Bun.YAML` and no `.toml`/`.yaml` imports anywhere.

## Production sites

### XML (11)

| Site | Now | Target | Grade |
| --- | --- | --- | --- |
| `packages/foundation/modeling/schema/src/Xml.ts:14-15` | fast-xml-parser + validator into `XmlText` schema | `Xml.decodeString`/`elements` | P (output shape differs) |
| users of the above: `ontology/src/internal/ClassificationXml.ts:7`, `law-practice/server/src/UsptoClaims/UsptoClaims.layer.ts:21`, `tool/cli/src/commands/SyncDataToTs/internal/Source.ts:12`, `apps/labs/lejeune-bolt-workbench/src/fixtures/Sources.ts:19` | parse | Xml | P |
| `tool/cli/src/commands/Models/Models.locator.service.ts:25-26,319,380` | fast-xml-parser plus regex ranges for attribute edits | Xml events | U (needs byte offsets) |
| `tool/cli/src/commands/Quality/Quality.command.ts:47` | fast-xml-parser parse | Xml | P |
| `tool/cli/src/commands/Research/Library/Library.evidence.ts:20-21,359,965` | fast-xml-parser on caption XML; relies on its HTML entities | Xml | P |
| `packages/drivers/doc-text/src/DocText.service.ts:22,287` | saxes SAX parse of DOCX parts with node/depth caps | `Xml.decode` events | C/P |
| `packages/drivers/pdf-tools/src/internal/words.ts:15-18` | regex parse of bbox XHTML | `Xml.elements` | C |
| `packages/drivers/pdf-tools/src/PdfTools.service.ts:100` | fontconfig XML from a template | `Xml.encodeString` | P |
| `apps/labs/lejeune-bolt-workbench/src/fixtures/Sources.ts:65-78` | OOXML from templates | `Xml.encodeString` | P |
| `packages/foundation/capability/technical-drawing/src/Sheet.compose.ts:595-784` | SVG strings | `Xml.encodeString` | U (performance, exact bytes) |

### Zip (5)

| Site | Now | Target | Grade |
| --- | --- | --- | --- |
| `packages/drivers/doc-text/src/DocText.service.ts:20,191,326` | fflate streaming Unzip, zipSync level 0 | `Zip.decode`/`encode` | P (caps, Uint8 interop) |
| `tool/cli/src/commands/Ci/CiFeedArtifact.ts:36,251` | unzipSync of a GitHub artifact | `Zip.decode` | C |
| `tool/cli/src/commands/Ci/RouteCorpus.ts:54,432` | unzipSync | `Zip.decode` | C |
| `tool/cli/src/commands/Files/internal/MatchPerson.model-store.ts:30,932` | unzipSync after HTTP range reads | `Zip.decode` | P |
| `apps/labs/lejeune-bolt-workbench/src/fixtures/Sources.ts:27,168,224` | zipSync/unzipSync | Zip | C |

Four more lejeune files import fflate only for `strToU8` (`server/build-bundle.ts:25`,
`server/provider-smoke.ts:40`, `src/workflows/ProviderRecording.ts:15`, `src/workflows/Replay.ts:13`);
a `TextEncoder` replaces them.

### Tar (4)

| Site | Now | Target | Grade |
| --- | --- | --- | --- |
| `tool/cli/src/commands/Cache/Cache.pilot.capture.ts:19,77` | tar `Header` on a 512-byte block | `Tar.decode`/`Header` | P |
| `tool/cli/src/commands/Ci/CiCachePilotInputs.ts:39,181,237` | tar Parser + node gunzip | `Tar.decode` (gzip stays node) | P |
| `tool/cli/src/commands/SyncDataToTs/internal/FreeLawProject.ts:12,64` | streaming Parser | `Tar.decode` | P |
| `tool/cli/src/commands/Knowledge/Knowledge.service.ts:33,1475` | `tar.extract` to disk | `Tar.decode` + FS | U |

### YAML (4) and TOML (1): owned formats, target is the @beep engine

| Site | Now | Target | Grade |
| --- | --- | --- | --- |
| `tool/cli/src/commands/Research/Library/Library.importMethods.ts:210-219` | regex frontmatter `key: value` parse | `@beep/yaml` parse | C |
| `apps/practice-gateway/src/OnboardingSkill.ts:17,24` | splits at the `---` fence, takes the body | none | U (no parse happens) |
| `tool/cli/src/commands/Goals/Decisions.ts:226,444` | `yamlScalar` + manual frontmatter emission | `@beep/yaml` stringify | gap site |
| `tooling/library/repo-workspaces/src/internal/configDependencyFetch.ts:428`, `packedInstallPlan.ts:277` | pnpm-workspace YAML templates | `@beep/yaml` stringify | gap site |
| `tool/cli/src/commands/Skills/Skills.command.ts:809-823` | emits `[skills]` block, regex-edits `enabled = …` rows | `@beep/toml` edit | gap site |

Direct `effect/encoding` callers to move to the engine (no production file imports Effect Jsonc
or Csv):

- Yaml: `tooling/library/repo-cli-kit/src/schema/TextCodec.ts:18`,
  `tool/cli/src/commands/Quality/FallowQuality.command.ts:24`,
  `tool/cli/src/commands/Quality/ChangesetGraph.ts:21`.
- Toml: `tooling/library/repo-cli-kit/src/schema/TextCodec.ts:17`,
  `tooling/library/ai-sync/src/validation.ts:13`. `@beep/toml` returns datetime value classes and
  `bigint` where Effect returns `Date`, strings and a failure, so each Toml caller is checked for
  values that cross that difference.

JSONC/JSON5/INI: no hand-written production sites.

### CSV/TSV (5)

| Site | Now | Grade |
| --- | --- | --- |
| `tool/cli/src/commands/Ci/LaneTimings.ts:734-785,3997` | TSV render; replaces tabs/newlines, guards formula prefixes | P (Csv with tab delimiter quotes instead) |
| `packages/drivers/tesseract/src/Tesseract.schema.ts:316-319` | tesseract TSV via split | P (input is unquoted) |
| `tool/cli/src/commands/Laws/CommentStrip.ts:370` | votes TSV parse | P |
| `tool/cli/src/commands/Ci/Certainty.ts:1638`, `Knowledge/Knowledge.service.ts:1254` | tab-split git output | U |

### Hex (16)

- C: `packages/drivers/github-actions/src/internal/sigv4.ts:392`;
  `packages/drivers/rdf-canonize/src/adapters/canonicalization.ts:44`.
- P (`digest("hex")` to `Hex.encode(digest())`): `github-actions/src/internal/digest.ts:47`;
  `apps/practice-kg-mcp/src/runtime/Telemetry.ts:117`;
  `tool/cli/src/commands/Corpus/internal/Restoration.ts:215`.
- U: `Cache/Cache.pilot.ts:2064` (embedded script string); `Files/internal/ImageCuration.ts:326-553`
  (nibble perceptual hash); colour channels `Files/internal/BorderDetection.ts:77`,
  `schema/src/Color/Color.hex.ts:94`; `schema/src/internal/crypto.ts:82`;
  `schema/src/SafeRemoteHost.ts:173` (IPv6); percent-encoding `apps/labs/ciops/src/projection/Turtle.ts:43`,
  `identity/src/PnLocal.ts:143`, `Cache/Cache.r2.live.ts:50`; number to hex
  `gate-report/src/internal/fnv.ts:26`, `agent-memory-store/src/OperationCapture.diff.ts:389`.

### Base64 (4)

- C: `packages/drivers/github/src/GitHubContent.ts:214` (`Base64.decodeString` or `decodeLenient`);
  `packages/foundation/capability/config-file/src/internal/crypto.ts:216,255`.
- P: `apps/oip-web/src/proxy.ts:68` (`btoa(uuid)` CSP nonce in the Next proxy runtime).

### SSE (1)

- C: `packages/foundation/capability/mcp-kit/src/client.ts:667-678` (`Sse.decode`/`makeParser`).

### NDJSON/JSONL (about 33 files)

Common shape: `S.fromJsonString` per line, `Str.split("\n")` + `A.filter(isNonEmpty)` to read, and
`` `${line}\n` `` with `{ flag: "a" }` + fsync to append. Streamed reads go to Effect `Ndjson`;
sites that append, tail, skip-and-count corrupt lines or tolerate a torn tail go to `@beep/jsonl`.

- C (already stream-based): `packages/foundation/modeling/utils/src/Stream.ts:64`;
  `mcp-kit/src/client.ts:998`.
- Per-site routing needed:
  - `apps/practice-identify/src/runtime/Layer.ts:203`
  - `apps/practice-kg-mcp/src/smoke.ts:365,465,517`
  - `drivers/m365-mcp/src/OutboxAuditLog.ts:877,891`
  - `drivers/nlp-mcp/src/Streaming/DatasetLoader.ts:603`
  - law-practice/server: `internal/JsonlLog.ts:100-104`, `DocketIntake/DocketIntake.journal.ts:327,373`,
    `OfficeActionStructure/OfficeActionStructure.repo.ts:115`,
    `DocumentIdentification/Identification.extraction.ts:77`
  - `tooling/library/qa-capture/src/Collector.service.ts:358,384`
  - `tooling/library/ai-metrics/src/transcript-discovery.ts:168`
  - `tooling/tool/cli/src`: `internal/state/JsonLinesStore.ts:231`,
    `internal/github/GithubLedger.store.ts:348,359`, `internal/repo-run/AdmissionJournal.ts:1147,1987`,
    `internal/repo-run/AttemptTerminationJournal.ts:365,440,497`,
    `commands/Yeet/internal/AttemptJournalStore.ts:148`, `PrSessionRegistry.ts:187,266`,
    `Resume.ts:302`, `Provenance.ts:1374`, `InnerLaneReports.ts:97`, `Handler.ts:1485`,
    `commands/HarnessLedger/internal/LedgerFiles.ts:87,153`, `PruneWindow.ts:273`,
    `commands/Holds/Holds.service.ts:208`, `commands/Kb/Kb.service.ts:359`,
    `commands/Quality/Tasks.ts:3060`, `commands/Quality/internal/TurboLaneDigest.ts:572`,
    `commands/Worktree/internal/ResidueReapDrain.ts:200,1154`,
    `commands/Corpus/internal/ProvenanceIndex.ts:521`, `ServicePrograms.ts:998,1014,2121`,
    `Restoration.ts:1331`, `RestorationTransformations.ts:362`,
    `commands/Files/internal/Process.ts:1211`,
    `commands/Lint/internal/EffectSchemaInventoryRender.ts:96`,
    `commands/AgentEffectiveness/internal/SkillProbe.ts:722,1019`,
    `commands/Identity/Registry.ts:332`, `commands/Skills/internal/HunkLedger.ts:189`

Only three files import `@beep/jsonl` today (`ai-metrics/src/census.ts`,
`ai-metrics/src/transcript-page.ts`, `Kb.service.ts`). Nothing imports Effect `Ndjson`.

## What the modeling packages use underneath

- `@beep/jsonl`: pure Effect (`Line.split` + `S.fromJsonString`, plus journal, tail and torn-line
  handling). Overlaps `Ndjson` on framing only.
- `@beep/xlsx`: already on `effect/encoding/Zip` and `effect/encoding/Xml`.
- `@beep/lockfiles`, `@beep/tsconfig`, `@beep/package-json`: on `@beep/jsonc` / `@beep/yaml`; Effect's
  parsers do not fit (trailing commas, edits, offsets).

## Not migrated: tests, fixtures and scripts

Counted only. Third-party oracle imports: `yaml` 17 files, `smol-toml` 2, `jsonc-parser` 2, `tar` 5,
`fflate` 7. Hand-written hex, base64, NDJSON, CSV quoting and XML/zip fixtures span roughly 250
files across `packages/**/test`, `goals/`, `scratchpad/` and `.claude/skills`.
