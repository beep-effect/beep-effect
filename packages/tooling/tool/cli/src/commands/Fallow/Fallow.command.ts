/**
 * Fallow integration helpers for repo quality experiments.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import { pipe } from "effect/Function"
import * as HashMap from "effect/HashMap"
import * as O from "effect/Option"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as R from "effect/Record"
import * as S from "effect/Schema"
import * as Command from "effect/cli/Command"
import * as Flag from "effect/cli/Flag"

import { workspaceMembers } from "@beep/repo-cli-kit/RepoWorkspaces"
import { failWithPrintedExit, failWithReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError"
import { runCaptured } from "@beep/repo-cli-kit/process/StepExec"
import { findRepoRoot, jsonStringifyPretty } from "@beep/repo-utils"
import { LiteralKit } from "@beep/schema"
import { A, Str } from "@beep/utils"

import { $RepoCliId } from "../../internal/RepoCliId.ts"
import { ContextLayout } from "../ContextLayout.ts"

const $I = $RepoCliId.create("commands/Fallow/Fallow.command")

const FALLOW_CONFIG_SCHEMA_URL = "https://raw.githubusercontent.com/fallow-rs/fallow/main/schema.json"
const DEFAULT_BOUNDARY_CONFIG_PATH = "ledgers/fallow.boundaries.generated.jsonc"
const ROOT_FALLOW_CONFIG_FILENAME = ".fallowrc.jsonc"

type FallowBoundaryZone = {
  readonly name: string
  readonly patterns: ReadonlyArray<string>
}

type FallowBoundaryRule = {
  readonly from: string
  readonly allow: ReadonlyArray<string>
  readonly allowTypeOnly: ReadonlyArray<string>
}

const FallowBoundaryPackageRole = LiteralKit([
  "contract",
  "domain",
  "drivers",
  "foundation",
  "host",
  "local",
  "web",
  "other",
  "server",
  "tables",
  "ui"
])
type FallowBoundaryPackageRole = typeof FallowBoundaryPackageRole.Type
const isBoundaryRole = S.is(FallowBoundaryPackageRole)

type FallowBoundaryWorkspaceEntry = {
  readonly name: string
  readonly workspacePath: string
  readonly sourceDependencies: ReadonlyArray<string>
  readonly declaredDependencies: ReadonlyArray<string>
  readonly context: string
  readonly role: FallowBoundaryPackageRole
}

type FallowDoctrineRule = {
  readonly ruleId: string
  readonly fromRole: FallowBoundaryPackageRole
  readonly forbiddenTargetRoles: ReadonlyArray<FallowBoundaryPackageRole>
  readonly foreignOnly?: boolean
}

type FallowDoctrineManifestViolation = {
  readonly ruleId: string
  readonly from: string
  readonly fromRole: FallowBoundaryPackageRole
  readonly to: string
  readonly toRole: FallowBoundaryPackageRole
}

type FallowBoundaryConfig = {
  readonly $schema: string
  readonly extends: ReadonlyArray<string>
  readonly boundaries: {
    readonly zones: ReadonlyArray<FallowBoundaryZone>
    readonly rules: ReadonlyArray<FallowBoundaryRule>
  }
  readonly rules: {
    readonly "boundary-violation": "warn"
  }
}

class FallowBoundaryViolation extends S.Opaque<FallowBoundaryViolation, { readonly brand: unique symbol }>()(
  S.Struct({
    from_path: S.String,
    via_path: S.optionalKey(S.NullOr(S.String)),
    to_path: S.String,
    from_zone: S.String,
    to_zone: S.String,
    import_specifier: S.String,
    line: S.Finite,
    col: S.Finite
  }).pipe(
    $I.annoteSchema("FallowBoundaryViolation", {
      description: "Boundary violation emitted by `fallow dead-code --boundary-violations`."
    })
  )
) {}

class FallowBoundaryReport extends S.Opaque<FallowBoundaryReport, { readonly brand: unique symbol }>()(
  S.Struct({
    boundary_violations: S.Array(FallowBoundaryViolation)
  }).pipe(
    $I.annoteSchema("FallowBoundaryReport", {
      description: "Fallow boundary report subset used for doctrine-pinned layer checks."
    })
  )
) {}

const decodeFallowBoundaryReport = S.decodeUnknownEffect(S.fromJsonString(FallowBoundaryReport))

const DOCTRINE_BOUNDARY_RULES: ReadonlyArray<FallowDoctrineRule> = [
  {
    ruleId: "doctrine:contract-deny-implementation",
    fromRole: "contract",
    forbiddenTargetRoles: ["contract", "domain", "drivers", "host", "local", "web", "server", "tables", "ui"]
  },
  {
    ruleId: "doctrine:domain-deny-implementation",
    fromRole: "domain",
    forbiddenTargetRoles: ["domain", "web", "local", "ui"]
  },
  {
    ruleId: "doctrine:host-deny-foreign-domain",
    fromRole: "host",
    forbiddenTargetRoles: ["domain"],
    foreignOnly: true
  },
  {
    ruleId: "doctrine:host-deny-implementation",
    fromRole: "host",
    forbiddenTargetRoles: ["host", "local", "web", "ui", "server"]
  },
  {
    ruleId: "doctrine:local-deny-foreign-model",
    fromRole: "local",
    forbiddenTargetRoles: ["contract", "domain"],
    foreignOnly: true
  },
  {
    ruleId: "doctrine:local-deny-implementation",
    fromRole: "local",
    forbiddenTargetRoles: ["host", "local", "web", "ui", "server", "tables"]
  },
  {
    ruleId: "doctrine:web-deny-foreign-model",
    fromRole: "web",
    forbiddenTargetRoles: ["contract", "domain", "local"],
    foreignOnly: true
  },
  {
    ruleId: "doctrine:web-deny-implementation",
    fromRole: "web",
    forbiddenTargetRoles: ["web", "host", "server", "tables"]
  },
  {
    ruleId: "doctrine:domain-deny-foreign-contract",
    fromRole: "domain",
    forbiddenTargetRoles: ["contract"],
    foreignOnly: true
  },
  {
    ruleId: "doctrine:domain-deny-drivers-tables-server",
    fromRole: "domain",
    forbiddenTargetRoles: ["drivers", "tables", "server", "host"]
  },
  {
    ruleId: "doctrine:tables-deny-server",
    fromRole: "tables",
    forbiddenTargetRoles: ["server", "host"]
  },
  {
    ruleId: "doctrine:ui-deny-server",
    fromRole: "ui",
    forbiddenTargetRoles: ["server", "host"]
  }
]

const normalizeSlashes = Str.replaceAll("\\", "/")

const classifyWorkspace = (
  workspacePath: string
): Pick<FallowBoundaryWorkspaceEntry, "workspacePath" | "context" | "role"> => {
  const [root, context = "", layer] = Str.split(workspacePath, "/")
  if (root !== "packages" || context === "ecosystem") return { workspacePath, context, role: "other" }
  if (context === "foundation" || context === "drivers") return { workspacePath, context, role: context }
  const role = isBoundaryRole(layer) && layer !== "foundation" && layer !== "drivers" ? layer : "other"
  return { workspacePath, context, role }
}

const doctrineRuleFor = (
  from: FallowBoundaryWorkspaceEntry,
  to: FallowBoundaryWorkspaceEntry
): O.Option<Pick<FallowDoctrineRule, "ruleId">> => {
  if (from.role === "foundation" && to.role !== "foundation") {
    return O.some({ ruleId: "doctrine:foundation-only-foundation" })
  }
  if (from.role === "drivers" && to.role !== "foundation" && to.role !== "drivers") {
    return O.some({ ruleId: "doctrine:drivers-only-foundation-and-drivers" })
  }
  return A.findFirst(
    DOCTRINE_BOUNDARY_RULES,
    (rule) =>
      rule.fromRole === from.role &&
      A.contains(rule.forbiddenTargetRoles, to.role) &&
      to.workspacePath !== "packages/shared/domain" &&
      from.name !== to.name &&
      (rule.foreignOnly !== true || from.context !== to.context)
  )
}

const workspaceEntryByName = (
  entries: ReadonlyArray<FallowBoundaryWorkspaceEntry>
): HashMap.HashMap<string, FallowBoundaryWorkspaceEntry> =>
  HashMap.fromIterable(A.map(entries, (entry) => [entry.name, entry] as const))

const resolveBoundaryWorkspaceEntries = Effect.fn("Fallow.resolveBoundaryWorkspaceEntries")(function* (
  repoRoot: string
) {
  const path = yield* Path.Path
  const fs = yield* FileSystem.FileSystem
  const members = yield* workspaceMembers(repoRoot)
  const entries = yield* Effect.forEach(
    members,
    Effect.fnUntraced(function* (member) {
      const directory = yield* fs.realPath(member.path)
      const workspacePath = normalizeSlashes(path.relative(repoRoot, directory))
      yield* ContextLayout.checkExisting(workspacePath, member.name, member.manifestRecord.beep)
      return {
        ...classifyWorkspace(workspacePath),
        name: member.name,
        declaredDependencies: R.keys(member.allDependencies),
        sourceDependencies: [
          ...R.keys(member.dependencies),
          ...R.keys(member.peerDependencies),
          ...R.keys(member.optionalDependencies)
        ]
      }
    }),
    { concurrency: 1 }
  )
  return A.sort(
    entries,
    Order.mapInput(Order.String, (entry: FallowBoundaryWorkspaceEntry) => entry.name)
  )
})

const findDoctrineManifestViolations = (
  workspaceEntries: ReadonlyArray<FallowBoundaryWorkspaceEntry>
): ReadonlyArray<FallowDoctrineManifestViolation> => {
  const entriesByName = workspaceEntryByName(workspaceEntries)

  return pipe(
    workspaceEntries,
    A.flatMap((entry) =>
      pipe(
        entry.role === "foundation" || entry.role === "drivers" ? entry.sourceDependencies : entry.declaredDependencies,
        A.map((dependencyName) =>
          pipe(
            HashMap.get(entriesByName, dependencyName),
            O.flatMap((target) =>
              pipe(
                doctrineRuleFor(entry, target),
                O.map((rule) => ({
                  ruleId: rule.ruleId,
                  from: entry.name,
                  fromRole: entry.role,
                  to: target.name,
                  toRole: target.role
                }))
              )
            )
          )
        ),
        A.getSomes
      )
    ),
    A.sort(
      Order.mapInput(
        Order.String,
        (violation: FallowDoctrineManifestViolation) => `${violation.from}\0${violation.to}\0${violation.ruleId}`
      )
    )
  )
}

const makeBoundaryConfig = Effect.fn("Fallow.makeBoundaryConfig")(function* (
  repoRoot: string,
  rootConfigExtendsPath: string
) {
  const workspaceEntries = yield* resolveBoundaryWorkspaceEntries(repoRoot)
  const entriesByName = workspaceEntryByName(workspaceEntries)

  const zones = pipe(
    workspaceEntries,
    A.map((entry): FallowBoundaryZone => ({
      name: entry.name,
      patterns: [`${entry.workspacePath}/src/**`]
    }))
  )

  const rules = pipe(
    workspaceEntries,
    A.map((entry): FallowBoundaryRule => {
      const allow = pipe(
        [entry.name, ...entry.sourceDependencies],
        A.dedupe,
        A.map((dependencyName) =>
          pipe(
            HashMap.get(entriesByName, dependencyName),
            O.filter((target) => O.isNone(doctrineRuleFor(entry, target))),
            O.map((target) => target.name)
          )
        ),
        A.getSomes,
        A.sort(Order.String)
      )

      return {
        from: entry.name,
        allow,
        allowTypeOnly: allow
      }
    })
  )

  return {
    $schema: FALLOW_CONFIG_SCHEMA_URL,
    extends: [rootConfigExtendsPath],
    boundaries: {
      zones,
      rules
    },
    rules: {
      "boundary-violation": "warn"
    }
  } satisfies FallowBoundaryConfig
})

const renderBoundaryConfig = Effect.fn("Fallow.renderBoundaryConfig")(function* (repoRoot: string, outputPath: string) {
  const path = yield* Path.Path
  const rootConfigExtendsPath = normalizeSlashes(
    path.relative(path.dirname(outputPath), path.join(repoRoot, ROOT_FALLOW_CONFIG_FILENAME))
  )
  const config = yield* makeBoundaryConfig(repoRoot, rootConfigExtendsPath)
  const configText = yield* jsonStringifyPretty(config)

  return `${configText}\n`
})

/**
 * Repository-relative path of the committed Fallow boundary config.
 *
 * **Example** (Show the generated config path)
 *
 * ```ts
 * import { FALLOW_BOUNDARY_CONFIG_PATH } from "@beep/repo-cli/commands/Fallow"
 *
 * console.log(FALLOW_BOUNDARY_CONFIG_PATH)
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const FALLOW_BOUNDARY_CONFIG_PATH = DEFAULT_BOUNDARY_CONFIG_PATH

/**
 * Render the committed Fallow boundary config from the current workspace dependency edges.
 *
 * **Details**
 *
 * The text is exactly what `beep fallow boundaries --write` stores, so
 * `beep tsconfig-sync` can plan the same file without spawning the command.
 *
 * **Example** (Render the boundary config for a repo root)
 *
 * ```ts
 * import { renderFallowBoundaryConfig } from "@beep/repo-cli/commands/Fallow"
 * import * as Effect from "effect/Effect";
 * // Provide FileSystem, Path and FsUtils to run the effect.
 * const program = renderFallowBoundaryConfig("/repo")
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @param repoRoot - Absolute repository root directory.
 * @returns The absolute config path and its expected text.
 * @category utilities
 * @since 0.0.0
 */
