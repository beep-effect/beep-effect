/**
 * Sealed coverage artifacts shared by CI test producers and the report-only gate.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as P from "effect/Predicate"
import * as R from "effect/Record"
import * as Result from "effect/Result"
import * as S from "effect/Schema"
import * as Semaphore from "effect/Semaphore"
import * as Str from "effect/String"
import * as Tuple from "effect/Tuple"

import { IstanbulCoverageProvider } from "@vitest/coverage-istanbul/dist/provider.js"
import type { FileCoverage } from "@vitest/istanbul-lib-coverage"
import { createCoverageMap, createFileCoverage } from "@vitest/istanbul-lib-coverage"
import { createInstrumenter } from "@vitest/istanbul-lib-instrument"
import { Node, Project, ts } from "ts-morph"
import type { Vitest } from "vitest/node"
import { createVitest } from "vitest/node"

import { Git } from "@beep/git/Git"
import { messageWithCause } from "@beep/repo-cli-kit/cli/CommandErrorFields"
import { configStringOption } from "@beep/repo-cli-kit/cli/EnvConfig"
import {
  createContainedFileString,
  readContainedFileStringNoFollow,
  writeContainedFileString
} from "@beep/repo-cli-kit/cli/FsGuards"
import { runCaptured } from "@beep/repo-cli-kit/process/index"
import { sha256Hex } from "@beep/repo-utils/Sha256Hex"
import * as O from "@beep/utils/Option"

import { ForbiddenWrite } from "../../../internal/github/LockReplay.schema.ts"
import { QualityTaskConfigurationError } from "../Quality.errors.ts"
import type { CoverageProducerCompareOptions, CoverageProducerWriteOptions } from "./CoverageArtifacts.schemas.ts"
import {
  CoveragePackageArtifact,
  CoverageProducerIdentity,
  CoverageProducerManifest,
  CoverageProducerPackage,
  CoverageRawFile,
  CoverageRuntimeReceipt,
  CoverageSourceIdentity,
  CoverageUnsealedRun,
  ModelEvidence
} from "./CoverageArtifacts.schemas.ts"
import { CoverageDiagnostic } from "./CoverageDiagnostic.schemas.ts"
import { reportCoverageDiagnostics } from "./CoverageDiagnostics.service.ts"
import { coverageProducerEnvironment } from "./CoverageEnvironment.ts"
import {
  CoverageSnapshotEntry,
  CoverageUncoveredLines,
  compareCoverageRegressionBaseline,
  coveragePackageBaselineFromSummaryForTesting
} from "./CoverageRegression.ts"

export {
  CoverageProducerCompareOptions,
  CoverageProducerIdentity,
  CoverageProducerPackage,
  CoverageProducerPartition,
  CoverageProducerWriteOptions,
  CoverageRuntimeReceipt
} from "./CoverageArtifacts.schemas.ts"

const configurationError = (message: string) => QualityTaskConfigurationError.new(`Coverage artifact: ${message}`)
const boundaryError = (message: string) => (cause: unknown) => configurationError(messageWithCause(message, cause))
const mapError = (message: string) => QualityTaskConfigurationError.mapError(`Coverage artifact: ${message}`)
const sorted = (values: ReadonlyArray<string>) => A.sort(A.dedupe(values), Order.String)
const sameStrings = A.makeEquivalence(Str.Equivalence)
const decodeSourceFiles = S.decodeUnknownEffect(S.fromJsonString(S.Array(S.String)))
const encodeString = S.encodeEffect(S.fromJsonString(S.String))
const encodeJson = S.encodeUnknownEffect(S.fromJsonString(S.Unknown))
const decodeRaw = S.decodeUnknownEffect(S.fromJsonString(S.Record(S.String, CoverageRawFile)))
const ManifestJson = S.fromJsonString(CoverageProducerManifest)
const encodeManifest = S.encodeEffect(ManifestJson)
const decodeManifest = S.decodeUnknownEffect(ManifestJson, { onExcessProperty: "error" })
const solverSha256 = S.Literal("591c5a534abf69c74d6c21813ef36c7e1b2d9b6151bf871a7be4803f542fa377")
const exploreBounds = {
  solverSha256,
  engine: S.tag("Explore.check"),
  depth: S.tag(3),
  budget: S.tag(1000),
  complete: S.tag(3)
}
const DocketSearch = S.Struct({
  ...exploreBounds,
  model: S.tag("Docket"),
  sequences: S.tag(28),
  states: S.tag(12)
})
const BatchSearch = S.Struct({
  ...exploreBounds,
  model: S.Literal("Batch"),
  sequences: S.Literal(5),
  states: S.Literal(5)
})
const ReviewBatchSearch = S.Struct({
  ...exploreBounds,
  model: S.tag("ReviewBatch"),
  sequences: S.tag(125),
  states: S.tag(94)
})
const AuthorizeSearch = S.Struct({
  model: S.tag("Authorize"),
  engine: S.tag("enumeration"),
  staffingPairs: S.tag(16),
  reads: S.tag(576)
})
const RevisionStepSearch = S.Struct({
  model: S.Literal("RevisionStep"),
  engine: S.Literal("enumeration"),
  items: S.Tuple([S.Literal("x"), S.Literal("y")]),
  revisions: S.Tuple([S.Literal(1), S.Literal(2), S.Literal(9007199254740990), S.Literal(9007199254740991)]),
  depth: S.Literal(3),
  histories: S.Literal(512)
})
const QuestionSearch = S.Struct({
  model: S.tag("Question"),
  engine: S.tag("enumeration"),
  sizes: S.Tuple([S.tag(2), S.tag(3), S.tag(4), S.tag(5)]),
  depth: S.tag(3),
  histories: S.tag(20672)
})
const proofCommand = (command: string, paths: number) =>
  S.Struct({ command: S.Literal(command), paths: S.Literal(paths), schema: S.Literal("Proved") })
const proofEngine = { solverSha256, engine: S.Literal("Prove.report"), proved: S.Literal(true) }
const batchRules = {
  commands: S.Tuple([proofCommand("RecordVerdict", 2), proofCommand("LockBatch", 3)]),
  invariants: S.Tuple([S.Literal("OnlyRecordedBatchesLock")]),
  transitions: S.Tuple([S.Literal("NoWritesAfterLock")])
}
const nativeBatch = (model: string, standing: string) =>
  S.Struct({
    complete: S.Literal(true),
    depth: S.Literal(3),
    transitions: S.Literal(32),
    rules: S.Tuple([
      S.Struct({ name: S.Literal(`${model}.OnlyRecordedBatchesLock`), standing: S.Literal("proved") }),
      S.Struct({ name: S.Literal(`${model}.NoWritesAfterLock`), standing: S.Literal(standing) })
    ])
  })
const strictEvidence = (schema: S.ConstraintDecoder<unknown, never>) =>
  S.decodeUnknownOption(schema, { onExcessProperty: "error" })
const reviewBatchFile = "packages/review/domain/test/ReviewBatch.test.ts"
const lockReplayTitle = "replays the exact verdict, lock and refused verdict on a fresh ReviewBatch"
const LockReplay = S.Struct({
  trace: ForbiddenWrite.fields.trace,
  outcome: S.Literal("BatchAlreadyLocked")
})
const nightlyBounds = {
  depth: S.Literal(5),
  complete: S.Literal(5),
  budget: S.Literal(30000)
}
const modelObligations = [
  {
    owner: "@beep/intake-domain",
    file: "packages/intake/domain/test/Docket.test.ts",
    checks: [
      {
        title: "proves completed messages cannot change and every attempt leaves the initial state",
        decodeEvidence: strictEvidence(
          S.Struct({
            modelProof: S.Struct({
              ...proofEngine,
              model: S.Literal("Docket"),
              commands: S.Tuple([proofCommand("AssessMessage", 11)]),
              invariants: S.Tuple([]),
              transitions: S.Tuple([
                S.Literal("NoWritesAfterSettlement"),
                S.Literal("OnlyFailuresRetry"),
                S.Literal("OnlyProvisionalEntriesRequestReview"),
                S.Literal("AttemptsLeaveUnseen")
              ])
            })
          })
        )
      },
      {
        title: "reaches both events and rejection within three attempts",
        decodeEvidence: strictEvidence(S.Struct({ modelSearch: DocketSearch })),
        nightly: {
          title: "checks settlement and retry across five attempts",
          decodeEvidence: strictEvidence(
            S.Struct({
              modelSearch: DocketSearch.pipe(
                S.fieldsAssign({
                  ...nightlyBounds,
                  sequences: S.Literal(48),
                  states: S.Literal(20)
                })
              )
            })
          )
        }
      }
    ]
  },
  {
    owner: "@beep/matters-domain",
    file: "packages/matters/domain/test/Authorize.search.test.ts",
    checks: [
      {
        title: "checks both namespaces for every pair of two-matter staffing subsets",
        decodeEvidence: strictEvidence(S.Struct({ modelSearch: AuthorizeSearch })),
        nightly: {
          title: "checks both namespaces for every pair of three-matter staffing subsets",
          decodeEvidence: strictEvidence(
            S.Struct({
              modelSearch: AuthorizeSearch.pipe(
                S.fieldsAssign({ staffingPairs: S.Literal(64), reads: S.Literal(4096) })
              )
            })
          )
        }
      },
      {
        title: "proves grant union and principal isolation for every two-matter grant triple",
        decodeEvidence: strictEvidence(
          S.Struct({
            modelProof: S.Struct({
              model: S.Literal("Authorize"),
              engine: S.Literal("finite-table"),
              rule: S.Literal("IsolatedGrantUnion"),
              policies: S.Literal(64),
              reads: S.Literal(256),
              proved: S.Literal(true)
            })
          })
        )
      }
    ]
  },
  {
    owner: "@beep/review-domain",
    file: "packages/review/domain/test/Batch.prove.test.ts",
    checks: [
      {
        title: "proves a batch must have a verdict before locking and cannot change after locking",
        decodeEvidence: strictEvidence(
          S.Struct({ modelProof: S.Struct({ ...proofEngine, model: S.Literal("Batch"), ...batchRules }) })
        )
      },
      {
        title: "explores the qualification batch across three commands",
        decodeEvidence: strictEvidence(S.Struct({ modelSearch: BatchSearch })),
        nightly: {
          title: "explores the qualification batch across five commands",
          decodeEvidence: strictEvidence(
            S.Struct({
              modelSearch: BatchSearch.pipe(
                S.fieldsAssign({ ...nightlyBounds, sequences: S.Literal(9), states: S.Literal(9) })
              )
            })
          )
        }
      },
      {
        title: "finds the shortest write after lock when the verdict guard is missing",
        decodeEvidence: strictEvidence(
          S.Struct({
            modelProof: S.Struct({
              ...proofEngine,
              model: S.Literal("BrokenBatch"),
              ...batchRules,
              proved: S.Literal(false)
            }),
            modelCounterexample: S.Tuple([
              S.Literal("RecordVerdict"),
              S.Literal("LockBatch"),
              S.Literal("RecordVerdict")
            ])
          })
        )
      },
      {
        title: "checks both rules with the native engine and exposes the missing guard",
        decodeEvidence: strictEvidence(
          S.Struct({ modelNative: S.Tuple([nativeBatch("Batch", "proved"), nativeBatch("BrokenBatch", "broken")]) })
        )
      }
    ]
  },
  {
    owner: "@beep/review-domain",
    file: reviewBatchFile,
    checks: [
      {
        title: lockReplayTitle,
        decodeEvidence: strictEvidence(S.Struct({ lockReplay: LockReplay }))
      },
      {
        title: "proves revision maxima and safe allocation with one prior counter",
        decodeEvidence: strictEvidence(
          S.Struct({
            modelProof: S.Struct({
              ...proofEngine,
              model: S.Literal("RevisionStep"),
              commands: S.Tuple([proofCommand("Observe", 4)]),
              invariants: S.Tuple([]),
              transitions: S.Tuple([
                S.Literal("KeepsMaximum"),
                S.Literal("AllocatesSuccessor"),
                S.Literal("AppendsSelectedItem")
              ])
            })
          })
        )
      },
      {
        title: "proves lock safety independently of the pure revision operations",
        decodeEvidence: strictEvidence(
          S.Struct({
            modelProof: S.Struct({
              ...proofEngine,
              model: S.Literal("ReviewBatch"),
              commands: S.Tuple([proofCommand("RecordVerdict", 7), proofCommand("LockBatch", 5)]),
              invariants: S.Tuple([S.Literal("LockRequiresJudgment")]),
              transitions: S.Tuple([S.Literal("NoWritesAfterLock")])
            })
          })
        )
      },
      {
        title: "reaches all outcomes except revision exhaustion from an empty sitting in three commands",
        decodeEvidence: strictEvidence(S.Struct({ modelSearch: ReviewBatchSearch })),
        nightly: {
          title: "checks locks and verdicts across five commands",
          decodeEvidence: strictEvidence(
            S.Struct({
              modelSearch: ReviewBatchSearch.pipe(
                S.fieldsAssign({
                  ...nightlyBounds,
                  sequences: S.Literal(8590),
                  states: S.Literal(7114)
                })
              )
            })
          )
        }
      }
    ]
  },
  {
    owner: "@beep/review-domain",
    file: "packages/review/domain/test/RevisionStep.search.test.ts",
    checks: [
      {
        title: "checks revision maxima and exhaustion across three observations",
        decodeEvidence: strictEvidence(S.Struct({ modelSearch: RevisionStepSearch })),
        nightly: {
          title: "checks revision maxima and exhaustion across four observations",
          decodeEvidence: strictEvidence(
            S.Struct({
              modelSearch: RevisionStepSearch.pipe(S.fieldsAssign({ depth: S.Literal(4), histories: S.Literal(4096) }))
            })
          )
        }
      }
    ]
  },
  {
    owner: "@beep/review-domain",
    file: "packages/review/domain/test/Question.search.test.ts",
    checks: [
      {
        title: "checks every choice at both timestamps in three-step histories, including ties and late arrivals",
        decodeEvidence: strictEvidence(S.Struct({ modelSearch: QuestionSearch })),
        nightly: {
          title: "checks every choice at both timestamps in four-step histories",
          decodeEvidence: strictEvidence(
            S.Struct({
              modelSearch: QuestionSearch.pipe(S.fieldsAssign({ depth: S.Literal(4), histories: S.Literal(368928) }))
            })
          )
        }
      },
      {
        title: "proves the revision bounds across all allowed option counts",
        decodeEvidence: strictEvidence(
          S.Struct({
            modelProof: S.Struct({
              ...proofEngine,
              model: S.Literal("Question"),
              commands: S.Tuple([proofCommand("AnswerQuestion", 94)]),
              invariants: S.Tuple([S.Literal("LatestWithinMaximum")]),
              transitions: S.Tuple([S.Literal("MaximumNeverDecreases")])
            })
          })
        )
      }
    ]
  }
]
const decodeForbiddenWrite = S.decodeUnknownEffect(
  S.Struct({
    lockReplay: ForbiddenWrite
  }),
  { onExcessProperty: "error" }
)
const isIsolatedFailure = S.is(
  S.Struct({
    numFailedTests: S.Literal(1),
    numFailedTestSuites: S.Literal(1),
    testResults: S.Tuple([
      S.Struct({
        assertionResults: S.Array(
          S.Union([
            S.Struct({ status: S.Literal("skipped") }),
            S.Struct({ title: S.Literal(lockReplayTitle), status: S.Literal("failed") })
          ])
        )
      })
    ])
  })
)
const failedCount = S.Int.check(S.isGreaterThan(0))
const decodeFailedRun = S.decodeUnknownEffect(
  S.fromJsonString(
    S.Struct({
      success: S.Literal(false),
      numFailedTests: failedCount,
      numFailedTestSuites: failedCount,
      testResults: S.Array(
        S.Struct({
          name: S.NonEmptyString,
          status: S.String,
          assertionResults: S.Array(S.Struct({ title: S.String, status: S.String, meta: S.optionalKey(S.Json) }))
        })
      )
    })
  )
)
const UnitResults = S.fromJsonString(
  S.Struct({
    success: S.tag(true),
    numFailedTests: S.tag(0),
    numFailedTestSuites: S.tag(0),
    testResults: S.Array(
      S.Struct({
        name: S.NonEmptyString,
        status: S.tag("passed"),
        assertionResults: S.optionalKey(
          S.Array(
            S.Struct({
              title: S.String,
              status: S.String,
              meta: S.optionalKey(ModelEvidence)
            })
          )
        )
      })
    )
  })
)
const decodeResults = S.decodeUnknownEffect(UnitResults)
const decodeRuntimeReceipt = S.decodeUnknownEffect(S.fromJsonString(CoverageRuntimeReceipt), {
  onExcessProperty: "error"
})
const decodeIdentity = S.decodeUnknownEffect(CoverageProducerIdentity)
const packageEquivalence = S.toEquivalence(CoverageProducerPackage)
const identityEquivalence = S.toEquivalence(CoverageProducerIdentity)
const sourceEquivalence = A.makeEquivalence(S.toEquivalence(CoverageSourceIdentity))
const unreportedEquivalence = S.toEquivalence(CoveragePackageArtifact.fields.unreportedSources)

const requireUnique = Effect.fn("CoverageArtifacts.requireUnique")(function* (
  values: ReadonlyArray<string>,
  label: string
) {
  if (A.length(values) !== A.length(A.dedupe(values))) {
    return yield* configurationError(`duplicate ${label}.`)
  }
})

const relativeFile = Effect.fn("CoverageArtifacts.relativeFile")(function* (root: string, file: string) {
  const path = yield* Path.Path
  const relative = path.relative(root, path.resolve(root, file))
  if (
    relative === "" ||
    path.isAbsolute(relative) ||
    A.some(Str.split(relative, "/"), (part) => part === ".." || part === ".") ||
    Str.includes("\\")(relative)
  ) {
    return yield* configurationError(`path leaves its selected root: ${file}.`)
  }
  return relative
})

const readText = Effect.fn("CoverageArtifacts.readText")(function* (root: string, file: string) {
  const path = yield* Path.Path
  const relative = yield* relativeFile(root, file)
  const read = yield* readContainedFileStringNoFollow(root, path.join(root, relative)).pipe(
    mapError(`cannot safely read ${relative}.`)
  )
  if (!read.exists || O.isNone(read.contents)) {
    return yield* configurationError(`missing required file ${relative}.`)
  }
  return read.contents.value
})

const digest = sha256Hex
const jsonDigest = (value: unknown) => encodeJson(value).pipe(Effect.flatMap(digest), mapError("cannot hash identity."))

const gitRef = Effect.fn("CoverageArtifacts.gitRef")(function* (repoRoot: string, ref: string) {
  const git = yield* Git
  return yield* git
    .revParse(repoRoot, ref, { peel: "commit" })
    .pipe(Effect.catch(() => configurationError(`cannot resolve ${ref}.`)))
})

/**
 * Bind a coverage scope to the actual checkout and trusted workflow attempt.
 *
 * **Example** (Build the identity effect)
 * ```ts
 * import { resolveCoverageProducerIdentity } from "@beep/repo-cli/test/Quality"
 * import * as Effect from "effect/Effect"
 * const identity = resolveCoverageProducerIdentity("/repo", { base: "origin/main", packageNames: [] })
 * console.log(Effect.isEffect(identity))
 * ```
 * @category constructors
 * @since 0.0.0
 */
