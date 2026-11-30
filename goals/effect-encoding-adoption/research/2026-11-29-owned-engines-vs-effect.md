# Owned format engines against effect/encoding

Read-only comparison on 2026-11-29 at `origin/main` 830d940380c. "Installed" is
`node_modules/effect/src/encoding` (effect 4.1.7); "upstream" is the `.repos/effect` checkout at
ddc5b589c6, which also reports 4.1.7 but carries later commits. Items marked (inferred) were
reasoned from code, not run.

## Installed against upstream

| Module | Installed 4.1.7 | Upstream adds |
| --- | --- | --- |
| Csv | Channel decode/encode, schema variants, `CsvError` | Nothing in code (JSDoc only) |
| Jsonc | `parse(input): Result<unknown, EncodingError>`; rejects trailing commas; line/column errors | Nothing |
| Toml | `parse` only; offset datetimes as `Date`, local dates/times as strings; unsafe integers fail | TOML 1.1 syntax; still no stringify |
| Yaml | `parse(input): unknown`, throws `SyntaxError`; one document; no tags, explicit keys or `- - x` | `parse` returns `Result`; `parseAll`; `stringify`/`stringifyAll` with `indent` only; core `!!` tags; nesting and merge limits |

None of the modules has edit/modify, comment or format preservation, syntax trees or Schema codecs.

Latent defect on the next Effect bump (inferred): `Effect.try(() => Yaml.parse(text))` at
`repo-cli-kit/src/schema/TextCodec.ts:32`, `FallowQuality.command.ts:503` and `ChangesetGraph.ts:458`
would succeed carrying a failure `Result` once `parse` stops throwing. Moving those sites to
`@beep/yaml` removes it.

## @beep/csv (about 4,400 source lines)

Effect covers a strict, comma-or-single-character, UTF-8, channel-only reader and writer. Effect's
parser is not exported, so lenient features cannot be layered on it.

| Capability | Effect |
| --- | --- |
| Strict RFC 4180 read | Covered; `test/oracle.property.test.ts` already asserts agreement with Effect |
| Lenient quotes with warnings | Not covered (Effect always fails) |
| Offset/line/character spans on findings and records | Partial (record/line/column on errors only) |
| Delimiter detection, `sep=` line, trim, mixed-terminator warning | Not covered |
| BOM/UTF-16, Windows-1252 fallback, invalid-byte offset | Partial (UTF-8, bad bytes become U+FFFD, inferred) |
| Ragged rows keep/pad/reject | Partial (header mode errors on width mismatch) |
| Limits (records, fields, field length, bytes, warning cap) | Partial (`maxRecordSize` only, default 1 MiB) |
| Writing: BOM, quote-always, formula guard, no final terminator | Partial |
| Synchronous API, whole-table Schema codecs | Not covered |
| Typed rows from strings | Effect is stronger (`toCodecStringTree`); ours is bytes-only without string-to-type codecs |

Consumers: `tool/cli` (`SyncDataToTs/internal/Source.ts:291,299`, `Codex/Findings.csv.ts:422`),
`law-practice/server` (`Identification.contacts.ts:36-47`, `DocketIntake.trackedDates.ts:152`),
`practice-m365-contacts` (`Contacts.source.ts:30`). All call `Csv.parse` on text with a fixed comma.
`Source.ts` relies on short rows being padded; `Identification.contacts.ts` tolerates spaces after a
closing quote, which Effect rejects.

`EffectModuleNeeds.model.ts:538` maps `effect/encoding/Csv` to `@beep/csv`.

Why it exists (package docs): Effect "has no lenient read, no positions or warnings, no delimiter or
encoding detection, no synchronous API and no quote-everything, BOM or formula-guard writing".

## @beep/jsonc (6,956 source lines)

Ported from Microsoft's `jsonc-parser`; formatter and modifier are pinned byte for byte to
jsonc-parser 3.3.1.

- Parse and codecs: `Jsonc.parse/parseResult/parseTree/stringify/stripComments/equals/fromString/schema/bind`.
- Editing: `JsoncEdit`, `JsoncModifier`, `JsoncFormatter`, `JsoncNode`, `JsoncVisitor`.
- Content hashing unrelated to parsing: `JsoncFingerprint` (RFC 8785 + SHA-256), `Mint`,
  `ActivityStart`, `ActivityRecord` (about 2,000 lines).
- Default `allowTrailingComma: true`; errors are collected with code, offset, length, line, column.

About 143 consuming files: `Jsonc.bind` ×40, `parse`/`parseResult` ×42,
`JsoncFingerprint.canonicalize*` ×23. Format-preserving edits in production:
`repo-cli-kit/src/cli/Jsonc.ts:103-107`, `Lint/internal/PolicyFingerprintJson.ts:160-164`,
`package-json/src/PackageJsonFormat.ts:462,505`, `repo-cli-kit/src/cli/Json.ts:254`.

Nothing is replaceable by Effect.

## @beep/toml (6,977 source lines)

Original TOML 1.1 engine passing the toml-test corpus with no skips. Value model: four datetime
classes and `bigint` above 2^53.

- Facade: `Toml.parse/parseResult/stringify/stringifyResult/fromString/schema/bind`.
- Editing: `TomlDocument` (byte-exact CST), `TomlEdit`, `TomlFormat`, `TomlNode`, `TomlVisitor`,
  `TomlDiagnostic`.

Consumers: `config-file/src/TomlCodec.ts:48-52` (parse, stringify) and
`markdown/src/TomlFrontmatter.ts:53-54` (`parseResult`, `stringifyResult`). No outside consumer of
the document, edit, format or visitor code (about 3,000 lines) as of this census;
`Skills.command.ts` becomes the first under this goal.

Effect has no stringify, so the facade stays. A parse swap would change datetimes to `Date`/strings
and fail on integers above 2^53.

## @beep/yaml (25,172 source lines)

Ported engine (lexer, CST, composer, stringifier) built for hostile input, with typed errors and an
alias limit.

- Facade: `Yaml.parse/parseAll/stringify/*Result/stripComments/equals/fromString/allFromString/schema/bind`.
- Documents and editing: `YamlDocument`, `YamlEdit`, `YamlFormat`, `YamlNode`, `YamlToken`,
  `YamlVisitor`.
- Linting: `YamlLint`, `YamlLintRule` (about 4,700 lines with rules).

Consumers:

- Parse: repo-workspaces (6 files), `config-file/YamlCodec.ts:43`,
  `configDependencyResolution.ts:211`; `parseAll` in `lockfiles/src/internal/documents.ts:186,228`.
- Stringify with `{indentSequences: true, quoteStyle: "auto"}`: `Models.manifest.service.ts:37,204`,
  `Research/internal/Vault.ts:179,201`, `ai-metrics/src/compose.ts:69`.
- Comment-preserving edits: `VersionSync/.../YamlFileUpdater.ts:95`, `DeletePackage.command.ts:375`.
- Documents and tags: `YamlFileUpdater.ts:74`, `Models.locator.service.ts:293`,
  `markdown/src/YamlFrontmatter.ts:29` (`!!set`).

Unused outside the package, recorded and out of scope for this goal: `YamlLint` and rules (about
4,700 lines), `YamlVisitor`/`YamlToken` (about 600 lines). In-package uses were not checked.

Upstream `Yaml.stringify` cannot produce the `indentSequences: false` or `quoteStyle` layouts the
repo writes, and `parseAll("")` returns `[]` where lockfiles code expects `[null]`.
