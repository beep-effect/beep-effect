import * as NodeURL from "node:url"

import * as Doctest from "@effect/doctest/Plugin"
import * as NodePathLayer from "@effect/platform-node/NodePath"
import * as Config from "effect/Config"
import * as ConfigProvider from "effect/ConfigProvider"
import * as Effect from "effect/Effect"
import { pipe } from "effect/Function"
import * as MutableHashMap from "effect/MutableHashMap"
import * as O from "effect/Option"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as R from "effect/Record"
import * as Tuple from "effect/Tuple"

import type { Plugin } from "vite"
import type { ViteUserConfig } from "vitest/config"
import { configDefaults } from "vitest/config"

import { parseFcSeed } from "@beep/test-runner/FastCheckRuns"
import { A, P, Str } from "@beep/utils"

import generatedAliasPaths from "./vitest.aliases.generated.json" with { type: "json" }

const NodePath = Effect.runSync(Effect.provide(Path.Path, NodePathLayer.layer))
const NodeFS = process.getBuiltinModule("node:fs")

type AliasEntry = {
  readonly find: RegExp | string
  readonly replacement: string
}

const projectRootDirectory = new URL("./", import.meta.url)
const setupFileUrl = new URL("./vitest.setup.ts", import.meta.url)
const coverageProvider = P.isUndefined(process.versions.bun) ? "v8" : "istanbul"

const resolveUniformTypeScriptSourceSpecifiers = (): Plugin => ({
  name: "beep:resolve-uniform-typescript-source-specifiers",
  enforce: "pre",
  resolveId(source, importer, options) {
    if (importer === undefined || !Str.startsWith(".")(source) || !Str.endsWith(".ts")(source)) {
      return null
    }

    return this.resolve(source, importer, { ...options, skipSelf: true }).then((exactSource) =>
      exactSource === null
        ? this.resolve(Str.replace(/\.ts$/, ".tsx")(source), importer, { ...options, skipSelf: true })
        : exactSource
    )
  }
})

const bootSnapshotEnvProvider = ConfigProvider.fromEnv()
const readEnv = (name: string): O.Option<string> =>
  Config.String(name).pipe(
    Config.option,
    Effect.provideService(ConfigProvider.ConfigProvider, bootSnapshotEnvProvider),
    Effect.runSync
  )

const configStringEqualsSync = (name: string, expected: string): boolean =>
  O.exists(readEnv(name), (value) => value === expected)
