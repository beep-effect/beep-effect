/**
 * Workspace scripts policy with lossless free-tier repairs.
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import { flow, pipe } from "effect/Function"
import * as HashMap from "effect/HashMap"
import * as HashSet from "effect/HashSet"
import * as Match from "effect/Match"
import * as O from "effect/Option"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as R from "effect/Record"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import { FsUtils, GlobOptions, jsonStringifyPretty } from "@beep/repo-utils"
import { doctestSourceMarker, isDoctestSourcePath } from "@beep/repo-utils/JSDoc/DoctestSource"

import { workspaceDirectories } from "../RepoWorkspaces.ts"
import { $RepoCliKitId } from "../internal/RepoCliKitId.ts"
import type {
  CheckerEngineExemption,
  ImplScriptDefault,
  JavaScriptBuildOverride,
  OwnSourceCheckOverride,
  PackageScriptsDrift,
  TaskScriptRule
} from "./PackageScripts.schemas.ts"
import {
  CheckerScriptName,
  ImplScriptDrift,
  NonCanonicalChecker,
  PackageKind,
  PackageScriptsReport,
  RetiredScriptName,
  ScriptsBlock,
  TaskScriptName,
  checkerEngineExemptions,
  generatedCheck,
  implScriptDefaults,
  isDeclarationOnlyBuild,
  javaScriptBuildOverrides,
  ownSourceCheckOverrides,
  renderTaskScriptBinding,
  retiredImplScripts,
  scriptsBlockFromRecord,
  taskScriptRules
} from "./PackageScripts.schemas.ts"

const $I = $RepoCliKitId.create("package-scripts/PackageScriptsPolicy")

/**
 * **Example** (Describe a policy failure)
 * ```ts
 * import { PackageScriptsPolicyError } from "@beep/repo-cli-kit/package-scripts/PackageScriptsPolicy"
 * console.log(PackageScriptsPolicyError.make({ message: "Invalid manifest", cause: "invalid JSON" }).message)
 * ```
 * @category errors
 */
export class PackageScriptsPolicyError extends S.TaggedError<
  PackageScriptsPolicyError,
  { readonly brand: unique symbol }
>()(
  $I`PackageScriptsPolicyError`,
  {
    message: S.String,
    cause: S.Defect({ includeStack: true })
  },
  $I.annoteError<PackageScriptsPolicyError>("PackageScriptsPolicyError", {
    description: "Filesystem or decoding failure while evaluating workspace scripts."
  })
) {}

/**
 * Manifest-path evidence for derived task presence; expected receives a single-manifest projection.
 * **Example** (Represent an empty census)
 * ```ts
 * import { DerivationEvidence } from "@beep/repo-cli-kit/package-scripts/PackageScriptsPolicy"
 * import * as HashSet from "effect/HashSet"
 * const evidence = DerivationEvidence.make({
 *   doctestOwners: HashSet.empty(),
 *   bypassingConfigs: HashSet.empty(),
 *   javaScriptBuilds: HashSet.empty(),
 *   ownSourceChecks: HashSet.empty(),
 * })
 * console.log(HashSet.size(evidence.doctestOwners)) // 0
 * ```
 * @category models
 */
export class DerivationEvidence extends S.Opaque<DerivationEvidence, { readonly brand: unique symbol }>()(
  S.Struct({
    doctestOwners: S.HashSet(S.String),
    bypassingConfigs: S.HashSet(S.String),
    javaScriptBuilds: S.HashSet(S.String).annotateKey({
      description: "Manifests whose reviewed javaScriptBuildOverrides row keeps their beep:build as written."
    }),
    ownSourceChecks: S.HashSet(S.String).annotateKey({
      description: "Manifests whose reviewed ownSourceCheckOverrides row keeps the no-emit check leading beep:check."
    })
  }).pipe(
    $I.annoteSchema("DerivationEvidence", {
      description:
        "Derived task membership, JavaScript-emit overrides and own-source check overrides keyed by repository-relative manifest path."
    })
  )
) {}

/**
 * Pure block evaluation and effectful workspace policy operations.
 * @category ports
 */