export const resolveCoverageProducerIdentity = Effect.fn("CoverageArtifacts.resolveIdentity")(function* (
  repoRoot: string,
  options: { readonly base: string; readonly packageNames: ReadonlyArray<string> }
) {
  const executionSha = yield* gitRef(repoRoot, "HEAD")
  const baseSha = yield* gitRef(repoRoot, options.base)
  const runId = yield* configStringOption("BEEP_COVERAGE_RUN_ID").pipe(
    Effect.flatMap(O.match({ onSome: Effect.succeedSome, onNone: () => configStringOption("GITHUB_RUN_ID") }))
  )
  const attempt = yield* configStringOption("BEEP_COVERAGE_RUN_ATTEMPT").pipe(
    Effect.flatMap(O.match({ onSome: Effect.succeedSome, onNone: () => configStringOption("GITHUB_RUN_ATTEMPT") }))
  )
  if (O.isNone(runId) || O.isNone(attempt)) {
    return yield* configurationError("workflow run and attempt are required.")
  }
  const runAttempt = yield* S.decodeEffect(S.FiniteFromString)(attempt.value).pipe(
    mapError("invalid workflow attempt.")
  )
  const requestHeadSha = yield* configStringOption("BEEP_COVERAGE_REQUEST_HEAD_SHA")
  return yield* decodeIdentity({
    executionSha,
    baseSha,
    runId: runId.value,
    runAttempt,
    scopeDigest: yield* jsonDigest(sorted(options.packageNames)),
    ...O.getSomesStruct({ requestHeadSha })
  }).pipe(mapError("invalid execution identity."))
})