export const renderFallowBoundaryConfig = Effect.fn("Fallow.renderFallowBoundaryConfig")(function* (repoRoot: string) {
  const path = yield* Path.Path
  const filePath = path.join(repoRoot, DEFAULT_BOUNDARY_CONFIG_PATH)
  const content = yield* renderBoundaryConfig(repoRoot, filePath)

  return { filePath, content } as const
})

const extractJsonDocumentText = (output: string): O.Option<string> =>
  pipe(
    Str.match(/\{[\s\S]*\}/u)(output),
    O.flatMap((match) => O.fromUndefinedOr(match[0]))
  )

const runFallowBoundaryReport = Effect.fn("Fallow.runFallowBoundaryReport")(function* (
  repoRoot: string,
  configPath: string
) {
  const args = [
    "run",
    "fallow",
    "--",
    "dead-code",
    "--boundary-violations",
    "--config",
    configPath,
    "--format",
    "json",
    "--quiet"
  ] as const
  const { output } = yield* runCaptured({
    command: "bun",
    args,
    cwd: repoRoot,
    extendEnv: true
  })
  const jsonText = yield* pipe(
    extractJsonDocumentText(output),
    O.match({
      onNone: () => failWithPrintedExit("fallow boundaries: Fallow did not emit a JSON boundary report."),
      onSome: Effect.succeed
    })
  )

  return yield* decodeFallowBoundaryReport(jsonText)
})