/**
 * Selects package-local in-source tests without ordinary test includes.
 *
 * **Example** (Preserve the doctest selector in a package config)
 *
 * ```ts
 * import { vitestDoctestActive } from "./vitest.shared.ts"
 * const include = vitestDoctestActive ? [] : ["test/example.test.ts"]
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const vitestDoctestActive = configStringEqualsSync("BEEP_VITEST_DOCTEST", "1")
export const vitestCoverageReportOnly = configStringEqualsSync("VITEST_COVERAGE_REPORT_ONLY", "1")
/**
 * Whether this vitest process is a coverage run.
 *
 * **Details**
 *
 * True under `VITEST_COVERAGE_REPORT_ONLY=1`, `VITEST_COVERAGE_RATCHET=1` or a `--coverage`
 * argument. The process's own argv is authoritative because environment flags do not survive
 * every spawn chain (root script, turbo, package script, vitest). A package config reads this
 * flag to keep the coverage-aware timeout and isolation policy instead of clamping it back to a
 * coverage-unaware constant.
 *
 * **Gotchas**
 *
 * A test that stubs a variable after importing this module (`vi.stubEnv`) changes none of the
 * flags it exports.
 *
 * **Example** (Keep a package timeout coverage-aware)
 *
 * ```ts
 * import { vitestCoverageRunActive } from "./vitest.shared.ts"
 * const hookTimeout = vitestCoverageRunActive ? 300_000 : 10_000
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const vitestCoverageRunActive =
  vitestCoverageReportOnly ||
  configStringEqualsSync("VITEST_COVERAGE_RATCHET", "1") ||
  process.argv.includes("--coverage")

const parsedFcNumRuns = readEnv("BEEP_FC_NUM_RUNS").pipe(
  O.map(Number),
  O.getOrElse(() => 0)
)
/**
 * Whether this run is a deep property sweep.
 *
 * **Details**
 *
 * True when `BEEP_FC_NUM_RUNS` holds a positive integer run floor. The property lane and the
 * nightly sweep export it before vitest starts.
 *
 * **Example** (Raise the hook timeout during the sweep)
 *
 * ```ts
 * import { fcDeepSweepActive } from "./vitest.shared.ts"
 * const hookTimeout = fcDeepSweepActive ? 300_000 : 10_000
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const fcDeepSweepActive = Number.isInteger(parsedFcNumRuns) && parsedFcNumRuns > 0

const VITEST_MAX_WORKERS_ENV = "VITEST_MAX_WORKERS"
const isPositiveWorkerCount = (workers: number): boolean => Number.isInteger(workers) && workers > 0
const CI_SIGNAL_ENVS = ["GITHUB_ACTIONS", "CI", "CONTINUOUS_INTEGRATION"] as const
const CI_FALSE_VALUES: ReadonlyArray<string> = ["", "false", "no", "off", "0", "n"]
const ciActive = A.some(CI_SIGNAL_ENVS, (name) =>
  O.exists(readEnv(name), (value) => !A.contains(CI_FALSE_VALUES, Str.toLowerCase(value)))
)
const VITEST_MAX_WORKERS_PROCESS_STASH = Symbol.for("@beep/vitest-shared/host-budget-vitest-max-workers")
const stashedVitestMaxWorkers: O.Option<string> = O.liftPredicate(
  Reflect.get(globalThis, VITEST_MAX_WORKERS_PROCESS_STASH),
  P.isString
)
const capturedVitestMaxWorkers: O.Option<string> = O.orElse(
  readEnv(VITEST_MAX_WORKERS_ENV),
  () => stashedVitestMaxWorkers
)
const stashVitestMaxWorkersForReload = (value: string): boolean =>
  Reflect.set(globalThis, VITEST_MAX_WORKERS_PROCESS_STASH, value)
if (O.isSome(capturedVitestMaxWorkers)) {
  stashVitestMaxWorkersForReload(capturedVitestMaxWorkers.value)
}
const VITEST_MAX_WORKERS_PLANNED_ENV = "BEEP_VITEST_MAX_WORKERS_PLANNED"
const vitestMaxWorkersPlannedLocally = configStringEqualsSync(VITEST_MAX_WORKERS_PLANNED_ENV, "1")
const hostBudgetVitestMaxWorkers: O.Option<number> =
  ciActive && !vitestMaxWorkersPlannedLocally
    ? O.none()
    : capturedVitestMaxWorkers.pipe(O.map(Number), O.filter(isPositiveWorkerCount))
const releaseNativeVitestMaxWorkersOverride = (): boolean => Reflect.deleteProperty(process.env, VITEST_MAX_WORKERS_ENV)
releaseNativeVitestMaxWorkersOverride()
/**
 * Bound a package or mode worker cap by the host budget's Vitest worker count.
 *
 * **Details**
 *
 * The fleet host budget and `beep` quality runs export `VITEST_MAX_WORKERS` to every local Vitest
 * task. This module reads it once; it becomes the default `maxWorkers`, a package or doctest cap
 * stays a cap through this function, and a `--maxWorkers` argument still wins. Under CI (the
 * `GITHUB_ACTIONS`, `CI` and `CONTINUOUS_INTEGRATION` signals that `@beep/runtime-env` reads) an
 * inherited value is ignored, so hosted worker counts stay as configured, unless
 * `BEEP_VITEST_MAX_WORKERS_PLANNED=1` marks it as planned by a local `beep` run: local coverage
 * pins `CI` and `GITHUB_ACTIONS` for its own reasons and still carries the local plan's count.
 * Only local plans set that marker; a hosted plan sets no worker count and no marker.
 *
 * **Gotchas**
 *
 * Vitest applies `VITEST_MAX_WORKERS` after the config and the command line, where it would
 * overrule `--maxWorkers=1` or a single-worker package config, so this module removes it from
 * `process.env` in every mode once read. A watch-mode config reload re-evaluates this module in
 * the same process, so the captured value is kept on a process-wide `Symbol.for` key instead and
 * reread from there; the CI rule is applied again on every evaluation.
 *
 * **Example** (Cap a package at eight workers)
 *
 * ```ts
 * import { boundVitestMaxWorkers } from "./vitest.shared.ts"
 * const maxWorkers = boundVitestMaxWorkers(8)
 * ```
 *
 * @param cap - The package or mode cap.
 * @returns The cap, lowered to the host budget when one is set.
 * @category configuration
 * @since 0.0.0
 */