const discoverInvocationSources = Effect.fn("CoverageArtifacts.discoverInvocationSources")(function* (
  repoRoot: string,
  packageRoot: string,
  invocation: CoverageProducerPackage,
  zeroWitness = false
) {
  const helper = new URL("./CoverageConfig.runtime.ts", import.meta.url)
  const helperUrl = yield* encodeString(helper.href).pipe(mapError("cannot encode discovery helper URL."))
  const bootstrap = `import(${helperUrl}).then(m=>m.runCoverageConfigRuntimeDiscovery(process.argv))`
  const command = invocation.testCommand
  const canonical = A.isReadonlyArrayEmpty(command)
    ? ["vitest", "run"]
    : A.drop(command, command[1] === "--bun" ? 2 : 1)
  const result = yield* runCaptured({
    command: invocation.testRuntime,
    args: [
      ...(invocation.testRuntime === "node" ? ["--experimental-strip-types"] : []),
      "--input-type=module",
      "--eval",
      bootstrap,
      "--",
      ...canonical
    ],
    cwd: packageRoot,
    env: {
      ...coverageProducerEnvironment(),
      ...invocation.testEnvironment,
      BEEP_COVERAGE_EXPECTED_RUNTIME: invocation.testRuntime,
      BEEP_COVERAGE_EXPECTED_RUNTIME_VERSION: invocation.testRuntimeVersion,
      BEEP_COVERAGE_EXPECTED_PROVIDER: invocation.provider,
      BEEP_COVERAGE_V8_ZERO_WITNESS: zeroWitness === true ? "1" : undefined
    },
    extendEnv: true,
    source: "stdout"
  }).pipe(mapError("cannot discover canonical invocation sources."))
  if (result.exitCode !== 0 || result.truncated) {
    return yield* configurationError(`canonical invocation source discovery failed: ${result.output}.`)
  }
  const files = yield* decodeSourceFiles(result.output).pipe(mapError("invalid invocation source census."))
  const forEach1 = yield* Effect.forEach(files, (file) => relativeFile(repoRoot, file), { concurrency: 1 })
  return sorted(forEach1)
})

/**
 * Resolve the provider's complete configured source census without running tests.
 *
 * **Example** (Discover selected sources)
 * ```ts
 * import { discoverCoverageArtifactSources } from "@beep/repo-cli/test/Quality"
 * import * as Effect from "effect/Effect"
 * console.log(Effect.isEffect(discoverCoverageArtifactSources("/repo", "packages/example")))
 * ```
 * @category filesystem
 * @since 0.0.0
 */
export const discoverCoverageArtifactSources = Effect.fn("CoverageArtifacts.discoverSources")(function* (
  repoRoot: string,
  packagePath: string,
  invocation?: CoverageProducerPackage
) {
  const path = yield* Path.Path
  const relativeFile2 = yield* relativeFile(repoRoot, packagePath)
  const packageRoot = path.join(repoRoot, relativeFile2)
  if (invocation !== undefined) {
    return yield* discoverInvocationSources(repoRoot, packageRoot, invocation)
  }
  return yield* Effect.acquireUseRelease(
    Effect.tryPromise({
      try: () =>
        createVitest({
          root: packageRoot,
          watch: false,
          coverage: { enabled: true, provider: "istanbul", clean: false }
        }),
      catch: boundaryError("cannot resolve Vitest configuration.")
    }),
    Effect.fnUntraced(function* (context: Vitest) {
      const provider = new IstanbulCoverageProvider()
      yield* Effect.try({
        try: () => provider.initialize(context),
        catch: boundaryError("cannot initialize Istanbul discovery.")
      })
      const files = yield* Effect.tryPromise({
        try: () => provider.getUntestedFiles([]),
        catch: boundaryError("cannot discover configured coverage sources.")
      })
      const forEach3 = yield* Effect.forEach(files, (file) => relativeFile(repoRoot, file), { concurrency: 1 })
      return sorted(forEach3)
    }),
    (context) => Effect.promise(() => context.close())
  )
})

const hasNoCoverageUnits = (coverage: Pick<CoverageRawFile, "statementMap" | "fnMap" | "branchMap">) =>
  A.isReadonlyArrayEmpty(R.keys(coverage.statementMap)) &&
  A.isReadonlyArrayEmpty(R.keys(coverage.fnMap)) &&
  A.isReadonlyArrayEmpty(R.keys(coverage.branchMap))

const isEmptyUndecoratedClass = (node: Node) =>
  Node.isClassDeclaration(node) &&
  A.isReadonlyArrayEmpty(node.getMembers()) &&
  A.isReadonlyArrayEmpty(node.getDecorators())

const isDefaultCallExport = (node: Node) =>
  Node.isExportAssignment(node) && !node.isExportEquals() && Node.isCallExpression(node.getExpression())

const isDirectiveStatement = (node: Node) =>
  Node.isExpressionStatement(node) && Node.isStringLiteral(node.getExpression())

const structuralZero = Effect.fn("CoverageArtifacts.structuralZero")(function* (file: string, source: string) {
  return yield* Effect.try({
    try: () => {
      const project = new Project({ useInMemoryFileSystem: true })
      const parsed = project.createSourceFile(file, source)
      const statements = parsed.getStatements()
      const directives = A.takeWhile(statements, isDirectiveStatement)
      const admissible = A.every(
        statements,
        (statement) =>
          Node.isImportDeclaration(statement) ||
          Node.isExportDeclaration(statement) ||
          Node.isInterfaceDeclaration(statement) ||
          Node.isTypeAliasDeclaration(statement) ||
          isEmptyUndecoratedClass(statement) ||
          isDefaultCallExport(statement) ||
          A.contains(directives, statement)
      )
      if (!admissible) return undefined
      const instrumenter = createInstrumenter({
        produceSourceMap: true,
        autoWrap: false,
        esModules: true,
        coverageVariable: "__VITEST_COVERAGE__",
        coverageGlobalScope: "globalThis",
        coverageGlobalScopeFunc: false,
        ignoreClassMethods: [],
        ignoreLines: true
      })
      // hazard: lowering syntax or dropping value imports changes the coverage units being counted.
      const { outputText } = ts.transpileModule(source, {
        fileName: file,
        compilerOptions: {
          target: ts.ScriptTarget.ESNext,
          module: ts.ModuleKind.ESNext,
          jsx: ts.JsxEmit.Preserve,
          verbatimModuleSyntax: true
        }
      })
      instrumenter.instrumentSync(outputText, file)
      return O.fromNullishOr(instrumenter.lastFileCoverage()).pipe(O.filter(hasNoCoverageUnits), O.getOrUndefined)
    },
    catch: boundaryError(`cannot prove zero coverage units for ${file}.`)
  }).pipe(
    Effect.flatMap((coverage) =>
      O.match(O.fromUndefinedOr(coverage), {
        onNone: () => Effect.succeedNone,
        onSome: (value) =>
          S.decodeEffect(CoverageRawFile)(value).pipe(Effect.asSome, mapError("invalid zero-unit witness."))
      })
    )
  )
})

const rawBranch = CoverageRawFile.fields.branchMap.value
const rawBranchRange = rawBranch.fields.loc
const sameRawBranchRange = S.toEquivalence(rawBranchRange)
const V8ImplicitElseResidual = S.Struct({
  provider: S.tag("v8"),
  branch: S.Struct({
    type: S.tag("if"),
    loc: rawBranchRange,
    locations: S.Tuple([rawBranchRange, rawBranch.fields.locations.value.members[1]])
  }),
  hits: S.Tuple([S.Natural, S.Int.check(S.isLessThan(0))])
})
const isV8ImplicitElseResidual = S.is(V8ImplicitElseResidual)
const isNatural = S.is(S.Natural)
const validSignedBranch = (
  provider: CoverageProducerPackage["provider"],
  branch: CoverageRawFile["branchMap"][string],
  hits: ReadonlyArray<number>
) => {
  const candidate = { provider, branch, hits }
  return (
    isV8ImplicitElseResidual(candidate) &&
    isNatural(candidate.hits[0] + candidate.hits[1]) &&
    sameRawBranchRange(candidate.branch.loc, candidate.branch.locations[0])
  )
}