const doctrineViolationForReportFinding = (
  entriesByName: HashMap.HashMap<string, FallowBoundaryWorkspaceEntry>,
  violation: FallowBoundaryViolation
): O.Option<readonly [string, FallowBoundaryWorkspaceEntry, FallowBoundaryWorkspaceEntry, FallowBoundaryViolation]> =>
  O.gen(function* () {
    const fromEntry = yield* HashMap.get(entriesByName, violation.from_zone)
    const toEntry = yield* HashMap.get(entriesByName, violation.to_zone)
    const ruleId = yield* doctrineRuleFor(fromEntry, toEntry).pipe(
      O.map((rule) => rule.ruleId),
      O.orElse(() => (violation.via_path == null ? O.some("doctrine:declare-source-dependency") : O.none()))
    )
    return [ruleId, fromEntry, toEntry, violation] as const
  })

const renderManifestDoctrineViolation = (violation: FallowDoctrineManifestViolation): string =>
  `- ${violation.ruleId}: ${violation.from} (${violation.fromRole}) declares ${violation.to} (${violation.toRole})`

const renderSourceDoctrineViolation = (
  violation: readonly [string, FallowBoundaryWorkspaceEntry, FallowBoundaryWorkspaceEntry, FallowBoundaryViolation]
): string => {
  const [ruleId, fromEntry, toEntry, finding] = violation
  if (ruleId === "doctrine:declare-source-dependency") {
    return `- ${ruleId}: ${finding.from_path}:${finding.line}:${finding.col} imports ${toEntry.name}. Declare it as a source dependency of ${fromEntry.name} or move the import to a test.`
  }
  return `- ${ruleId}: ${finding.from_path}:${finding.line}:${finding.col} imports ${finding.import_specifier} (${fromEntry.name}/${fromEntry.role} -> ${toEntry.name}/${toEntry.role})`
}