export const boundVitestMaxWorkers = (cap: number): number =>
  O.match(hostBudgetVitestMaxWorkers, {
    onNone: () => cap,
    onSome: (workers) => Math.min(cap, workers)
  })
const hostBudgetMaxWorkersConfig = O.match(hostBudgetVitestMaxWorkers, {
  onNone: () => ({}),
  onSome: (maxWorkers) => ({ maxWorkers })
})

const COVERAGE_PROPERTY_SEED = 20260708
const parsedFcSeed = readEnv("BEEP_FC_SEED").pipe(O.getOrUndefined, parseFcSeed)
const propertySeedEnvironment = pipe(
  O.orElse(parsedFcSeed, () => (vitestCoverageRunActive ? O.some(COVERAGE_PROPERTY_SEED) : O.none<number>())),
  O.match({ onNone: () => ({}), onSome: (seed) => ({ BEEP_FC_SEED: `${seed}` }) })
)

const vitestDoctestTestTimeoutMs = 120_000

/**
 * Resolve a package's per-test timeout without losing the shared doctest and instrumentation
 * ceilings. Package configs merge after this one, so a literal `testTimeout` there would clamp
 * doctest mode back to the focused value.
 *
 * **Details**
 *
 * Doctest mode gets 120 s, because the first example of a file pays the module transform, and a
 * doctest guard asserts that value per owner. Coverage runs and deep property sweeps get 300 s:
 * instrumentation and raised run counts scale wall time, and the coverage ratchet judges
 * coverage, not latency. Any other run gets `focusedMs`; the shared config passes 30 s because
 * tests run globally concurrent and a saturated runner pushes fast suites past vitest's 5 s
 * default.
 *
 * **Example** (Keep focused headroom while doctests and coverage keep their ceilings)
 *
 * ```ts
 * import { packageTestTimeout } from "./vitest.shared.ts"
 * const testTimeout = packageTestTimeout(60_000)
 * ```
 */
export const packageTestTimeout = (focusedMs: number): number =>
  vitestDoctestActive ? vitestDoctestTestTimeoutMs : vitestCoverageRunActive || fcDeepSweepActive ? 300_000 : focusedMs

const propertySelectionModule = fcDeepSweepActive
  ? O.some(await Effect.runPromise(Effect.promise(() => import("@beep/test-runner/PropertySelection"))))
  : O.none<typeof import("@beep/test-runner/PropertySelection")>()