const validBranchHits = (
  provider: CoverageProducerPackage["provider"],
  branch: CoverageRawFile["branchMap"][string],
  hits: O.Option<ReadonlyArray<number>>
) =>
  O.isSome(hits) &&
  A.length(hits.value) === A.length(branch.locations) &&
  (A.every(hits.value, isNatural) || validSignedBranch(provider, branch, hits.value))

const validateCounters = Effect.fn("CoverageArtifacts.validateCounters")(function* (
  file: CoverageRawFile,
  provider: CoverageProducerPackage["provider"]
) {
  for (const [locations, counters] of [
    Tuple.make(R.keys(file.statementMap), R.keys(file.s)),
    Tuple.make(R.keys(file.fnMap), R.keys(file.f)),
    Tuple.make(R.keys(file.branchMap), R.keys(file.b))
  ]) {
    if (!sameStrings(sorted(locations), sorted(counters))) {
      return yield* configurationError(`counter/location mismatch for ${file.path}.`)
    }
  }
  for (const [key, branch] of R.toEntries(file.branchMap)) {
    const hits = R.get(file.b, key)
    if (!validBranchHits(provider, branch, hits)) {
      return yield* configurationError(`invalid branch counters (arity or signed residual) ${key} for ${file.path}.`)
    }
  }
})

const normalizedRaw = Effect.fn("CoverageArtifacts.normalizedRaw")(function* (
  repoRoot: string,
  selection: CoverageProducerPackage,
  text: string
) {
  const path = yield* Path.Path
  const decoded = yield* decodeRaw(text).pipe(mapError(`invalid raw coverage for ${selection.packageName}.`))
  const entries = yield* Effect.forEach(
    R.toEntries(decoded),
    Effect.fnUntraced(function* ([key, file]) {
      const normalized = yield* relativeFile(repoRoot, key)
      const normalizedValue = yield* relativeFile(repoRoot, file.path)
      yield* relativeFile(path.join(repoRoot, selection.packagePath), path.join(repoRoot, normalized))
      if (normalized !== normalizedValue) {
        return yield* configurationError(`raw map key/path disagree for ${key}.`)
      }
      yield* validateCounters(file, selection.provider)
      const located = file.path === normalized ? file : CoverageRawFile.make({ ...file, path: normalized })
      return [normalized, located] as const
    }),
    { concurrency: 1 }
  )
  yield* requireUnique(
    A.map(entries, ([file]) => file),
    "normalized report source"
  )
  return R.fromEntries(A.sortWith(entries, (entry) => entry[0], Order.String))
})

const isV8ImportBindingSource = (file: string, source: string) => {
  const project = new Project({ useInMemoryFileSystem: true })
  const parsed = project.createSourceFile(file, source)
  const imports = A.flatMap(parsed.getImportDeclarations(), (declaration) => [
    ...O.toArray(O.fromUndefinedOr(declaration.getDefaultImport()?.getText())),
    ...O.toArray(O.fromUndefinedOr(declaration.getNamespaceImport()?.getText())),
    ...A.map(declaration.getNamedImports(), (named) => named.getAliasNode()?.getText() ?? named.getName())
  ])
  return A.every(parsed.getStatements(), (statement) => {
    if (Node.isImportDeclaration(statement) || Node.isExportDeclaration(statement)) return true
    if (!Node.isVariableStatement(statement) || statement.getDeclarationKind() !== "const") return false
    return A.every(statement.getDeclarations(), (declaration) => {
      if (!Node.isIdentifier(declaration.getNameNode())) return false
      let value = declaration.getInitializer()
      if (value === undefined || !Node.isPropertyAccessExpression(value)) return false
      while (Node.isPropertyAccessExpression(value)) value = value.getExpression()
      return Node.isIdentifier(value) && A.contains(imports, value.getText())
    })
  })
}

const invocationSource = Effect.fnUntraced(function* (repoRoot: string, file: string) {
  const content = yield* Effect.cached(
    readText(repoRoot, file).pipe(
      Effect.flatMap((text) => digest(text).pipe(Effect.map((sha256) => ({ text, sha256 }))))
    )
  )
  const zero = yield* Effect.cached(content.pipe(Effect.flatMap(({ text }) => structuralZero(file, text))))
  const rereadZero = yield* Effect.cached(
    readText(repoRoot, file).pipe(Effect.flatMap((text) => structuralZero(file, text)))
  )
  return { file, content, zero, rereadZero }
})

const invocationSources = Effect.fn("CoverageArtifacts.invocationSources")(function* (
  repoRoot: string,
  selection: CoverageProducerPackage,
  census?: ReadonlyArray<string>
) {
  const path = yield* Path.Path
  const files =
    census === undefined
      ? yield* discoverCoverageArtifactSources(repoRoot, selection.packagePath, selection)
      : yield* Effect.forEach(census, (file) => relativeFile(repoRoot, file), { concurrency: 1 })
  const sources = yield* Effect.forEach(sorted(files), (file) => invocationSource(repoRoot, file), { concurrency: 1 })
  const v8ZeroFiles = yield* Effect.cached(
    discoverInvocationSources(repoRoot, path.join(repoRoot, selection.packagePath), selection, true)
  )
  return { sources, v8ZeroFiles }
})

const requireZeroSource = Effect.fn("CoverageArtifacts.requireZeroSource")(function* (
  source: Effect.Success<ReturnType<typeof invocationSource>>,
  selection: CoverageProducerPackage,
  v8ZeroFiles: ReturnType<typeof discoverInvocationSources>
) {
  const zero = yield* source.zero
  if (O.isSome(zero)) return
  const { text } = yield* source.content
  if (selection.provider !== "v8" || !isV8ImportBindingSource(source.file, text)) {
    return yield* configurationError(`missing executable source ${source.file}.`)
  }
  const witnessed = yield* v8ZeroFiles
  if (!A.contains(witnessed, source.file)) {
    return yield* configurationError(`missing executable source ${source.file}; V8 witness has coverage units.`)
  }
})

const sourceInventory = Effect.fn("CoverageArtifacts.sourceInventory")(function* (
  selection: CoverageProducerPackage,
  raw: Readonly<Record<string, CoverageRawFile>>,
  { sources, v8ZeroFiles }: Effect.Success<ReturnType<typeof invocationSources>>
) {
  const unexpected = A.difference(
    R.keys(raw),
    A.map(sources, (source) => source.file)
  )
  if (A.isReadonlyArrayNonEmpty(unexpected)) {
    return yield* configurationError(`unexpected coverage sources: ${A.join(unexpected, ", ")}.`)
  }
  const [accounted, absent] = A.partition(sources, (source) =>
    selection.provider !== "v8" || R.has(raw, source.file) ? Result.succeed(source) : Result.fail(source)
  )
  if (A.isReadonlyArrayNonEmpty(absent) && (selection.shard?.total ?? 1) === 1) {
    return yield* configurationError(`missing V8 source ${absent[0].file}; no provider-backed zero witness.`)
  }
  const unreported = yield* Effect.forEach(
    absent,
    (source) => source.content.pipe(Effect.map(({ sha256 }) => ({ path: source.file, sha256 }))),
    { concurrency: 1 }
  )
  const reported = yield* Effect.forEach(
    accounted,
    Effect.fnUntraced(function* (source) {
      const { sha256 } = yield* source.content
      const reported = R.get(raw, source.file)
      const structural = O.isNone(reported) || hasNoCoverageUnits(reported.value)
      if (structural) {
        yield* requireZeroSource(source, selection, v8ZeroFiles)
      }
      return {
        identity: CoverageSourceIdentity.make({ path: source.file, sha256, structuralZero: structural }),
        rereadZero: source.rereadZero
      }
    }),
    { concurrency: 1 }
  )
  return { reported, unreported }
})

const verifyModelResults = Effect.fn("CoverageArtifacts.verifyModelResults")(function* (
  selection: Pick<CoverageProducerPackage, "packageName" | "expectedTestFiles" | "shard">,
  files: ReadonlyArray<string>,
  assertionsFor: (
    file: string,
    index: number
  ) => NonNullable<(typeof UnitResults.Type)["testResults"][number]["assertionResults"]>,
  profile: "pr" | "nightly" = "pr"
) {
  const required = A.filter(modelObligations, ({ owner }) => owner === selection.packageName)
  const sharded = (selection.shard?.total ?? 1) > 1
  const results = yield* Effect.forEach(
    required,
    Effect.fnUntraced(function* ({ file, checks }) {
      if (!A.contains(selection.expectedTestFiles, file)) {
        return yield* configurationError(`Missing model test in unit plan: ${file}`)
      }
      const index = A.findFirstIndex(files, (name) => name === file)
      if (O.isNone(index)) {
        if (sharded) return []
        return yield* configurationError(`Missing model test result: ${file}`)
      }
      const obligations = profile === "nightly" ? A.map(checks, (check) => check.nightly ?? check) : checks
      return yield* verifyModelAssertions(file, obligations, assertionsFor(file, index.value))
    }),
    { concurrency: 1 }
  )
  return A.flatten(results)
})