const checkDoctrineBoundaries = Effect.fn("Fallow.checkDoctrineBoundaries")(function* (
  repoRoot: string,
  configPath: string
) {
  const workspaceEntries = yield* resolveBoundaryWorkspaceEntries(repoRoot)
  const entriesByName = workspaceEntryByName(workspaceEntries)
  const manifestViolations = findDoctrineManifestViolations(workspaceEntries)
  const report = yield* runFallowBoundaryReport(repoRoot, configPath).pipe(
    Effect.catch(
      Effect.fn(function* () {
        yield* Console.error("fallow boundaries: failed to run Fallow boundary analyzer for doctrine checks.")
        return yield* failWithReportedExit("fallow boundaries: doctrine analyzer failed.")
      })
    )
  )
  const sourceViolations = pipe(
    report.boundary_violations,
    A.map((violation) => doctrineViolationForReportFinding(entriesByName, violation)),
    A.getSomes
  )

  if (A.isReadonlyArrayEmpty(manifestViolations) && A.isReadonlyArrayEmpty(sourceViolations)) {
    yield* Console.log("fallow boundaries: doctrine-pinned layer-legality checks passed.")
    return
  }

  yield* Console.error("fallow boundaries: doctrine-pinned layer-legality violations found.")
  if (A.isReadonlyArrayNonEmpty(manifestViolations)) {
    yield* Console.error("Manifest dependency violations:")
    yield* Effect.forEach(
      manifestViolations,
      (violation) => Console.error(renderManifestDoctrineViolation(violation)),
      { concurrency: 1, discard: true }
    )
  }
  if (A.isReadonlyArrayNonEmpty(sourceViolations)) {
    yield* Console.error("Source import violations:")
    yield* Effect.forEach(sourceViolations, (violation) => Console.error(renderSourceDoctrineViolation(violation)), {
      concurrency: 1,
      discard: true
    })
  }
  return yield* failWithReportedExit("fallow boundaries: doctrine-pinned layer-legality violations detected.")
})