const testFilePattern = /\.test\.tsx?$/
const scanSkippedDirectories: ReadonlyArray<string> = ["node_modules", ".context", "fixtures"]
const listTestFiles = (directory: string): ReadonlyArray<string> => {
  try {
    return pipe(
      NodeFS.readdirSync(directory, { withFileTypes: true }),
      A.flatMap((entry): ReadonlyArray<string> =>
        entry.isDirectory()
          ? A.contains(scanSkippedDirectories, entry.name)
            ? []
            : listTestFiles(NodePath.join(directory, entry.name))
          : testFilePattern.test(entry.name)
            ? [NodePath.join(directory, entry.name)]
            : []
      )
    )
  } catch {
    return []
  }
}
const toPosixRelative = (root: string, file: string): string =>
  A.join(Str.split(NodePath.relative(root, file), NodePath.sep), "/")
const readSourceSync = (file: string): O.Option<string> => {
  try {
    return O.some(NodeFS.readFileSync(file, "utf8"))
  } catch {
    return O.none()
  }
}
type PropertySweepSelection = {
  readonly include: ReadonlyArray<string>
  readonly plainLines: Readonly<Record<string, ReadonlyArray<number>>>
}
const selectPropertySweep = (
  packageRoot: string,
  Selection: typeof import("@beep/test-runner/PropertySelection")
): PropertySweepSelection => {
  const sources = MutableHashMap.empty<string, O.Option<string>>()
  const readSource = (file: string): O.Option<string> =>
    O.getOrElse(MutableHashMap.get(sources, file), () => {
      const source = readSourceSync(file)
      MutableHashMap.set(sources, file, source)
      return source
    })
  const resolveCandidates = (importer: string, specifier: string): ReadonlyArray<string> =>
    A.map(Selection.relativeImportCandidates(specifier), (candidate) =>
      NodePath.resolve(NodePath.dirname(importer), candidate)
    )
  const graphOf = (entry: string) => ({ entry, readSource, resolveCandidates })
  const files = pipe(
    listTestFiles(NodePath.join(packageRoot, "test")),
    A.filter((file) => Selection.isPropertyTestFile(graphOf(file))),
    A.sort(Order.String)
  )
  return {
    include: A.map(files, (file) => toPosixRelative(packageRoot, file)),
    plainLines: pipe(
      files,
      A.flatMap((file) =>
        Selection.moduleGraphRunsPropertiesInline(graphOf(file))
          ? []
          : A.map(O.toArray(readSource(file)), (source) =>
              Tuple.make(toPosixRelative(packageRoot, file), Selection.plainRegistrationLines(source))
            )
      ),
      R.fromEntries
    )
  }
}
const propertySweepSelection = O.match(propertySelectionModule, {
  onNone: (): PropertySweepSelection => ({ include: [], plainLines: {} }),
  onSome: (selection) => selectPropertySweep(process.cwd(), selection)
})
/**
 * The property files a deep sweep collects in this package, relative to it.
 *
 * **Details**
 *
 * Empty outside a sweep. A package that splits its sweep over Vitest projects tells them apart
 * with `exclude`: every project inherits this list, and an `include` of its own would add to it.
 *
 * **Example** (Name the files one project of a sweep leaves to the other)
 *
 * ```ts
 * import { propertySweepInclude } from "./vitest.shared.ts"
 * const isolated = ["test/chdir.test.ts"]
 * const exclude = propertySweepInclude.filter((file) => !isolated.includes(file))
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const propertySweepInclude: ReadonlyArray<string> = propertySweepSelection.include
const propertySweepRunner = new URL("./vitest.property-runner.ts", import.meta.url)
const propertySweepReporter = new URL("./vitest.property-reporter.ts", import.meta.url)
const modulePath = (url: URL): string => (url.protocol === "file:" ? NodeURL.fileURLToPath(url) : url.pathname)
const exactPropertySweepInclude = (): Plugin => ({
  name: "beep:exact-property-sweep-include",
  config(userConfig: ViteUserConfig) {
    if (userConfig.test !== undefined) userConfig.test.include = [...propertySweepSelection.include]
  }
})
const coverageThresholds = undefined

const escapeRegExp = Str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

const toAliasEntry = (find: string, replacement: string, base: URL): AliasEntry => {
  const replacementUrl = new URL(replacement, base)
  const filePathOrHttpUrlPathname =
    replacementUrl.protocol === "file:" ? NodeURL.fileURLToPath(replacementUrl) : replacementUrl.pathname

  if (!Str.includes("*")(find)) {
    return {
      find: new RegExp(`^${escapeRegExp(find)}$`),
      replacement: filePathOrHttpUrlPathname
    }
  }

  return {
    find: new RegExp(`^${Str.replace("\\*", "(.*)")(escapeRegExp(find))}$`),
    replacement: Str.replaceAll("*", "$1")(filePathOrHttpUrlPathname)
  }
}

/**
 * Convert a TypeScript paths map to Vitest aliases relative to its config.
 *
 * **Example** (Keep test aliases local to the package)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import { vitestAliases } from "./vitest.shared.ts"
 *
 * const aliases = vitestAliases(new URL(import.meta.url))({ "@beep/example/test": ["./src/test.ts"] })
 * strictEqual(aliases.length, 1)
 * ```
 *
 * @category utilities
 */