const verifyModelAssertions = Effect.fn("CoverageArtifacts.verifyModelAssertions")(function* (
  file: string,
  checks: ReadonlyArray<{ readonly title: string; readonly decodeEvidence: (value: unknown) => O.Option<unknown> }>,
  assertions: NonNullable<(typeof UnitResults.Type)["testResults"][number]["assertionResults"]>
) {
  return yield* Effect.forEach(
    checks,
    Effect.fnUntraced(function* ({ title, decodeEvidence }) {
      const matches = A.filter(assertions, (assertion) => assertion.title === title)
      if (!P.isTupleOf(matches, 1) || matches[0].status !== "passed") {
        return yield* configurationError(`Expected one passing model check in ${file}: ${title}`)
      }
      const meta = matches[0].meta
      if (meta === undefined || O.isNone(decodeEvidence(meta))) {
        return yield* configurationError(`Missing or unexpected model evidence in ${file}: ${title}`)
      }
      return { file, title, status: "passed", meta } satisfies CoverageUnsealedRun["modelResults"][number]
    }),
    { concurrency: 1 }
  )
})

const failedLockReplay = Effect.fn("CoverageArtifacts.failedLockReplay")(function* (
  root: string,
  run: "review" | "replay"
) {
  const report = yield* readText(root, `.beep/model-nightly/${run}.json`).pipe(
    Effect.flatMap(decodeFailedRun),
    mapError(`expected a failed ${run} run.`)
  )
  const matches = yield* Effect.filter(
    report.testResults,
    (result) => relativeFile(root, result.name).pipe(Effect.map((file) => file === reviewBatchFile)),
    { concurrency: 1 }
  )
  if (matches.length !== 1 || matches[0]?.status !== "failed") {
    return yield* configurationError(`expected one failed ReviewBatch file in ${run}.`)
  }
  const assertions = A.filter(matches[0].assertionResults, (test) => test.title === lockReplayTitle)
  if (assertions.length !== 1 || assertions[0]?.status !== "failed") {
    return yield* configurationError(`expected one failed lock replay in ${run}.`)
  }
  if (run === "replay" && !isIsolatedFailure(report)) {
    return yield* configurationError("expected an isolated replay.")
  }
  const evidence = yield* decodeForbiddenWrite(assertions[0].meta).pipe(mapError(`no forbidden write in ${run}.`))
  return evidence.lockReplay
})

/**
 * Require the same forbidden write in the nightly suite and its isolated replay.
 *
 * **Example** (Verify both reports in a checkout)
 *
 * ```ts
 * import { verifyLockViolation } from "@beep/repo-cli/test/Quality"
 *
 * const evidence = verifyLockViolation(".")
 * ```
 *
 * @category validation
 */
export const verifyLockViolation = Effect.fn("CoverageArtifacts.verifyLockViolation")(function* (root: string) {
  const original = yield* failedLockReplay(root, "review")
  const replay = yield* failedLockReplay(root, "replay")
  return { model: "ReviewBatch", rule: "ReviewBatch.NoWritesAfterLock", original, replay }
})

/**
 * Require an isolated forbidden write and the exact same command sequence refused on the candidate.
 *
 * **Details**
 *
 * The caller binds the two reports to Git revisions. Both traces must match the fixed regression
 * schedule, including the timestamps and the verdict after the lock.
 *
 * **Example** (Prepare the paired report check)
 *
 * ```ts
 * import { verifyLockRepair } from "@beep/repo-cli/test/Quality"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(verifyLockRepair("."))) // true
 * ```
 *
 * @category validation
 */
export const verifyLockRepair = Effect.fn("CoverageArtifacts.verifyLockRepair")(function* (root: string) {
  const replay = yield* failedLockReplay(root, "replay")
  const report = yield* readText(root, ".beep/model-nightly/candidate.json").pipe(
    Effect.flatMap(decodeResults),
    mapError("expected a successful candidate replay.")
  )
  if (!P.isTupleOf(report.testResults, 1)) {
    return yield* configurationError("expected one candidate replay file.")
  }
  const [file] = report.testResults
  const path = yield* relativeFile(root, file.name)
  const tests = file.assertionResults ?? []
  const active = A.filter(tests, (test) => test.status !== "skipped")
  const named = A.filter(tests, (test) => test.title === lockReplayTitle)
  if (path !== reviewBatchFile || active.length !== 1 || named.length !== 1 || named[0]?.status !== "passed") {
    return yield* configurationError("expected one isolated passing ReviewBatch lock replay.")
  }
  const candidate = yield* S.decodeUnknownEffect(LockReplay, { onExcessProperty: "error" })(
    named[0].meta?.lockReplay
  ).pipe(mapError("expected the candidate to reject the recorded verdict after lock."))
  return { replay, candidate }
})

/**
 * Read the complete nightly model reports and return only validated assertion evidence.
 *
 * **Example** (Check the nightly report reader)
 *
 * ```ts
 * import { verifyNightlyModelResults } from "@beep/repo-cli/test/Quality"
 *
 * console.log(typeof verifyNightlyModelResults) // "function"
 * ```
 *
 * @category validation
 */
export const verifyNightlyModelResults = Effect.fn("CoverageArtifacts.verifyNightlyModelResults")(function* (
  repoRoot: string
) {
  const results = yield* Effect.forEach(
    ["intake", "matters", "review"],
    Effect.fnUntraced(function* (slice) {
      const report = yield* readText(repoRoot, `.beep/model-nightly/${slice}.json`).pipe(
        Effect.flatMap(decodeResults),
        mapError(`unsuccessful nightly report for ${slice}.`)
      )
      const files = yield* Effect.forEach(report.testResults, (result) => relativeFile(repoRoot, result.name), {
        concurrency: 1
      })
      yield* requireUnique(files, "nightly test file")
      return yield* verifyModelResults(
        { packageName: `@beep/${slice}-domain`, expectedTestFiles: files },
        files,
        (_, index) => report.testResults[index]?.assertionResults ?? [],
        "nightly"
      )
    }),
    { concurrency: 1 }
  )
  return A.flatten(results)
})

const verifyRecordedResults = Effect.fn("CoverageArtifacts.verifyRecordedResults")(function* (
  run: CoveragePackageArtifact | CoverageUnsealedRun
) {
  const verified = yield* verifyModelResults(run.selection, run.actualTestFiles, (file) =>
    A.filter(run.modelResults, (record) => record.file === file)
  )
  if (!S.toEquivalence(CoverageUnsealedRun.fields.modelResults)(verified, run.modelResults)) {
    return yield* configurationError(`Unexpected model evidence for ${run.selection.packageName}.`)
  }
})

const actualTests = Effect.fn("CoverageArtifacts.actualTests")(function* (
  repoRoot: string,
  selection: CoverageProducerPackage
) {
  const path = yield* Path.Path
  const report = yield* readText(repoRoot, path.join(selection.packagePath, selection.testReportPath)).pipe(
    Effect.flatMap(decodeResults),
    mapError(`unsuccessful/missing test results for ${selection.packageName}.`)
  )
  const files = yield* Effect.forEach(report.testResults, (result) => relativeFile(repoRoot, result.name), {
    concurrency: 1
  })
  yield* requireUnique(files, "executed test file")
  if (A.isReadonlyArrayNonEmpty(A.difference(files, selection.expectedTestFiles))) {
    return yield* configurationError(`unexpected executed tests for ${selection.packageName}.`)
  }
  const modelResults = yield* verifyModelResults(
    selection,
    files,
    (_, index) => report.testResults[index]?.assertionResults ?? []
  )
  const listed = A.length(selection.expectedTestFiles)
  if (selection.shard !== undefined && selection.shard.total > 1 && listed > 1 && A.length(files) === listed) {
    return yield* configurationError(
      `${selection.packageName} segment ${selection.invocationId}, shard ${selection.shard.index}/${selection.shard.total}: ran all ${listed} listed test files, so its --shard argument never reached this segment.`
    )
  }
  return { actualTestFiles: sorted(files), modelResults }
})

/**
 * Checks an invocation that ran but is not sealed into this partition's
 * artifact: its results passed, it ran only listed files, a sharded segment
 * did not run all of them (its `--shard` argument reached it), and it left
 * coverage data whenever it ran any. A shard's file count follows the
 * package's sequencer (saved timings or Vitest's hash split), so an empty
 * slice passes with no files and no coverage data. The returned run goes into
 * the producer manifest, where the collector checks that the package's shards
 * together ran every listed file exactly once.
 *
 * **Example** (Check one run)
 *
 * ```ts
 * import { verifyCoverageInvocationRun } from "@beep/repo-cli/test/Quality"
 *
 * console.log(typeof verifyCoverageInvocationRun) // "function"
 * ```
 *
 * @category validation
 * @since 0.0.0
 */
export const verifyCoverageInvocationRun = Effect.fn("CoverageArtifacts.verifyInvocationRun")(function* (
  repoRoot: string,
  selection: CoverageProducerPackage
) {
  const path = yield* Path.Path
  const { actualTestFiles: files, modelResults } = yield* actualTests(repoRoot, selection)
  if (A.isReadonlyArrayNonEmpty(files)) {
    yield* readText(
      repoRoot,
      path.join(selection.packagePath, path.dirname(selection.testReportPath), "coverage-final.json")
    )
  }
  return CoverageUnsealedRun.make({ selection, actualTestFiles: files, modelResults })
})

const validateRuntimeReceipt = Effect.fn("CoverageArtifacts.validateRuntimeReceipt")(function* (
  selection: CoverageProducerPackage,
  receipt: CoverageRuntimeReceipt
) {
  if (
    !receipt.success ||
    receipt.invocationId !== selection.invocationId ||
    receipt.testRuntime !== selection.testRuntime ||
    receipt.runtimeVersion !== selection.testRuntimeVersion ||
    receipt.provider !== selection.provider
  ) {
    return yield* configurationError(
      `test runtime receipt differs from invocation ${selection.packageName}/${selection.invocationId}.`
    )
  }
})

