/**
 * Vitest-spawns-oxlint rule harness.
 *
 * One invocation lints many fixtures, because starting oxlint and loading the plugin takes
 * about a second and linting a fixture takes none. It writes a throwaway oxlint config that
 * loads the `@beep/lint-rules` plugin with every native category off, and gives each fixture
 * a folder of its own in which exactly ONE `beep/<rule>` is enabled. The caller controls the
 * fixture's path inside that folder, so `*.test.ts`-gated and path-exempt rules can be
 * exercised. It runs `oxlint --format=json` and decodes the JSON report through
 * `effect/Schema`. Only the rule under test is enabled in a folder, so every finding there
 * unambiguously belongs to it regardless of advisory (`warn`) vs mandatory (`error`)
 * severity.
 *
 * This is a local test helper (not package `src`); it models all side effects as Effects
 * (FileSystem temp dirs, Path joins, `Bun.spawnSync` subprocess) and decodes the subprocess
 * JSON through `effect/Schema` rather than `JSON.parse`.
 */

import * as NodeURL from "node:url"

import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as HashMap from "effect/HashMap"
import * as O from "effect/Option"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import { DocsRuleId } from "@beep/lint-rules/oxlint-docs"
import { fixtureDefect } from "@beep/test-runner/Fixture"

import { encodeConfig, jsonReportParser, validateLinterProcess } from "./codec.ts"

const PluginPaths = S.Array(S.String)
const DocsConfig = S.fromJsonString(S.Record(S.String, S.Unknown))

const pluginModuleResolutionRoot = NodeURL.fileURLToPath(new URL("../", import.meta.url))

/**
 * Path of the root oxlint config.
 *
 * @category testing
 */
export const rootConfigPath = NodeURL.fileURLToPath(new URL("../../../../../oxlint.config.ts", import.meta.url))

const docsPluginEntry = NodeURL.fileURLToPath(new URL("../src/rules/docs.index.ts", import.meta.url))

const pluginEntry = NodeURL.fileURLToPath(new URL("../src/rules/index.ts", import.meta.url))

/** The oxlint rule ids this harness can exercise (the `beep/<slug>` plugin rules). */
export const OXLINT_RULES = [
  "component-names",
  "direction-classes",
  "model-file-folder",
  "model-role-exports",
  "model-role-imports",
  "no-opaque-instance-fields",
  "no-inline-schema-compile",
  "no-js-extension-imports",
  "no-manual-effect-runtime-in-tests",
  "no-global-process-runtime",
  "no-unchecked-construction",
  "no-direct-effect-gen-return",
  "no-direct-process-io",
  "no-effect-barrel-reference",
  "namespace-node-imports",
  "metric-placement",
  "no-cause-squash",
  "no-dropped-tracer",
  "no-string-defect",
  "no-switch",
  "no-comments",
  "no-inline-suppression",
  "no-cause-coercion",
  "no-record-key-count",
  "no-unguarded-scope",
  "no-exported-data-type-in-domain"
] as const

/**
 * An oxlint rule slug exercised by this harness.
 *
 * @category models
 */
export type OxlintRule = (typeof OXLINT_RULES)[number] | DocsRuleId

type Finding = {
  readonly ruleId: string
  readonly line: number
}

const ReportLine = S.Int.check(S.isGreaterThanOrEqualTo(1))

/**
 * One fixture: the source to lint, the one rule that lints it, and the path it lands on.
 *
 * @category models
 */
export type OxlintFixture = {
  readonly id: string
  readonly rule: OxlintRule
  readonly source: string
  readonly filename?: string | undefined
  readonly supportingFiles?: ReadonlyArray<readonly [path: string, source: string]> | undefined
}

const fixtureFolder = (index: number): string => `fixture-${index}`

const oneRulePerFolderConfig = (fixtures: ReadonlyArray<OxlintFixture>) => ({
  plugins: [],
  categories: {
    correctness: "off",
    suspicious: "off",
    perf: "off",
    style: "off",
    pedantic: "off",
    restriction: "off",
    nursery: "off"
  },
  jsPlugins: A.dedupe(A.map(fixtures, ({ rule }) => (S.is(DocsRuleId)(rule) ? docsPluginEntry : pluginEntry))),
  rules: {},
  overrides: A.map(fixtures, ({ rule }, index) => ({
    files: [`${fixtureFolder(index)}/**`],
    rules: { [`beep/${rule}`]: "warn" }
  }))
})