export const vitestAliases =
  (base: URL) =>
  (paths: Readonly<Record<string, readonly string[]>>): Array<AliasEntry> =>
    A.flatMap(
      A.sortWith(R.toEntries(paths), ([find]) => find.length, Order.flip(Order.Number)),
      ([find, replacements]: [string, readonly string[]]) =>
        A.map(replacements, (replacement) => toAliasEntry(find, replacement, base))
    )

const rootTsconfigAliases = vitestAliases(projectRootDirectory)(generatedAliasPaths)

const GATE_REPORTER = "@beep/repo-gate-vitest/Vitest.reporter"
const gateReporterActive = !vitestDoctestActive && !fcDeepSweepActive

/**
 * The shared Vitest config every package config merges.
 *
 * **Details**
 *
 * Vitest runs from the package directory. Relative `.ts` specifiers also resolve `.tsx` sources,
 * because Vite reads an explicit suffix as an exact filename. Coverage uses V8 under Node and
 * Istanbul under Bun, where V8 inspector coverage is unsupported and can falsely cover untouched
 * branches. No global coverage thresholds are set: the per-package baseline compare in
 * `ledgers/coverage.regression-baseline.jsonc` judges coverage, and a package-local floor is a
 * package decision. When the run pins a property seed (`BEEP_FC_SEED`, else a fixed seed for a
 * coverage run so instrumentation compares between runs), `test.env` hands it to the workers,
 * whose argv does not carry `--coverage`; vitest.setup.ts applies it.
 * The Oxc transform targets ESNext: the Node 24 and Bun runtimes both run top-level await, and a
 * lower target makes Oxc warn on the coverage lane's ESM CLI entrypoints.
 *
 * Reporters are Vitest's defaults plus the gate adapter, registered by package specifier, which
 * writes the package's `test` record under `.beep/gates/test/`. Doctest and deep-sweep runs add
 * no adapter, so they never overwrite that record, and a command-line `--reporter` (the coverage
 * planner) replaces the whole list. Coverage runs and deep sweeps pass with no tests: a test-less
 * package or an empty sweep selection is a no-op there, and the ratchet decides coverage.
 *
 * `isolate` is false under coverage, where the producers pin one or two workers and isolation
 * would re-evaluate the shared module graph for every file; unit and doctest runs keep the
 * default isolation. A package whose tests mock modules, stub globals or change the working
 * directory sets `isolate: true` in its own config. Doctest mode runs two workers, so one doctest
 * owner per worker pair keeps four concurrent Turbo tasks inside the runner's CPUs.
 *
 * **Gotchas**
 *
 * `fsModuleCachePath` is per package. The cache clear after a `bun.lock` change is an unlocked
 * `rm -rf`, so one shared directory let the first process of a turbo fan-out wipe entries that
 * sibling packages were reading (`ENOENT` failures). On Node below 24 the forked workers receive
 * `--js-float16array` as real argv, because V8 rejects that flag inside `NODE_OPTIONS`; a package
 * config that sets its own `execArgv` must keep it. A job-wide node wrapper cannot carry the flag
 * instead, because Next.js builds copy the parent execArgv into worker `NODE_OPTIONS`.
 * Under a deep property sweep the merged `include` is set once more to the selected files, so a
 * package config's own `include` (merged by concatenation) does not add its files back.
 *
 * **Example** (Opt a package back into isolation)
 *
 * ```ts
 * import shared from "./vitest.shared.ts"
 * import { mergeConfig } from "vitest/config"
 * export default mergeConfig(shared, { test: { isolate: true } })
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
const config: ViteUserConfig = {
  plugins: [
    resolveUniformTypeScriptSourceSpecifiers(),
    ...(vitestDoctestActive ? [Doctest.plugin()] : []),
    ...(fcDeepSweepActive && !vitestDoctestActive ? [exactPropertySweepInclude()] : [])
  ],
  oxc: {
    target: "esnext"
  },
  optimizeDeps: {
    exclude: ["bun:sqlite"]
  },
  resolve: {
    alias: rootTsconfigAliases,
    tsconfigPaths: true
  },
  server: {
    watch: {
      ignored: ["**/.context/**"]
    }
  },
  test: {
    ...(gateReporterActive ? { reporters: [...configDefaults.reporters, GATE_REPORTER] } : {}),
    fsModuleCache: true,
    fsModuleCachePath: NodePath.join(process.cwd(), "node_modules", ".vitest-cache"),
    isolate: !vitestCoverageRunActive,
    testTimeout: packageTestTimeout(30_000),
    hookTimeout: vitestCoverageRunActive || fcDeepSweepActive ? 300_000 : 10_000,
    passWithNoTests: !vitestDoctestActive && (vitestCoverageRunActive || fcDeepSweepActive),
    exclude: [
      "**/.context/**",
      "**/node_modules/**",
      ...(vitestDoctestActive ? ["**/test/fixtures/**", "**/*.d.ts"] : [])
    ],
    setupFiles: [setupFileUrl.protocol === "file:" ? NodeURL.fileURLToPath(setupFileUrl) : setupFileUrl.pathname],
    execArgv:
      process.versions.bun === undefined && Number(Str.split(process.versions.node, ".")[0]) < 24
        ? ["--js-float16array"]
        : [],
    env: propertySeedEnvironment,
    sequence: {
      concurrent: !vitestDoctestActive
    },
    ...(vitestDoctestActive ? { maxWorkers: boundVitestMaxWorkers(2) } : hostBudgetMaxWorkersConfig),
    ...(fcDeepSweepActive && !vitestDoctestActive
      ? {
          runner: modulePath(propertySweepRunner),
          reporters: [...configDefaults.reporters, modulePath(propertySweepReporter)],
          includeTaskLocation: true,
          provide: { beepPropertySweepPlainLines: propertySweepSelection.plainLines }
        }
      : {}),
    include: vitestDoctestActive
      ? []
      : fcDeepSweepActive
        ? [...propertySweepSelection.include]
        : ["test/**/*.test.{ts,tsx}"],
    includeSource: vitestDoctestActive ? ["src/**/*.{ts,tsx}"] : [],
    coverage: {
      provider: coverageProvider,
      include: ["src/**/*.{ts,tsx}"],
      reporter: ["text", "html", "lcov", "json-summary"],
      reportsDirectory: "coverage",
      exclude: [
        "node_modules/",
        "dist/",
        "benchmark/",
        "bundle/",
        "build/",
        "coverage/",
        "test/utils/",
        "**/test/fixtures/**",
        "**/*.d.ts",
        "**/*.config.*",
        "**/vitest.setup.*",
        "**/vitest.shared.*"
      ],
      ...(P.isUndefined(coverageThresholds) ? {} : { thresholds: coverageThresholds })
    }
  }
}

export default config