export interface PackageScriptsPolicyShape {
  readonly check: (repoRoot: string) => Effect.Effect<PackageScriptsReport, PackageScriptsPolicyError>
  readonly diff: (actual: ScriptsBlock, expected: ScriptsBlock) => ReadonlyArray<PackageScriptsDrift>
  readonly expected: (kind: PackageKind, actual: ScriptsBlock, evidence: DerivationEvidence) => ScriptsBlock
  readonly kindOf: (manifestPath: string) => Effect.Effect<PackageKind, PackageScriptsPolicyError>
  readonly rules: (kind: PackageKind) => ReadonlyArray<TaskScriptRule>
  readonly write: (repoRoot: string) => Effect.Effect<PackageScriptsReport, PackageScriptsPolicyError>
}

const decodeManifest = S.decodeEffect(S.fromJsonString(S.Record(S.String, S.Unknown)))
const scriptCodecs = R.fromEntries(
  A.map(PackageKind.literals, (kind) => {
    const codec = scriptsBlockFromRecord(kind)
    return [kind, { decode: S.decodeUnknownEffect(codec), encode: S.encodeEffect(codec) }] as const
  })
)
const policyError = (message: string) => (cause: unknown) => PackageScriptsPolicyError.make({ message, cause })
const rulesFor = (kind: PackageKind) => A.filter(taskScriptRules, (rule) => rule.kind === kind)
const isRetiredScriptName = S.is(RetiredScriptName)
const placeholder = S.String.check(S.isPattern(/(?:echo ['"]no codegen needed['"]|will be implemented)/u))
const isPlaceholder = S.is(placeholder)
const kindForDirectory = (dir: string): PackageKind =>
  Match.value(dir).pipe(
    Match.when(Str.startsWith("apps/"), () => "app" as const),
    Match.when(Str.startsWith("packages/tooling/tool/"), () => "tool" as const),
    Match.when(Str.startsWith("packages/ecosystem/"), () => "ecosystem" as const),
    Match.when(Str.startsWith("tools/"), () => "exempt" as const),
    Match.orElse(() => "library" as const)
  )

const seedImplementation = (
  kind: PackageKind,
  actual: ScriptsBlock,
  impls: ScriptsBlock["impls"],
  rule: TaskScriptRule,
  value: string
) => {
  if (rule.binding._tag !== "indirection" || HashMap.has(impls, rule.binding.impl)) return impls
  const binding = rule.binding
  const fallback = A.findFirst(implScriptDefaults, (row) => row.kind === kind && row.name === binding.impl)
  const previous = HashMap.get(actual.tasks, rule.name).pipe(O.filter((text) => text !== value))
  const implementation = previous.pipe(O.orElse(() => O.map(fallback, (row) => row.value)))
  if (O.isSome(implementation)) impls = HashMap.set(impls, binding.impl, implementation.value)

  return impls
}
const retireSeededImplementations = (kind: PackageKind, impls: ScriptsBlock["impls"], keepsJavaScriptBuild: boolean) =>
  A.reduce(retiredImplScripts, impls, (current, row) =>
    row.kind === kind &&
    !(keepsJavaScriptBuild && row.name === "beep:build") &&
    O.exists(HashMap.get(current, row.name), (value) => value === row.value)
      ? HashMap.set(current, row.name, row.replacement)
      : current
  )
const serveCheckAfterRetire = (impls: ScriptsBlock["impls"], keepsOwnSourceCheck: boolean): ScriptsBlock["impls"] =>
  keepsOwnSourceCheck
    ? impls
    : pipe(
        O.all([HashMap.get(impls, "beep:check"), HashMap.get(impls, "beep:build")]),
        O.flatMap(([check, build]) => generatedCheck(check, build)),
        O.map((check) => HashMap.set(impls, "beep:check", check)),
        O.getOrElse(() => impls)
      )
const ruleEnabled = (rule: TaskScriptRule, actual: ScriptsBlock, evidence: DerivationEvidence) =>
  Match.value(rule.presence).pipe(
    Match.tag("required", () => true),
    Match.tag("optional", () => HashMap.has(actual.tasks, rule.name)),
    Match.tag("absent", () => false),
    Match.tag(
      "derived",
      () => HashSet.size(evidence.doctestOwners) > 0 && HashSet.size(evidence.bypassingConfigs) === 0
    ),
    Match.exhaustive
  )

const missingOwnedTask = (actual: ScriptsBlock, rule: TaskScriptRule) =>
  rule.presence._tag === "required" && rule.binding._tag === "owned" && !HashMap.has(actual.tasks, rule.name)

const retireGeneratedDoctest = (kind: PackageKind, impls: ScriptsBlock["impls"], evidence: DerivationEvidence) => {
  if (HashSet.size(evidence.doctestOwners) > 0) return impls
  const command = HashMap.get(impls, "beep:doctest")
  if (O.isNone(command)) return impls
  return A.some(
    implScriptDefaults,
    (row) => row.kind === kind && row.name === "beep:doctest" && row.value === command.value
  )
    ? HashMap.remove(impls, "beep:doctest")
    : impls
}

const expectedBlock: PackageScriptsPolicyShape["expected"] = (kind, actual, evidence) => {
  if (PackageKind.is.exempt(kind)) return actual
  let tasks = actual.tasks
  let impls = actual.impls
  for (const rule of rulesFor(kind)) {
    const enabled = ruleEnabled(rule, actual, evidence)
    if (!enabled) {
      tasks = HashMap.remove(tasks, rule.name)
      continue
    }
    if (rule.binding._tag === "owned") continue
    const value = renderTaskScriptBinding(rule.binding)
    tasks = HashMap.set(tasks, rule.name, value)
    impls = seedImplementation(kind, actual, impls, rule, value)
  }
  impls = retireGeneratedDoctest(kind, impls, evidence)
  impls = retireSeededImplementations(kind, impls, HashSet.size(evidence.javaScriptBuilds) > 0)
  impls = serveCheckAfterRetire(impls, HashSet.size(evidence.ownSourceChecks) > 0)
  const extras = HashMap.filter(actual.extras, (_, name) => !isRetiredScriptName(name))
  return ScriptsBlock.make({ kind, tasks, impls, extras })
}

const taskDrift = (
  actual: ScriptsBlock,
  expected: ScriptsBlock,
  name: TaskScriptName
): ReadonlyArray<PackageScriptsDrift> => {
  const before = HashMap.get(actual.tasks, name)
  const after = HashMap.get(expected.tasks, name)
  if (name === "codegen" && O.isSome(before) && isPlaceholder(before.value))
    return [{ _tag: "placeholder", name, actual: before.value }]
  if (O.isNone(before)) return O.isSome(after) ? [{ _tag: "missing-task", name }] : []
  if (O.isNone(after)) return [{ _tag: "unexpected-task", name }]
  return before.value === after.value
    ? []
    : [{ _tag: "wrong-binding", name, expected: after.value, actual: before.value }]
}

const NOEMIT_BUILD_CONFIG = "tsconfig.check.json"
const NOEMIT_BUILD_REASON =
  "noEmit build needs turbo.json with tasks.build.outputs: [] (bun run beep create-package emits it)"
const decodeTurboBuildOutputs = S.decodeUnknownOption(
  S.fromJsonString(S.Struct({ tasks: S.Struct({ build: S.Struct({ outputs: S.Array(S.String) }) }) }))
)
const declaresEmptyBuildOutputs = (text: string): boolean =>
  O.exists(decodeTurboBuildOutputs(text), (turbo) => A.isReadonlyArrayEmpty(turbo.tasks.build.outputs))
const isNoEmitBuild = (actual: ScriptsBlock): boolean =>
  O.exists(HashMap.get(actual.impls, "beep:build"), Str.includes(NOEMIT_BUILD_CONFIG))
const noEmitBuildConflicts = (actual: ScriptsBlock, turboText: string): ReadonlyArray<PackageScriptsDrift> =>
  isNoEmitBuild(actual) && !declaresEmptyBuildOutputs(turboText)
    ? [{ _tag: "derivation-conflict", name: "build", reason: NOEMIT_BUILD_REASON }]
    : []

const UPSTREAM_BUILD_EDGE = "^build"
const OWN_BUILD_EDGE = "build"
const TURBO_EXTENDS = "$TURBO_EXTENDS$"
const OWN_BUILD_EDGE_REASON =
  'check of a build that is not declaration-only needs turbo.json with tasks.check.dependsOn: ["^build"] (bun run beep create-package emits it)'
const decodeTurboCheckDependsOn = S.decodeUnknownOption(
  S.fromJsonString(S.Struct({ tasks: S.Struct({ check: S.Struct({ dependsOn: S.Array(S.String) }) }) }))
)
const keepsCheckOffOwnBuild = (text: string): boolean =>
  O.exists(
    decodeTurboCheckDependsOn(text),
    ({ tasks }) =>
      A.contains(tasks.check.dependsOn, UPSTREAM_BUILD_EDGE) &&
      !A.contains(tasks.check.dependsOn, OWN_BUILD_EDGE) &&
      !A.contains(tasks.check.dependsOn, TURBO_EXTENDS)
  )
const ownBuildEdgeConflicts = (expected: ScriptsBlock, turboText: string): ReadonlyArray<PackageScriptsDrift> =>
  HashMap.has(expected.tasks, "check") &&
  !O.exists(HashMap.get(expected.impls, "beep:build"), isDeclarationOnlyBuild) &&
  !keepsCheckOffOwnBuild(turboText)
    ? [{ _tag: "derivation-conflict", name: "check", reason: OWN_BUILD_EDGE_REASON }]
    : []

const derivationConflicts = (evidence: DerivationEvidence, manifestPath: string, expected: ScriptsBlock) => {
  const conflicts: Array<PackageScriptsDrift> = []
  if (HashSet.has(evidence.bypassingConfigs, manifestPath))
    conflicts.push({
      _tag: "derivation-conflict",
      name: "doctest",
      reason: "Marked sources use a vitest config that bypasses vitest.shared.ts"
    })
  if (!HashSet.has(evidence.doctestOwners, manifestPath) && HashMap.has(expected.impls, "beep:doctest"))
    conflicts.push({
      _tag: "derivation-conflict",
      name: "doctest",
      reason: "No marked source remains. Review the custom beep:doctest command."
    })
  return conflicts
}

const retiredDrift = (actual: ScriptsBlock, expected: ScriptsBlock): ReadonlyArray<PackageScriptsDrift> => [
  ...A.flatMap(A.fromIterable(actual.impls), ([name, value]): ReadonlyArray<PackageScriptsDrift> =>
    O.match(
      O.filter(HashMap.get(expected.impls, name), (text) => text !== value),
      {
        onNone: () => [],
        onSome: (replacement) => [{ _tag: "retired-impl", name, expected: replacement, actual: value }]
      }
    )
  ),
  ...A.flatMap(A.fromIterable(actual.extras), ([name, value]): ReadonlyArray<PackageScriptsDrift> =>
    isRetiredScriptName(name) ? [{ _tag: "retired-script", name, actual: value }] : []
  )
]

const retiredDoctestDrift: PackageScriptsPolicyShape["diff"] = (actual, expected) =>
  HashMap.has(actual.impls, "beep:doctest") && !HashMap.has(expected.impls, "beep:doctest")
    ? [
        {
          _tag: "derivation-conflict",
          name: "doctest",
          reason: "No marked source remains for the generated beep:doctest command"
        }
      ]
    : []

const diffBlock: PackageScriptsPolicyShape["diff"] = (actual, expected) => {
  if (PackageKind.is.exempt(actual.kind)) return []
  const drift: Array<PackageScriptsDrift> = []
  for (const name of TaskScriptName.literals) {
    drift.push(...taskDrift(actual, expected, name))
  }
  for (const [name] of expected.impls) {
    if (!HashMap.has(actual.impls, name)) drift.push({ _tag: "missing-impl", name })
  }
  drift.push(...retiredDoctestDrift(actual, expected))
  drift.push(...retiredDrift(actual, expected))
  for (const rule of rulesFor(actual.kind)) {
    if (missingOwnedTask(actual, rule)) {
      drift.push({ _tag: "missing-task", name: rule.name })
    }
  }
  return drift
}

const COMMAND_WORD_SEPARATOR = /[\s;&|=()"'`]+/u
const isCheckerScriptName = S.is(CheckerScriptName)
const isNonCanonicalChecker = S.is(NonCanonicalChecker)
const CHECKER_PACKAGE_ALIASES: Readonly<Record<string, NonCanonicalChecker>> = {
  "@typescript/native-preview": "tsgo"
}
const normalizeCommandWord = flow(
  Str.replace(/(?<=.)@[^/@]*$/u, ""),
  (word: string) => O.getOrElse(R.get(CHECKER_PACKAGE_ALIASES, word), () => word),
  Str.split("/"),
  A.lastNonEmpty,
  Str.replace(/\.(?:[cm]?js|cmd|exe)$/u, "")
)
const commandCheckers = flow(
  Str.split(COMMAND_WORD_SEPARATOR),
  A.map(normalizeCommandWord),
  A.filter(isNonCanonicalChecker),
  A.dedupe
)
const isExempt = (
  exemptions: ReadonlyArray<CheckerEngineExemption>,
  manifest: string,
  script: string,
  engine: NonCanonicalChecker
) => A.some(exemptions, (row) => row.manifest === manifest && row.script === script && row.engine === engine)

const checkerEngineDrift = (
  exemptions: ReadonlyArray<CheckerEngineExemption>,
  manifestPath: string,
  actual: ScriptsBlock
): ReadonlyArray<PackageScriptsDrift> => {
  type Entry = readonly [name: string, value: string]
  const entries: ReadonlyArray<Entry> = [...HashMap.toEntries(actual.impls), ...HashMap.toEntries(actual.extras)]
  const scripts = A.sortWith(
    A.filter(entries, ([name]: Entry) => isCheckerScriptName(name)),
    ([name]: Entry) => name,
    Order.String
  )
  return A.flatMap(scripts, ([name, value]: Entry) => {
    const engines = commandCheckers(value)
    return A.map(
      A.filter(engines, (engine) => !isExempt(exemptions, manifestPath, name, engine)),
      (engine): PackageScriptsDrift => ({ _tag: "checker-engine", name, engine, actual: value })
    )
  })
}

const scaffoldDefault = (actual: ScriptsBlock, row: ImplScriptDefault, keepsOwnSourceCheck: boolean): string =>
  row.name !== "beep:check" || keepsOwnSourceCheck
    ? row.value
    : pipe(
        HashMap.get(actual.impls, "beep:build"),
        O.flatMap((build) => generatedCheck(row.value, build)),
        O.getOrElse(() => row.value)
      )

const implementationDrift = (actual: ScriptsBlock, keepsOwnSourceCheck: boolean): ReadonlyArray<ImplScriptDrift> =>
  A.getSomes(
    A.map(
      A.filter(implScriptDefaults, (row) => row.kind === actual.kind),
      (row) => {
        const expected = scaffoldDefault(actual, row, keepsOwnSourceCheck)
        return HashMap.get(actual.impls, row.name).pipe(
          O.filter((value) => value !== expected),
          O.map((value) => ImplScriptDrift.make({ name: row.name, expected, actual: value }))
        )
      }
    )
  )

/**
 * Evaluates root workspace members and repairs only policy-owned script text.
 *
 * **Details**
 *
 * Implementation scripts are package-owned: `write` rewrites one when it
 * exactly matches a retired generated value, and never the `beep:build` of a
 * manifest with a reviewed JavaScript-emit override. Without a reviewed
 * own-source check override, `write` also rewrites a `beep:check` that opens
 * with `tsrs -p tsconfig.check.json` through `generatedCheck`: when
 * `beep:build` runs the declaration-only build command the opening becomes
 * that command (`retiredCheckSegments`), and for any other build it becomes
 * `DECLARATION_CHECK_COMMAND` (`declarationCheckSegments`). The check's flags
 * and later segments are kept either way, and `check` reports the old opening
 * as retired-implementation drift until `write` runs. A check that opens with
 * any other command is left alone.
 *
 * When the last marked example leaves a package, `write` removes the generated
 * `beep:doctest` command. A custom implementation stays in place for review.
 *
 * `check` also reports a no-emit `beep:build` (`tsrs -p tsconfig.check.json`)
 * whose `turbo.json` does not set `tasks.build.outputs` to `[]`, since Turbo
 * otherwise warns "no output files found" on every root build; and a `check`
 * whose build is not declaration-only unless its `turbo.json` sets
 * `tasks.check.dependsOn` to `["^build"]` without extending the root list,
 * since the root `check` task depends on the package's own `build`.
 *
 * `tsrs` is the only TypeScript checker a `beep:build`, `beep:check` or
 * `beep:check:*` script may run. Every word of the command counts, so runner
 * flag values, wrappers and assignments cannot hide a checker; each word drops
 * a trailing `@<version>` and a `.js`/`.cjs`/`.mjs`/`.cmd`/`.exe` extension,
 * and `@typescript/native-preview` reads as `tsgo`. A `tsc` or `tsgo` word
 * fails unless `checkerEngineExemptions` holds a reviewed row for that script.
 *
 * **Example** (Construct the policy effect)
 * ```ts
 * import { PackageScriptsPolicy } from "@beep/repo-cli-kit/package-scripts/PackageScriptsPolicy"
 * import * as Effect from "effect/Effect"
 * console.log(Effect.isEffect(PackageScriptsPolicy.make("/repo"))) // true
 * ```
 * @category services
 */
export class PackageScriptsPolicy extends Context.Service<PackageScriptsPolicy, PackageScriptsPolicyShape>()(
  $I`PackageScriptsPolicy`,
  {
    make: Effect.fn("PackageScriptsPolicy.make")(function* (
      root: string,
      exemptions: ReadonlyArray<CheckerEngineExemption> = checkerEngineExemptions,
      overrides: ReadonlyArray<JavaScriptBuildOverride> = javaScriptBuildOverrides,
      checkOverrides: ReadonlyArray<OwnSourceCheckOverride> = ownSourceCheckOverrides
    ) {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const fsUtils = yield* FsUtils
      const workspaces = (repoRoot: string) =>
        workspaceDirectories(repoRoot).pipe(
          Effect.provideService(FileSystem.FileSystem, fs),
          Effect.provideService(Path.Path, path),
          Effect.mapError(policyError("Cannot discover workspaces"))
        )
      const kindOf = Effect.fn("PackageScriptsPolicy.kindOf")(function* (manifestPath: string) {
        const dirs = yield* workspaces(root)
        const absolute = path.resolve(root, manifestPath)
        const dir = path.dirname(absolute)
        if (!A.contains(dirs.pipe(HashMap.values, A.fromIterable), dir)) {
          return yield* PackageScriptsPolicyError.make({
            message: `Manifest outside workspace domain: ${manifestPath}`,
            cause: manifestPath
          })
        }
        return kindForDirectory(path.relative(root, dir))
      })
      const markedSource = Effect.fnUntraced(function* (repoRoot: string, source: string) {
        if (!isDoctestSourcePath(source)) return false
        const argument = Str.includes(doctestSourceMarker)
        const readFileString1 = yield* fs.readFileString(path.join(repoRoot, source))
        return argument(readFileString1)
      })
      const collectBypasses = Effect.fnUntraced(function* (
        repoRoot: string,
        entries: ReadonlyArray<string>,
        owners: HashSet.HashSet<string>
      ) {
        let bypasses = HashSet.empty<string>()
        for (const dir of entries) {
          const manifest = `${path.relative(repoRoot, dir)}/package.json`
          if (!HashSet.has(owners, manifest)) continue
          const configs = yield* fsUtils.globFiles("vitest*.config.ts", GlobOptions.make({ cwd: dir }))
          for (const config of configs) {
            const text = yield* fs.readFileString(path.join(dir, config))
            if (!Str.includes("vitest.shared.ts")(text)) bypasses = HashSet.add(bypasses, manifest)
          }
        }
        return bypasses
      })
      const collectEvidence = Effect.fnUntraced(function* (repoRoot: string, entries: ReadonlyArray<string>) {
        let owners = HashSet.empty<string>()
        const sources = yield* fsUtils.globFiles(
          ["packages/**/src/**/*.{ts,tsx}", "apps/**/src/**/*.{ts,tsx}"],
          GlobOptions.make({
            cwd: repoRoot,
            ignore: ["**/node_modules/**", "**/.context/**", "**/test/fixtures/**", "**/*.d.ts"]
          })
        )
        let drift = HashMap.empty<string, ReadonlyArray<PackageScriptsDrift>>()
        for (const source of sources) {
          if (!(yield* markedSource(repoRoot, source))) continue
          const owner = A.findFirst(entries, (dir) => Str.startsWith(`${dir}/`)(path.join(repoRoot, source)))
          if (O.isSome(owner)) owners = HashSet.add(owners, `${path.relative(repoRoot, owner.value)}/package.json`)
          else
            drift = HashMap.set(drift, source, [
              { _tag: "derivation-conflict", name: "doctest", reason: "Marked source has no workspace owner" }
            ])
        }
        const bypasses = yield* collectBypasses(repoRoot, entries, owners)
        const javaScriptBuilds = HashSet.fromIterable(A.map(overrides, (row) => row.manifest))
        const ownSourceChecks = HashSet.fromIterable(A.map(checkOverrides, (row) => row.manifest))
        return {
          evidence: DerivationEvidence.make({
            doctestOwners: owners,
            bypassingConfigs: bypasses,
            javaScriptBuilds,
            ownSourceChecks
          }),
          drift
        }
      })
      const processManifest = Effect.fnUntraced(function* (
        repoRoot: string,
        dir: string,
        evidence: DerivationEvidence,
        write: boolean
      ) {
        const manifestPath = `${path.relative(repoRoot, dir)}/package.json`
        const kind = kindForDirectory(path.relative(repoRoot, dir))
        if (PackageKind.is.exempt(kind)) return { manifestPath, rows: [], implDrift: [], written: false }
        const file = path.join(dir, "package.json")
        const text = yield* fs.readFileString(file)
        const manifest = yield* decodeManifest(text)
        const codec = O.getOrThrow(R.get(scriptCodecs, kind))
        const actual = yield* codec.decode(R.get(manifest, "scripts").pipe(O.getOrElse(() => ({}))))
        const local = DerivationEvidence.make({
          doctestOwners: HashSet.filter(evidence.doctestOwners, (entry) => entry === manifestPath),
          bypassingConfigs: HashSet.filter(evidence.bypassingConfigs, (entry) => entry === manifestPath),
          javaScriptBuilds: HashSet.filter(evidence.javaScriptBuilds, (entry) => entry === manifestPath),
          ownSourceChecks: HashSet.filter(evidence.ownSourceChecks, (entry) => entry === manifestPath)
        })
        const expected = expectedBlock(kind, actual, local)
        const turboFile = path.join(dir, "turbo.json")
        const turboText = (yield* fs.exists(turboFile)) ? yield* fs.readFileString(turboFile) : ""
        const conflicts = [
          ...derivationConflicts(evidence, manifestPath, expected),
          ...noEmitBuildConflicts(actual, turboText),
          ...ownBuildEdgeConflicts(expected, turboText),
          ...checkerEngineDrift(exemptions, manifestPath, actual)
        ]
        const rendered =
          write && A.isReadonlyArrayNonEmpty(diffBlock(actual, expected))
            ? `${yield* codec
                .encode(expected)
                .pipe(Effect.flatMap((scripts) => jsonStringifyPretty({ ...manifest, scripts })))}\n`
            : text
        const didWrite = rendered !== text
        if (didWrite) {
          yield* fs.writeFileString(file, rendered)
        }
        const effective = write ? expected : actual
        const rows = [...diffBlock(effective, expected), ...conflicts]
        const implDrift = implementationDrift(effective, HashSet.size(local.ownSourceChecks) > 0)
        return { manifestPath, rows, implDrift, written: didWrite }
      })
      const run = Effect.fn("PackageScriptsPolicy.run")(
        function* (repoRoot: string, write: boolean) {
          const dirs = yield* workspaces(repoRoot)
          const entries = A.sort(dirs.pipe(HashMap.values, A.fromIterable), Order.String)
          const census = yield* collectEvidence(repoRoot, entries)
          const { evidence } = census
          let drift = census.drift
          let implDrift = HashMap.empty<string, ReadonlyArray<ImplScriptDrift>>()
          let written = HashSet.empty<string>()
          for (const dir of entries) {
            const result = yield* processManifest(repoRoot, dir, evidence, write)
            if (A.isReadonlyArrayNonEmpty(result.implDrift))
              implDrift = HashMap.set(implDrift, result.manifestPath, result.implDrift)
            if (result.written) written = HashSet.add(written, result.manifestPath)
            if (A.isReadonlyArrayNonEmpty(result.rows)) drift = HashMap.set(drift, result.manifestPath, result.rows)
          }
          return PackageScriptsReport.make({
            schemaVersion: "package-scripts-report/v1",
            rules: "package-scripts-rules/v1",
            manifests: entries.length,
            drift,
            implDrift,
            written
          })
        },
        Effect.mapError(policyError("Cannot evaluate scripts policy"))
      )
      return {
        kindOf,
        rules: rulesFor,
        expected: expectedBlock,
        diff: diffBlock,
        check: (repoRoot: string) => run(repoRoot, false),
        write: (repoRoot: string) => run(repoRoot, true)
      }
    })
  }
) {}