/**
 * Lenient schema over the subset of oxlint's `--format=json` report the harness reads.
 *
 * **Example** (Decode an empty diagnostic report)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import { OxlintReport } from "./oxlint-harness.ts"
 * import * as S from "effect/Schema"
 *
 * const report = S.decodeUnknownSync(OxlintReport)({ diagnostics: [] })
 *
 * strictEqual(report.diagnostics?.length, 0)
 * ```
 * @category models
 */
export const OxlintReport = S.Struct({
  diagnostics: S.Array(
    S.Struct({
      code: S.String.pipe(S.optionalKey),
      severity: S.String.pipe(S.optionalKey),
      filename: S.String.pipe(S.optionalKey),
      labels: S.Array(
        S.Struct({
          span: S.Struct({ line: ReportLine.pipe(S.optionalKey) }).pipe(S.optionalKey)
        })
      ).pipe(S.optionalKey)
    })
  ).pipe(S.optionalKey),
  number_of_files: S.Int.pipe(S.optionalKey)
})

const parseReport = jsonReportParser(OxlintReport)

const writeSupportingFile = Effect.fnUntraced(function* (
  tempDir: string,
  [supportingPath, supportingSource]: readonly [path: string, source: string]
) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const absoluteSupportingPath = path.join(tempDir, supportingPath)
  yield* fs.makeDirectory(path.dirname(absoluteSupportingPath), { recursive: true })
  yield* fs.writeFileString(absoluteSupportingPath, `${supportingSource}\n`)
})

const writeFixture = Effect.fnUntraced(function* (tempDir: string, fixture: OxlintFixture, index: number) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const folder = path.join(tempDir, fixtureFolder(index))
  const sourcePath = path.join(folder, fixture.filename ?? "fixture.ts")
  yield* fs.makeDirectory(path.dirname(sourcePath), { recursive: true })
  yield* fs.writeFileString(sourcePath, `${fixture.source}\n`)
  yield* Effect.forEach(
    fixture.supportingFiles ?? [],
    (supportingFile) => writeSupportingFile(folder, supportingFile),
    {
      concurrency: 1,
      discard: true
    }
  )
  return sourcePath
})

const spawnOxlint = Effect.fnUntraced(function* (
  mode: "--fix" | "--format=json",
  configPath: string,
  sourcePaths: ReadonlyArray<string>
) {
  const result = yield* Effect.sync(() =>
    Bun.spawnSync(["bunx", "oxlint", "--threads=2", mode, `--config=${configPath}`, ...sourcePaths], {
      cwd: pluginModuleResolutionRoot,
      stdout: "pipe",
      stderr: "pipe"
    })
  )
  yield* validateLinterProcess(result)
  return result.stdout.toString()
})

const runOxlint = Effect.fn("oxlintHarness.runOxlint")(function* (
  fixtures: ReadonlyArray<OxlintFixture>,
  mode: "--fix" | "--format=json"
) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "beep-oxlint-" })
  const configPath = path.join(tempDir, "oxlintrc.json")
  yield* fs.writeFileString(configPath, `${encodeConfig(oneRulePerFolderConfig(fixtures))}\n`)
  const sourcePaths = yield* Effect.forEach(fixtures, (fixture, index) => writeFixture(tempDir, fixture, index), {
    concurrency: 1
  })
  return { sourcePaths, stdout: yield* spawnOxlint(mode, configPath, sourcePaths) }
})

const ruleIdOf = (code: string | undefined): O.Option<string> =>
  O.map(O.fromUndefinedOr(code), (raw) => Str.replace(/\)$/u, "")(Str.replace(/^beep\(/u, "")(raw)))

/**
 * Lint every fixture in one oxlint run, each with only its own rule enabled.
 *
 * A run that lints fewer files than it was given, or reports on another file, is a defect:
 * a silent fixture must mean the rule was silent.
 *
 * **Details**
 *
 * - `fixtures` — The fixtures to lint.
 * - Result — Each fixture's findings as `{ ruleId, line }` pairs, keyed by fixture id.
 *
 * @category utilities
 */