/**
 * Name one canonical invocation of a package, whichever shard or partition ran it.
 *
 * **Example** (Key a package's first invocation)
 *
 * ```ts import.meta.vitest name="Key a package's first invocation"
 * import { packageInvocationKey } from "@beep/repo-cli/test/Quality"
 *
 * packageInvocationKey({ packageName: "@beep/example", invocationId: "0" }) // => "@beep/example:0"
 * ```
 *
 * @param selection - The package and the id of its invocation.
 * @returns The package name and invocation id, joined by a colon.
 * @internal
 * @category utilities
 * @since 0.0.0
 */
export const packageInvocationKey = (
  selection: Pick<CoverageProducerPackage, "invocationId" | "packageName">
): string => `${selection.packageName}:${selection.invocationId}`

const sealPackage = Effect.fn("CoverageArtifacts.sealPackage")(function* (
  repoRoot: string,
  artifactRoot: string,
  selection: CoverageProducerPackage
) {
  const path = yield* Path.Path
  yield* requireUnique(selection.expectedTestFiles, "expected test file")
  const original = yield* readText(
    repoRoot,
    path.join(selection.packagePath, path.dirname(selection.testReportPath), "coverage-final.json")
  )
  const raw = yield* normalizedRaw(repoRoot, selection, original)
  const text = yield* encodeJson(raw).pipe(mapError("cannot encode normalized raw coverage."))
  const receiptText = yield* readText(repoRoot, path.join(selection.packagePath, selection.runtimeReportPath))
  const receipt = yield* decodeRuntimeReceipt(receiptText).pipe(mapError("invalid test runtime receipt."))
  yield* validateRuntimeReceipt(selection, receipt)
  const reportDirectory = `reports/${yield* digest(packageInvocationKey(selection))}`
  const reportPath = `${reportDirectory}/coverage-final.json`
  const runtimeReceiptPath = `${reportDirectory}/runtime.json`
  yield* writeContainedFileString(repoRoot, path.join(artifactRoot, runtimeReceiptPath), receiptText).pipe(
    mapError("cannot seal runtime receipt.")
  )
  const target = path.join(artifactRoot, reportPath)
  yield* writeContainedFileString(repoRoot, target, text).pipe(mapError("cannot seal raw report."))
  const { actualTestFiles, modelResults } = yield* actualTests(repoRoot, selection)
  const configured = yield* invocationSources(repoRoot, selection)
  const inventory = yield* sourceInventory(selection, raw, configured)
  return CoveragePackageArtifact.make({
    selection,
    reportPath,
    reportSha256: yield* digest(text),
    runtimeReceiptPath,
    runtimeReceiptSha256: yield* digest(receiptText),
    actualTestFiles,
    modelResults,
    sources: A.map(inventory.reported, (source) => source.identity),
    unreportedSources: inventory.unreported
  })
})

// decision: coverage-packages-sealed-four-wide
const COVERAGE_SEAL_WIDTH = 4

const modelInputs = Effect.fn("CoverageArtifacts.modelInputs")(function* (
  repoRoot: string,
  identity: CoverageProducerIdentity,
  runs: ReadonlyArray<CoveragePackageArtifact | CoverageUnsealedRun>
) {
  if (!A.some(runs, (run) => A.isReadonlyArrayNonEmpty(run.modelResults))) return []
  const git = yield* Git
  return yield* Effect.forEach(
    ["packages", "bun.lock", "vendor/alchemy", "package.json", "patches", "vitest.solver.setup.ts"],
    Effect.fnUntraced(function* (path) {
      const objectId = yield* git
        .revParse(repoRoot, `${identity.executionSha}:${path}`, { quiet: true })
        .pipe(Effect.catch(() => configurationError(`cannot resolve model input ${path}.`)))
      return { path, objectId }
    }),
    { concurrency: 1 }
  )
})

const checkCheckout = Effect.fn("CoverageArtifacts.checkCheckout")(function* (
  repoRoot: string,
  identity: CoverageProducerIdentity
) {
  if ((yield* gitRef(repoRoot, "HEAD")) !== identity.executionSha) {
    return yield* configurationError("tested execution SHA differs from the checkout.")
  }
})

/**
 * Seal normalized raw reports only after the selected tests passed.
 *
 * **Example** (Inspect the producer effect)
 * ```ts
 * import { writeCoverageProducerArtifact } from "@beep/repo-cli/test/Quality"
 * console.log(typeof writeCoverageProducerArtifact) // function
 * ```
 * @category filesystem
 * @since 0.0.0
 */
export const writeCoverageProducerArtifact = Effect.fn("CoverageArtifacts.writeProducer")(function* (
  repoRoot: string,
  options: CoverageProducerWriteOptions
) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  yield* checkCheckout(repoRoot, options.identity)
  yield* requireUnique(
    A.map([...options.packages, ...A.map(options.unsealedRuns, (run) => run.selection)], packageInvocationKey),
    "producer package invocation"
  )
  const runtimeVersion = O.fromUndefinedOr(process.versions.bun)
  if (O.isNone(runtimeVersion)) {
    return yield* configurationError("coverage producer must run under Bun.")
  }
  const artifactRoot = path.resolve(repoRoot, options.artifactRoot)
  yield* relativeFile(repoRoot, artifactRoot)
  if (yield* fs.exists(path.join(artifactRoot, "manifest.json"))) {
    return yield* configurationError("producer manifest already exists; refusing stale output.")
  }
  const packages = yield* Effect.forEach(options.packages, (entry) => sealPackage(repoRoot, artifactRoot, entry), {
    concurrency: COVERAGE_SEAL_WIDTH
  })
  const manifest = CoverageProducerManifest.make({
    modelInputs: yield* modelInputs(repoRoot, options.identity, [...packages, ...options.unsealedRuns]),
    identity: options.identity,
    partitionId: options.partitionId,
    producerRuntimeVersion: runtimeVersion.value,
    packages,
    unsealedRuns: options.unsealedRuns
  })
  const argument = path.join(artifactRoot, "manifest.json")
  const pipe1 = yield* encodeManifest(manifest).pipe(mapError("cannot encode manifest."))
  yield* createContainedFileString(repoRoot, argument, pipe1).pipe(mapError("cannot write manifest."))
})

const instrumentationIdentity = (file: CoverageRawFile) => ({
  statementMap: file.statementMap,
  fnMap: file.fnMap,
  branchMap: file.branchMap
})

const PackageCensus = S.Struct({
  packagePath: S.String,
  testRuntime: S.String,
  testRuntimeVersion: S.String,
  provider: S.String,
  testOnly: S.Boolean,
  testCommand: S.Array(S.String),
  preparationCommands: CoverageProducerPackage.fields.preparationCommands,
  continuationScripts: CoverageProducerPackage.fields.continuationScripts,
  testEnvironment: S.Record(S.String, S.String),
  shardTotal: S.Finite,
  expectedTestFiles: S.Array(S.String),
  sources: CoveragePackageArtifact.fields.unreportedSources
})
const censusEquivalence = S.toEquivalence(PackageCensus)
const packageCensus = (entry: CoveragePackageArtifact) => ({
  packagePath: entry.selection.packagePath,
  testRuntime: entry.selection.testRuntime,
  testRuntimeVersion: entry.selection.testRuntimeVersion,
  provider: entry.selection.provider,
  testOnly: entry.selection.testOnly,
  testCommand: entry.selection.testCommand,
  preparationCommands: entry.selection.preparationCommands,
  continuationScripts: entry.selection.continuationScripts,
  testEnvironment: entry.selection.testEnvironment,
  shardTotal: entry.selection.shard?.total ?? 1,
  expectedTestFiles: sorted(entry.selection.expectedTestFiles),
  sources: A.sortWith(
    A.map([...entry.sources, ...entry.unreportedSources], ({ path, sha256 }) => ({ path, sha256 })),
    ({ path }: { readonly path: string }) => path,
    Order.String
  )
})
const samePackageCensus = (a: CoveragePackageArtifact, b: CoveragePackageArtifact) =>
  censusEquivalence(packageCensus(a), packageCensus(b))

const requireEverySourceReported = Effect.fnUntraced(function* (
  slices: A.NonEmptyReadonlyArray<CoveragePackageArtifact>
) {
  const reported = A.groupBy(
    A.flatMap(slices, (slice) => slice.sources),
    (source) => source.path
  )
  const missing = A.findFirst(slices[0].unreportedSources, (source) => !R.has(reported, source.path))
  if (O.isSome(missing)) {
    return yield* configurationError(`missing V8 source ${missing.value.path}; no shard reported it.`)
  }
  const disputed = A.findFirst(R.values(reported), ([first, ...others]) =>
    A.some(others, (source) => source.structuralZero !== first.structuralZero)
  )
  if (O.isSome(disputed)) {
    return yield* configurationError(
      `inconsistent package shard census for ${slices[0].selection.packageName}: ${disputed.value[0].path}.`
    )
  }
})

const validatePackageSlices = Effect.fn("CoverageArtifacts.validatePackageSlices")(function* (
  slices: A.NonEmptyReadonlyArray<CoveragePackageArtifact>
) {
  const first = slices[0]
  const expected = first.selection
  const shardCount = O.fromUndefinedOr(expected.shard).pipe(
    O.map((shard) => shard.total),
    O.getOrElse(() => 1)
  )
  if (A.length(slices) !== shardCount) {
    return yield* configurationError(`incomplete shard set for ${expected.packageName}.`)
  }
  const indexes = A.map(slices, (slice) => slice.selection.shard?.index ?? 1)
  if (!sameStrings(sorted(A.map(indexes, String)), sorted(A.map(A.range(1, shardCount), String)))) {
    return yield* configurationError(`duplicate/incomplete shard indexes for ${expected.packageName}.`)
  }
  for (const slice of slices) {
    if (!samePackageCensus(slice, first)) {
      return yield* configurationError(`inconsistent package shard census for ${expected.packageName}.`)
    }
  }
  yield* requireEverySourceReported(slices)
  const tests = A.flatMap(slices, (slice) => slice.actualTestFiles)
  yield* requireUnique(tests, "test file across shards")
  if (!sameStrings(sorted(tests), sorted(expected.expectedTestFiles))) {
    return yield* configurationError(`incomplete executed test census for ${expected.packageName}.`)
  }
  return expected
})