const resolveOutputPath = Effect.fn("Fallow.resolveOutputPath")(function* (repoRoot: string, output: string) {
  const path = yield* Path.Path
  return path.isAbsolute(output) ? output : path.join(repoRoot, output)
})

const writeBoundaryConfig = Effect.fn("Fallow.writeBoundaryConfig")(function* (
  outputPath: string,
  expectedText: string
) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path

  yield* fs.makeDirectory(path.dirname(outputPath), { recursive: true })
  yield* fs.writeFileString(outputPath, expectedText)
})

const checkBoundaryConfig = Effect.fn("Fallow.checkBoundaryConfig")(function* (
  outputPath: string,
  expectedText: string
) {
  const fs = yield* FileSystem.FileSystem
  const existingText = yield* fs.readFileString(outputPath).pipe(
    Effect.catch(
      Effect.fn(function* (error) {
        yield* Console.error(`fallow boundaries: failed to read ${outputPath}: ${error.message}`)
        return yield* failWithReportedExit("fallow boundaries: generated config is missing or unreadable.")
      })
    )
  )

  if (existingText === expectedText) {
    yield* Console.log(`fallow boundaries: ${outputPath} is up to date.`)
    return
  }

  yield* Console.error(`fallow boundaries: ${outputPath} is stale.`)
  yield* Console.error("Run `bun run config-sync` (or `bun run fallow:boundaries:write`) to refresh it.")
  return yield* failWithReportedExit("fallow boundaries: generated config drift detected.")
})

const boundariesCommand = Command.make(
  "boundaries",
  {
    output: Flag.String("output").pipe(
      Flag.withAlias("o"),
      Flag.withDefault(DEFAULT_BOUNDARY_CONFIG_PATH),
      Flag.withDescription("Generated Fallow boundary config path")
    ),
    write: Flag.Boolean("write").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Write the generated boundary config")
    ),
    check: Flag.Boolean("check").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Fail when the generated boundary config is stale")
    )
  },
  Effect.fn(function* ({ output, write, check }) {
    if (write && check) {
      yield* Console.error("fallow boundaries: --write and --check are mutually exclusive.")
      return yield* failWithReportedExit("fallow boundaries: choose either --write or --check.")
    }

    const repoRoot = yield* findRepoRoot()
    const outputPath = yield* resolveOutputPath(repoRoot, output)
    const expectedText = yield* renderBoundaryConfig(repoRoot, outputPath)

    if (write) {
      yield* writeBoundaryConfig(outputPath, expectedText)
      yield* Console.log(`fallow boundaries: wrote ${outputPath}.`)
      return
    }

    if (check) {
      yield* checkBoundaryConfig(outputPath, expectedText)
      yield* checkDoctrineBoundaries(repoRoot, outputPath)
      return
    }

    yield* Console.log(expectedText)
  })
).pipe(Command.withDescription("Generate the advisory Fallow boundary config from workspace dependency metadata"))

/**
 * Fallow quality-tooling command group.
 *
 * **Example** (Run fallow command group)
 *
 * ```ts
 * import { fallowCommand } from "@beep/repo-cli/commands/Fallow"
 * import * as Command from "effect/cli/Command";
 * import * as Effect from "effect/Effect";
 * const run = Command.run(fallowCommand, { version: "0.0.0" })
 * console.log(Effect.isEffect(run)) // true
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const fallowCommand = Command.make("fallow", {}, () => Console.log("Available Fallow helpers: boundaries")).pipe(
  Command.withDescription("Fallow quality-tooling helpers"),
  Command.withSubcommands([boundariesCommand])
)