export const lintOxlintFixtures = Effect.fn("oxlintHarness.lintFixtures")(function* (
  fixtures: ReadonlyArray<OxlintFixture>
) {
  const { sourcePaths, stdout } = yield* runOxlint(fixtures, "--format=json")
  const report = yield* parseReport(stdout)
  const diagnostics = report.diagnostics ?? []
  if (
    report.number_of_files !== A.length(fixtures) ||
    !A.every(diagnostics, ({ filename }) => A.some(sourcePaths, (sourcePath) => sourcePath === filename))
  )
    return yield* fixtureDefect(`oxlint did not lint exactly the ${A.length(fixtures)} fixtures: ${stdout}`)
  return HashMap.fromIterable(
    A.map(A.zip(fixtures, sourcePaths), ([fixture, sourcePath]) => [
      fixture.id,
      A.getSomes(
        A.map(
          A.filter(diagnostics, ({ filename }) => filename === sourcePath),
          (diagnostic): O.Option<Finding> =>
            O.map(ruleIdOf(diagnostic.code), (ruleId) => ({
              ruleId,
              line: diagnostic.labels?.[0]?.span?.line ?? -1
            }))
        )
      )
    ])
  )
}, Effect.scoped)

/**
 * Apply the normal fixes of each fixture's own rule in one oxlint run.
 *
 * **Details**
 *
 * - `fixtures` — The fixtures to fix.
 * - Result — Each fixture's fixed source, including the harness-added trailing newline, keyed by fixture id.
 *
 * @category utilities
 */
export const fixOxlintFixtures = Effect.fn("oxlintHarness.fixFixtures")(function* (
  fixtures: ReadonlyArray<OxlintFixture>
) {
  const fs = yield* FileSystem.FileSystem
  const { sourcePaths } = yield* runOxlint(fixtures, "--fix")
  const fixedSources = yield* Effect.forEach(
    A.zip(fixtures, sourcePaths),
    ([fixture, sourcePath]) => Effect.map(fs.readFileString(sourcePath), (source) => [fixture.id, source] as const),
    { concurrency: 1 }
  )
  return HashMap.fromIterable(fixedSources)
}, Effect.scoped)

/**
 * Lint planted files with the repository's main or documentation configuration, overrides and severities included.
 *
 * **Details**
 *
 * - `files` — Each file's path under a throwaway root, and its source.
 * - Result — The sorted `<path>:<line> <rule> <severity>` rows oxlint reported.
 *
 * @category utilities
 */
export const lintWithRootConfig = Effect.fn("oxlintHarness.lintWithRootConfig")(function* (
  files: ReadonlyArray<readonly [path: string, source: string]>,
  config: "main" | "docs" = "main"
) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "beep-oxlint-root-" })
  yield* Effect.forEach(files, (file) => writeSupportingFile(tempDir, file), { concurrency: 1, discard: true })
  const sourcePaths = A.map(files, ([filename]) => path.join(tempDir, filename))
  const configPath = path.join(tempDir, "oxlintrc.json")
  const source =
    config === "docs"
      ? yield* fs
          .readFileString(path.join(path.dirname(rootConfigPath), ".oxlintrc.docs.json"))
          .pipe(Effect.flatMap(S.decodeUnknownEffect(DocsConfig)))
      : (yield* Effect.promise(() => import(rootConfigPath))).default
  const plugins = yield* S.decodeUnknownEffect(PluginPaths)(source.jsPlugins)
  const jsPlugins = A.map(plugins, (entry) => path.resolve(path.dirname(rootConfigPath), entry))
  yield* fs.writeFileString(configPath, encodeConfig({ ...source, jsPlugins }))
  const report = yield* spawnOxlint("--format=json", configPath, sourcePaths).pipe(Effect.flatMap(parseReport))
  if (report.number_of_files !== A.length(files))
    return yield* fixtureDefect(`oxlint did not lint exactly the ${A.length(files)} planted files`)
  return A.sort(
    A.map(
      report.diagnostics ?? [],
      ({ code, filename, labels, severity }) =>
        `${path.relative(tempDir, filename ?? "")}:${labels?.[0]?.span?.line ?? -1} ${code} ${severity}`
    ),
    Order.String
  )
}, Effect.scoped)