const UNSEALED_PATHS_SHOWN = 10
const firstPaths = (files: ReadonlyArray<string>) =>
  A.length(files) > UNSEALED_PATHS_SHOWN
    ? `${A.join(A.take(files, UNSEALED_PATHS_SHOWN), ", ")} and ${A.length(files) - UNSEALED_PATHS_SHOWN} more`
    : A.join(files, ", ")

const validateUnsealedShards = Effect.fn("CoverageArtifacts.validateUnsealedShards")(function* (
  runs: A.NonEmptyReadonlyArray<CoverageUnsealedRun>
) {
  const expected = runs[0].selection
  const shardCount = expected.shard?.total ?? 1
  const indexes = A.sort(
    A.map(runs, (run) => run.selection.shard?.index ?? 1),
    Order.Number
  )
  const label = `${expected.packageName} segment ${expected.invocationId}, shards ${A.join(A.map(indexes, String), ",")} of ${shardCount}`
  if (!sameStrings(A.map(indexes, String), A.map(A.range(1, shardCount), String))) {
    return yield* configurationError(`${label}: incomplete or duplicate shard set.`)
  }
  const listed = sorted(expected.expectedTestFiles)
  if (!A.every(runs, (run) => sameStrings(sorted(run.selection.expectedTestFiles), listed))) {
    return yield* configurationError(`${label}: the shards listed different test files.`)
  }
  const ran = A.flatMap(runs, (run) => run.actualTestFiles)
  const missing = A.difference(listed, ran)
  const extra = sorted(A.difference(ran, listed))
  const duplicate = A.filter(sorted(ran), (file) => A.length(A.filter(ran, (other) => other === file)) > 1)
  if (A.isReadonlyArrayEmpty(missing) && A.isReadonlyArrayEmpty(extra) && A.isReadonlyArrayEmpty(duplicate)) return
  return yield* configurationError(
    `${label}: ran ${A.length(sorted(ran))} distinct of ${A.length(listed)} listed test files; missing [${firstPaths(missing)}]; extra [${firstPaths(extra)}]; duplicate [${firstPaths(duplicate)}].`
  )
})

const validatePackageInvocations = Effect.fn("CoverageArtifacts.validatePackageInvocations")(function* (
  slices: A.NonEmptyReadonlyArray<CoveragePackageArtifact>
) {
  const canonical = A.filter(slices, (slice) => !slice.selection.testOnly)
  const selection = yield* O.match(A.head(canonical), {
    onNone: () => configurationError("missing canonical coverage invocation."),
    onSome: (entry) => Effect.succeed(entry.selection)
  })
  if (A.length(A.dedupe(A.map(canonical, (slice) => slice.selection.provider))) !== 1) {
    return yield* configurationError("mixed coverage providers within one package.")
  }
  const groups = A.groupBy(slices, (slice) => slice.selection.invocationId)
  yield* Effect.forEach(R.values(groups), validatePackageSlices, { concurrency: 1 })
  const invocations = A.map(R.values(groups), (group) => group[0])
  for (const [index, invocation] of A.map(invocations, (invocation, index) => Tuple.make(index, invocation))) {
    for (const previous of A.take(invocations, index)) {
      const overlaps = A.intersection(invocation.selection.expectedTestFiles, previous.selection.expectedTestFiles)
      if (invocation.selection.testRuntime === previous.selection.testRuntime && A.isReadonlyArrayNonEmpty(overlaps)) {
        return yield* configurationError(
          `overlapping same-runtime invocations for ${invocation.selection.packageName}.`
        )
      }
    }
  }
  return selection
})

const loadManifest = Effect.fn("CoverageArtifacts.loadManifest")(function* (
  repoRoot: string,
  file: string,
  options: CoverageProducerCompareOptions
) {
  const manifest = yield* readText(repoRoot, file).pipe(
    Effect.flatMap(decodeManifest),
    mapError("invalid producer manifest.")
  )
  if (
    manifest.identity.runAttempt > options.identity.runAttempt ||
    !identityEquivalence(
      CoverageProducerIdentity.make({ ...manifest.identity, runAttempt: options.identity.runAttempt }),
      options.identity
    )
  ) {
    return yield* configurationError("stale execution, base, scope, or workflow attempt.")
  }
  const expected = A.findFirst(
    options.expectedPartitions,
    (partition) => partition.partitionId === manifest.partitionId
  )
  if (O.isNone(expected)) {
    return yield* configurationError(`unexpected partition ${manifest.partitionId}.`)
  }
  const actual = A.sort(
    manifest.packages,
    Order.mapInput(Order.String, (entry: CoveragePackageArtifact) => packageInvocationKey(entry.selection))
  )
  const selections = A.sort(expected.value.packages, Order.mapInput(Order.String, packageInvocationKey))
  const claimed = A.map(actual, (entry) => entry.selection)
  if (!A.makeEquivalence(packageEquivalence)(claimed, selections)) {
    const disagreeing = A.appendAll(
      A.differenceWith(packageEquivalence)(claimed, selections),
      A.differenceWith(packageEquivalence)(selections, claimed)
    )
    const names = A.isReadonlyArrayEmpty(disagreeing)
      ? "a repeated package"
      : A.join(sorted(A.map(disagreeing, packageInvocationKey)), ", ")
    return yield* configurationError(`package assignment differs for ${manifest.partitionId}: ${names}.`)
  }
  const runs = [...manifest.packages, ...manifest.unsealedRuns]
  yield* Effect.forEach(runs, verifyRecordedResults, {
    concurrency: 1,
    discard: true
  })
  const expectedInputs = yield* modelInputs(repoRoot, options.identity, runs)
  if (!S.toEquivalence(CoverageProducerManifest.fields.modelInputs)(expectedInputs, manifest.modelInputs)) {
    return yield* configurationError("model inputs differ from the tested checkout.")
  }
  return manifest
})

const newestProducerPartitions = Effect.fn("CoverageArtifacts.newestProducerPartitions")(function* (
  located: ReadonlyArray<[CoverageProducerManifest, string]>
) {
  return yield* Effect.forEach(
    R.values(A.groupBy(located, ([manifest]) => manifest.partitionId)),
    Effect.fnUntraced(function* (candidates) {
      const attempts = A.map(candidates, ([manifest]) => manifest.identity.runAttempt)
      if (A.length(attempts) !== A.length(A.dedupe(attempts))) {
        return yield* configurationError("duplicate producer partition attempt.")
      }
      return A.sortWith(candidates, ([manifest]) => manifest.identity.runAttempt, Order.flip(Order.Number))[0]
    }),
    { concurrency: 1 }
  )
})

const libraryRange = (range: CoverageRawFile["statementMap"][string]) => ({
  ...range,
  end: { ...range.end, column: range.end.column ?? Number.POSITIVE_INFINITY }
})
const libraryCoverage = (file: CoverageRawFile) =>
  createFileCoverage({
    ...file,
    statementMap: R.map(file.statementMap, libraryRange),
    fnMap: R.map(file.fnMap, (fn) => ({
      ...fn,
      line: fn.line ?? fn.loc.start.line,
      decl: libraryRange(fn.decl),
      loc: libraryRange(fn.loc)
    })),
    branchMap: R.map(file.branchMap, (branch) => ({
      ...branch,
      line: branch.line ?? branch.loc.start.line,
      loc: libraryRange(branch.loc),
      locations: A.map(branch.locations, (range) => ({
        start: { line: range.start.line ?? branch.loc.end.line, column: range.start.column ?? 0 },
        end: {
          line: range.end.line ?? branch.loc.end.line,
          column: range.end.column ?? Number.POSITIVE_INFINITY
        }
      }))
    })),
    b: R.map(file.b, A.fromIterable)
  })

const uncoveredUnits = <Unit>(
  hits: Readonly<Record<string, number>>,
  units: Readonly<Record<string, Unit>>
): ReadonlyArray<Unit> => A.getSomes(A.map(R.keys(R.filter(hits, (count) => count <= 0)), (id) => R.get(units, id)))

const distinctLines = (lines: ReadonlyArray<number>): ReadonlyArray<number> => A.sort(A.dedupe(lines), Order.Number)

const uncoveredLinesOf = (file: FileCoverage): CoverageUncoveredLines =>
  CoverageUncoveredLines.make({
    lines: distinctLines(A.map(file.getUncoveredLines(), Number)),
    statements: distinctLines(A.map(uncoveredUnits(file.s, file.statementMap), (range) => range.start.line)),
    functions: distinctLines(A.map(uncoveredUnits(file.f, file.fnMap), (fn) => fn.decl.start.line)),
    branches: distinctLines(
      A.flatMap(R.values(R.intersection(file.b, file.branchMap, Tuple.make)), ([hits, branch]) =>
        A.getSomes(
          A.map(
            A.filter(A.zip(hits, branch.locations), ([count]) => count <= 0),
            ([, location]) => O.fromUndefinedOr(location.start.line)
          )
        )
      )
    )
  })

const loadSliceCoverage = Effect.fn("CoverageArtifacts.loadSlice")(function* (
  repoRoot: string,
  directory: string,
  entry: CoveragePackageArtifact,
  configuredOnce: ReturnType<typeof invocationSources>
) {
  const receiptText = yield* readText(directory, entry.runtimeReceiptPath)
  if ((yield* digest(receiptText)) !== entry.runtimeReceiptSha256) {
    return yield* configurationError("runtime receipt digest mismatch.")
  }
  const receipt = yield* decodeRuntimeReceipt(receiptText).pipe(mapError("invalid sealed runtime receipt."))
  yield* validateRuntimeReceipt(entry.selection, receipt)
  const report = yield* readText(directory, entry.reportPath)
  if ((yield* digest(report)) !== entry.reportSha256) {
    return yield* configurationError(`report digest mismatch for ${entry.selection.packageName}.`)
  }
  const raw = yield* normalizedRaw(repoRoot, entry.selection, report)
  const configured = yield* configuredOnce
  const inventory = yield* sourceInventory(entry.selection, raw, configured)
  const recounted = A.map(inventory.reported, (source) => source.identity)
  if (
    !sourceEquivalence(recounted, entry.sources) ||
    !unreportedEquivalence(inventory.unreported, entry.unreportedSources)
  ) {
    return yield* configurationError(`stale source census for ${entry.selection.packageName}.`)
  }
  return yield* Effect.forEach(
    inventory.reported,
    Effect.fnUntraced(function* ({ identity, rereadZero }) {
      const coverage = R.get(raw, identity.path)
      if (O.isSome(coverage)) return coverage.value
      const empty = yield* rereadZero
      return yield* O.match(empty, {
        onSome: Effect.succeed,
        onNone: () => configurationError(`missing source ${identity.path}.`)
      })
    }),
    { concurrency: 1 }
  )
})

const COVERAGE_VALIDATION_WIDTH = 4

/**
 * Validate complete partition artifacts and merge counters without running tests.
 *
 * **Details**
 *
 * A planned matrix never allocates the shard job of a partition that expects
 * no package, so only partitions with expected packages must have uploaded.
 * An unexpected partition is rejected, and any manifest present is validated,
 * an empty partition's included.
 *
 * **Example** (Inspect the collector effect)
 * ```ts
 * import { collectCoverageProducerArtifacts } from "@beep/repo-cli/test/Quality"
 * console.log(typeof collectCoverageProducerArtifacts) // function
 * ```
 * @category filesystem
 * @since 0.0.0
 */
// decision: coverage-producer-validation-width-four
export const collectCoverageProducerArtifacts = Effect.fn("CoverageArtifacts.collect")(function* (
  repoRoot: string,
  options: CoverageProducerCompareOptions
) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  yield* checkCheckout(repoRoot, options.identity)
  yield* requireUnique(
    A.map(options.expectedPartitions, (partition) => partition.partitionId),
    "expected partition"
  )
  const expectedNames = sorted(
    A.flatMap(options.expectedPartitions, (partition) => A.map(partition.packages, (entry) => entry.packageName))
  )
  if ((yield* jsonDigest(expectedNames)) !== options.identity.scopeDigest) {
    return yield* configurationError("selected package scope differs from the execution identity.")
  }
  const root = path.resolve(repoRoot, options.artifactRoot)
  yield* relativeFile(repoRoot, root)
  const files = yield* fs.glob("**/manifest.json", { root }).pipe(mapError("cannot enumerate producer manifests."))
  const manifests = yield* Effect.forEach(files, (file) => loadManifest(repoRoot, path.resolve(root, file), options), {
    concurrency: 1
  })
  const selected = yield* newestProducerPartitions(A.zip(manifests, files))
  const uploaded = A.map(selected, ([manifest]) => manifest.partitionId)
  const missing = sorted(
    A.map(
      A.filter(
        options.expectedPartitions,
        (partition) => A.isReadonlyArrayNonEmpty(partition.packages) && !A.contains(uploaded, partition.partitionId)
      ),
      (partition) => partition.partitionId
    )
  )
  if (A.isReadonlyArrayNonEmpty(missing)) {
    yield* reportCoverageDiagnostics(() =>
      A.map(missing, (partitionId) => CoverageDiagnostic.cases["missing-producer-artifact"].make({ partitionId }))
    )

    return yield* configurationError(`missing producer partitions: ${A.join(missing, ", ")}.`)
  }
  const unsealedRuns = A.flatMap(selected, ([manifest]) => manifest.unsealedRuns)
  const plannedUnsealed = A.filter(unsealedRuns, (run) => A.contains(expectedNames, run.selection.packageName))
  if (A.isReadonlyArrayNonEmpty(plannedUnsealed)) {
    yield* reportCoverageDiagnostics(() =>
      A.map(plannedUnsealed, ({ selection: { packageName, packagePath } }) =>
        CoverageDiagnostic.cases["failed-producer-artifact"].make({ packageName, packagePath })
      )
    )
    return yield* configurationError(
      `unsealed run of planned package ${plannedUnsealed[0].selection.packageName}; planned packages must be sealed.`
    )
  }
  yield* Effect.forEach(
    R.values(A.groupBy(unsealedRuns, (run) => packageInvocationKey(run.selection))),
    validateUnsealedShards,
    { concurrency: 1, discard: true }
  )
  const locatedPackages = A.flatMap(selected, ([manifest, file]: [CoverageProducerManifest, string]) =>
    A.map(manifest.packages, (entry) => ({ entry, directory: path.dirname(path.resolve(root, file)) }))
  )
  const packages = A.groupBy(locatedPackages, (slice) => slice.entry.selection.packageName)
  const validation = yield* Semaphore.make(COVERAGE_VALIDATION_WIDTH)
  return yield* Effect.forEach(
    A.sortWith(R.toEntries(packages), (entry) => entry[0], Order.String),
    Effect.fnUntraced(function* ([packageName, located]) {
      const slices = A.map(located, (slice) => slice.entry)
      const selection = yield* validatePackageInvocations(slices)
      const merged = createCoverageMap({})
      const seen = R.empty<string, string>()
      const invocations = yield* Effect.forEach(
        R.toEntries(A.groupBy(located, (slice) => packageInvocationKey(slice.entry.selection))),
        Effect.fnUntraced(function* ([key, shards]) {
          const configuredOnce = yield* Effect.cached(
            invocationSources(repoRoot, shards[0].entry.selection, options.sourceCensus?.[key])
          )
          return A.map(shards, (shard) => ({ ...shard, configuredOnce }))
        }),
        { concurrency: 1 }
      )
      const reports = yield* Effect.forEach(
        A.flatten(invocations),
        ({ configuredOnce, directory, entry }) =>
          Semaphore.withPermit(validation, loadSliceCoverage(repoRoot, directory, entry, configuredOnce)).pipe(
            Effect.map((files) => (entry.selection.testOnly ? [] : files))
          ),
        { concurrency: COVERAGE_VALIDATION_WIDTH }
      )
      for (const file of A.flatten(reports)) {
        const fingerprint = yield* jsonDigest(instrumentationIdentity(file))
        const previous = R.get(seen, file.path)
        if (O.isSome(previous) && previous.value !== fingerprint) {
          return yield* configurationError(`incompatible instrumentation for ${file.path}.`)
        }
        seen[file.path] = fingerprint
        yield* Effect.try({
          try: () => merged.addFileCoverage(libraryCoverage(file)),
          catch: boundaryError(`cannot merge ${file.path}.`)
        })
      }
      const summary = R.fromEntries(
        A.map(
          merged.files(),
          (file) => [path.join(repoRoot, file), merged.fileCoverageFor(file).toSummary().toJSON()] as const
        )
      )
      const text = yield* encodeJson({ total: merged.getCoverageSummary().toJSON(), ...summary }).pipe(
        mapError("cannot encode merged summary.")
      )
      return CoverageSnapshotEntry.make({
        packageName,
        baseline: yield* coveragePackageBaselineFromSummaryForTesting(
          repoRoot,
          path.join(repoRoot, selection.packagePath),
          text
        ),
        uncoveredLines: R.fromEntries(
          A.map(merged.files(), (file) => [file, uncoveredLinesOf(merged.fileCoverageFor(file))] as const)
        )
      })
    }),
    { concurrency: COVERAGE_VALIDATION_WIDTH }
  )
})

/**
 * Run the existing ratchet against validated producer snapshots, with no test fallback.
 *
 * **Example** (Inspect the comparison adapter)
 * ```ts
 * import { compareCoverageProducerArtifacts } from "@beep/repo-cli/test/Quality"
 * console.log(typeof compareCoverageProducerArtifacts) // function
 * ```
 * @category use-cases
 * @since 0.0.0
 */
export const compareCoverageProducerArtifacts = Effect.fn("CoverageArtifacts.compare")(function* (
  repoRoot: string,
  options: CoverageProducerCompareOptions
) {
  const [verificationDuration, snapshots] = yield* collectCoverageProducerArtifacts(repoRoot, options).pipe(
    Effect.timed
  )
  yield* Effect.logInfo("Coverage producer artifacts verified", {
    milliseconds: Duration.toMillis(verificationDuration),
    packages: snapshots.length
  })
  const [comparisonDuration, result] = yield* compareCoverageRegressionBaseline(
    repoRoot,
    options.scoped,
    sorted(
      A.flatMap(options.expectedPartitions, (partition) => A.map(partition.packages, (entry) => entry.packageName))
    ),
    snapshots,
    options.base
  ).pipe(Effect.timed)
  yield* Effect.logInfo("Coverage baseline comparison complete", {
    milliseconds: Duration.toMillis(comparisonDuration),
    packages: snapshots.length
  })
  return result
})
