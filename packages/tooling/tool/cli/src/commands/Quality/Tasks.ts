/**
 * Canonical quality task adapter for repo root and workspace package scripts.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { Git } from "@beep/git/Git";
import { GlobPattern } from "@beep/glob/GlobPattern";
import { GlobSet } from "@beep/glob/GlobSet";
import { $RepoCliId } from "@beep/identity/packages";
import { Jsonc } from "@beep/jsonc/Jsonc";
import { Line } from "@beep/jsonl/Line";
import { REPO_CLI_ENTRY_PATH } from "@beep/repo-cli-kit/cli/EntryPath";
import {
  canUseTurboCacheSecretSession,
  configStringEqualsSync,
  configStringOption,
  configStringOptionSync,
  isCiSync,
  isUnresolvedSecretReference,
  readTurboCacheEnvironmentSync,
  renderTurboEnvironmentHealthWarnings,
  turboEnvExtendsAmbient,
  turboEnvironmentHealthWarnings,
  turboEnvOverrides,
  turboSecretSessionStep,
} from "@beep/repo-cli-kit/cli/EnvConfig";
import { optionalProp } from "@beep/repo-cli-kit/cli/OptionRecord";
import {
  hasRemoteTurboCacheArgs,
  isTurboCacheControlArg,
  localOnlyTurboCacheArgs,
  resolveTurboCachePlan,
  turboCacheEnvironmentNeedsSecretSession,
  turboCachePlanArgs,
  turboCachePlanNeedsSecretSession,
} from "@beep/repo-cli-kit/cli/TurboCache";
import { findRepoRoot, insertEndOfOptions } from "@beep/repo-utils";
import { FsUtils, FsUtilsLive, GlobOptions } from "@beep/repo-utils/FsUtils";
import { enumerate } from "@beep/repo-workspaces/internal/enumerate";
import { WorkspacePatterns } from "@beep/repo-workspaces/WorkspacePatterns";
import { Audience, AudienceKind } from "@beep/runtime-env/Audience";
import { RuntimeEnv } from "@beep/runtime-env/RuntimeEnv";
import { LiteralKit } from "@beep/schema/LiteralKit";
import { A, Str, thunkFalse } from "@beep/utils";
import * as O from "@beep/utils/Option";
import * as Cause from "effect/Cause";
import * as Console from "effect/Console";
import * as Digest from "effect/crypto/Digest";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Hex from "effect/encoding/Hex";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import { constant, dual, flow, identity, pipe } from "effect/Function";
import * as Glob from "effect/Glob";
import * as HashSet from "effect/HashSet";
import * as Inspectable from "effect/Inspectable";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as MutableHashMap from "effect/MutableHashMap";
import * as N from "effect/Number";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import { isHeavyDocsOnlyPath } from "../Ci/CiOperational.schemas.ts";
import { discoverEffectImportSourceFiles, EffectImportRulesOptions } from "../Laws/EffectImports.ts";
import { withCheckoutMoveReport } from "./internal/CheckoutMove.ts";
import { CoverageDiagnostic } from "./internal/CoverageDiagnostic.schemas.ts";
import { reportCoverageDiagnostics } from "./internal/CoverageDiagnostics.service.ts";
import { coverageEnvironment, coverageNodeVersion } from "./internal/CoverageEnvironment.ts";
import { defaultJSDocTotalsBaselinePath } from "./internal/JSDocRatchet.ts";
import { readJsonc } from "./internal/QualityArtifactSupport.ts";
import type { LsTreeEntry } from "@beep/git/Git";

export { coverageProducerEnvironment } from "./internal/CoverageEnvironment.ts";

import { manifestParser } from "@beep/repo-cli-kit/ManifestRead";
import { PACKAGE_CHECK_GATE_COMMAND } from "@beep/repo-cli-kit/package-scripts/CheckGate";
import {
  CapturedStep,
  formatCommandLine,
  OutputBound,
  QualityTaskStep,
  qualityStepOutputBound,
  repoRunOutputBound,
  runCaptured,
  runToExit,
} from "@beep/repo-cli-kit/process/index";
import { boundedChunkReducer, emptyBoundedOutput } from "@beep/repo-cli-kit/process/OutputBound";
import { JsonStringCodec } from "@beep/repo-cli-kit/schema/JsonCodec";
import { PosInt } from "@beep/repo-cli-kit/schema/PosInt";
import { collectChangedFiles, collectDirtyWorktreeFiles } from "../../internal/repo-run/ChangedFiles.ts";
import { assertCacheRuntimeKeyUnspecified, cacheRuntimeStep } from "../Cache/Cache.runtime.step.ts";
import { runCheckGate } from "../Gate/GateCheck.ts";
import { recordRootRun } from "../Gate/GateRoot.ts";
import { CapturedRun, captureRun, GateToolExit, splitAudienceArgs } from "../Gate/GateRuntime.ts";
import { runTestGate } from "../Gate/GateTest.ts";
import { requirePinnedCompiler } from "../Toolchain/Toolchain.identity.ts";
import { CoverageProducerIdentity, resolveCoverageProducerIdentity } from "./internal/CoverageArtifacts.ts";
import {
  cleanCoverageRegressionOutputs,
  compareCoverageRegressionBaseline,
  coverageBaselineRowDeltaFromBase,
  coverageRegressionBaselinePath,
  originMainMergeBase,
  writeCoverageRegressionBaseline,
} from "./internal/CoverageRegression.ts";
import {
  CoverageScopeOwner,
  coverageScopeWeightSeconds,
  planCoverageFullShards,
  planWorkspaceCoverageAffectedScope,
  workspaceCoverageScopeOwners,
} from "./internal/CoverageScope.ts";
import { DOCS_OXLINT_CONFIG, prepareDocsOxlintConfig } from "./internal/DocsOxlintPlugin.ts";
import {
  detectNoLocationTs2589Flake,
  FLAKE_QUARANTINE_ARTIFACT_RELATIVE_PATH,
  FlakeQuarantineArtifact,
  FlakeQuarantineArtifactJson,
  FlakeQuarantineIncident,
  failedTurboTasks,
  flakeQuarantineOutputBound,
  laneQuarantineRerunStep,
  MAX_QUARANTINED_TASKS_PER_LANE,
  standaloneQuarantineRerunStep,
} from "./internal/FlakeQuarantine.ts";
import {
  explainLaneProofRefusal,
  hasReusableLaneProof,
  laneProofVirtualTreeSha,
  persistLaneProofs,
  pinnedLaneProofBaseSha,
  prepareLaneProofSession,
  renderLaneProofRefusal,
} from "./internal/LaneProofReuse.ts";
import {
  LINT_POLICY_TARGET_TASKS,
  LintPolicyFullScope,
  LintPolicyScope,
  lintPolicyAffectedTargetsFromDryRun,
  resolveLintPolicyScope,
} from "./internal/LintPolicyScope.ts";
import { recordQuarantineHistory } from "./internal/QuarantineHistory.ts";
import {
  appendTurboLaneLedger,
  closeTurboLaneLedger,
  readTurboLaneDigest,
  readTurboLaneLedger,
  TURBO_LANE_LEDGER_ENV,
  turboLaneDigestCacheable,
  turboLaneDigestPackages,
} from "./internal/TurboLaneDigest.ts";
import { QualityTaskConfigurationError, QualityTaskFailed, QualityTaskGroupFailed } from "./Quality.errors.ts";
import {
  localQualityConcurrencyPlan,
  provideQualityConcurrency,
  QualityConcurrency,
  qualityConcurrencyPlan,
  resolveLiveQualityConcurrencyPlan,
  VITEST_MAX_WORKERS_ENV,
} from "./Quality.plan.ts";
import {
  GatePrecisionClass,
  GateRedSchedulingDecision,
  GITHUB_CHECK_RUN_REPORT_FILE_NAME,
  GITHUB_CHECK_RUN_REPORT_PREFIX,
  GithubCheckFailurePolicy,
  GithubCheckLaneIsolation,
  GithubCheckLaneRun,
  GithubCheckLaneRunStatus,
  GithubCheckMode,
  GithubCheckRunReport,
  LintPolicySweeps,
  PackageTaskProfile,
  QUALITY_TASK_LANE_RUN_ARTIFACT_PATH_ENV,
  QUALITY_TASK_LANE_RUN_PARENT_ID_ENV,
  QUALITY_TASK_LANE_RUN_REPORT_PREFIX,
  QualityHardwareProfile,
  QualityTaskBypassArgName,
  QualityTaskInvocation,
  QualityTaskLaneRun,
  QualityTaskLaneRunReport,
  QualityTaskName,
  ReportOnlyInertLaneId,
  RootAuditMode,
} from "./Quality.schemas.ts";
import type { AudienceFlagInput } from "@beep/cli-kit/CliAudience";
import type { GitShape } from "@beep/git/Git";
import type { GlobPatternError } from "@beep/glob/GlobPattern";
import type { LenientManifest } from "@beep/package-json/LenientManifest";
import type { CaptureCommandTimedOutError } from "@beep/repo-cli-kit/process/index";
import type { ContractGate } from "@beep/repo-gate-run/RepoPointers";
import type { DomainError, NoSuchFileError } from "@beep/repo-utils";
import type { EnumerationFailure } from "@beep/repo-workspaces/internal/enumerate";
import type { PgliteTestcontainerResource } from "@beep/test-utils";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import type * as Scope from "effect/Scope";
import type { PackageGateError } from "../Gate/GateTest.ts";
import type { CompilerIdentityMismatch } from "../Toolchain/Toolchain.identity.ts";
import type { CheckProbeReadError, UnbuiltReferenceOutputs } from "./CheckProbe.ts";
import type { CoverageSnapshotEntry } from "./internal/CoverageRegression.ts";
import type { CoverageAffectedScope, CoverageBaselineRowDelta, CoverageScopeMode } from "./internal/CoverageScope.ts";
import type { FlakeQuarantineTask } from "./internal/FlakeQuarantine.ts";
import type { LaneProofSession } from "./internal/LaneProofReuse.ts";
import type { LintPolicyAffectedTargets } from "./internal/LintPolicyScope.ts";
import type { TurboLaneDigest } from "./internal/TurboLaneDigest.ts";
import type { UnexpectedQualityTaskFailure } from "./Quality.errors.ts";
import type { GithubCheckLaneSpec, GithubCheckLaneWaveSpec, QualityConcurrencyPlan } from "./Quality.schemas.ts";

export { QualityTaskStep } from "@beep/repo-cli-kit/process/index";
/**
 * @category errors
 * @since 0.0.0
 */
export {
  QualityTaskConfigurationError,
  QualityTaskFailed,
  QualityTaskGroupFailed,
  UnexpectedQualityTaskFailure,
} from "./Quality.errors.ts";

const CHANGED_PATH_DIFF_FILTER = A.join(["A", "C", "M", "R", "T", "U", "X", "B"], "");
const LOCAL_BIOME_BIN = "./node_modules/.bin/biome";
const BIOME_FIX_CHANGED_ARGS = ["check", "--write", "--files-ignore-unknown=true", "--no-errors-on-unmatched"] as const;
const LINT_FIX_AGGREGATE_ARGS = ["--full", "--repo"] as const;
// decision: ci-turbo-concurrency-four
const CI_TURBO_CONCURRENCY = 4;
const CI_TURBO_CONCURRENCY_ARG = `--concurrency=${CI_TURBO_CONCURRENCY}`;
const ROOT_COVERAGE_TURBO_CONCURRENCY = 3;
// decision: coverage-ten-weighted-shards
const COVERAGE_FULL_SHARD_COUNT = 10;
const SERIAL_TURBO_CONCURRENCY_ARG = "--concurrency=1";
const COVERAGE_FULL_TWO_WORKER_PACKAGE_NAMES = ["@beep/repo-cli"] as const;
const COVERAGE_FULL_VITEST_FILE_PARALLELISM_ARG = "--fileParallelism=true";
const COVERAGE_FULL_VITEST_LONG_POLE_MAX_WORKERS_ARG = "--maxWorkers=2";
const COVERAGE_FULL_VITEST_MIXED_MAX_WORKERS_ARG = "--maxWorkers=1";
const COVERAGE_FULL_VITEST_WORKER_CAP = 11;
// decision: coverage-selected-single-run-300s
const COVERAGE_SELECTED_SINGLE_RUN_MAX_WEIGHT_SECONDS = 300;
const COVERAGE_WRITE_BASELINE_ARG = "--write-baseline";
const COVERAGE_REPLACE_ALL_ARG = "--replace-all";
const COVERAGE_ADD_MISSING_FILES_ONLY_ARG = "--add-missing-files-only";
const COVERAGE_FULL_ARG = "--full";
// A single lost child-exit signal must fail with the command name while the
// workflow still has time to report and clean up. The longest healthy policy
// child is under eight minutes on the hosted heavy runner.
const QUALITY_CAPTURE_TIMEOUT_MILLIS = PosInt.make(Duration.toMillis("15 minutes"));
const QUALITY_CAPTURE_FORCE_KILL_AFTER: Duration.Input = "5 seconds";
const QUALITY_CAPTURE_TIMEOUT_EXIT_CODE = 124;

const capturedTimeoutResult = (error: CaptureCommandTimedOutError): CapturedStep =>
  CapturedStep.make({
    exitCode: QUALITY_CAPTURE_TIMEOUT_EXIT_CODE,
    output: error.message,
    truncated: false,
  });

type QualityTaskEnvironment =
  | Digest.Digest
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | Git;

type OptionalQualityTaskStep = {
  readonly enabled: boolean;
  readonly step: () => QualityTaskStep;
};

type QualityTaskStepOutput = {
  readonly command: string;
  readonly exitCode: number;
  readonly output: string;
  readonly step: QualityTaskStep;
};

type ParsedFixArgsState = {
  readonly fix: boolean;
  readonly args: ReadonlyArray<string>;
};

type TestLaneSelectionState = {
  readonly unit: boolean;
  readonly integration: boolean;
  readonly args: ReadonlyArray<string>;
};

type WorkspaceTaskOwner = {
  readonly packageName: string;
  readonly packageDir: string;
  readonly scripts: Readonly<Record<string, string>>;
};

type RootAuditSelectionState = {
  readonly mode: RootAuditMode;
  readonly args: ReadonlyArray<string>;
};

type CoverageTaskOptions = {
  readonly addMissingFilesOnly?: boolean;
  readonly topologyPackageNames?: ReadonlyArray<string>;
  readonly args: ReadonlyArray<string>;
  readonly comparisonBase?: string;
  readonly expectedPackageNames: ReadonlyArray<string>;
  readonly replaceAll: boolean;
  readonly scoped: boolean;
  readonly skip: boolean;
  readonly writeBaseline: boolean;
};

const emptyParsedFixArgs: ParsedFixArgsState = {
  fix: false,
  args: A.empty<string>(),
};

const emptyTestLaneSelection: TestLaneSelectionState = {
  unit: false,
  integration: false,
  args: A.empty<string>(),
};

const profileByTask: Readonly<Record<QualityTaskName, PackageTaskProfile>> = {
  build: PackageTaskProfile.make({ task: QualityTaskName.Enum.build, script: "beep:build" }),
  check: PackageTaskProfile.make({ task: QualityTaskName.Enum.check, script: "beep:check" }),
  test: PackageTaskProfile.make({ task: QualityTaskName.Enum.test, script: "beep:test" }),
  lint: PackageTaskProfile.make({ task: QualityTaskName.Enum.lint, script: "beep:lint", fixScript: "beep:lint:fix" }),
  audit: PackageTaskProfile.make({ task: QualityTaskName.Enum.audit, script: "beep:audit" }),
  coverage: PackageTaskProfile.make({ task: QualityTaskName.Enum.coverage, script: "coverage" }),
};

const isQualityTaskName = S.is(QualityTaskName);
const isExactQualityTaskBypassArgName = S.is(QualityTaskBypassArgName);
const isRootAuditMode = S.is(RootAuditMode);

const namesLintSubcommand: (rawArgs: ReadonlyArray<string>) => boolean = flow(
  A.get(0),
  O.exists(P.not(Str.startsWith("-")))
);

const isQualityTaskBypassArg = (arg: string): boolean =>
  isExactQualityTaskBypassArgName(arg) ||
  A.some(QualityTaskBypassArgName.literals, (name) => Str.startsWith(`${name}=`)(arg));

const hasQualityTaskBypassArg = (argv: ReadonlyArray<string>): boolean => A.some(argv, isQualityTaskBypassArg);

const isGithubCheckMode = S.is(GithubCheckMode);

const stripPassthroughDelimiter = (args: ReadonlyArray<string>): ReadonlyArray<string> =>
  pipe(
    A.head(args),
    O.filter((arg) => arg === "--"),
    O.map(() => A.drop(args, 1)),
    O.getOrElse(() => args)
  );

const parseFixArgs = (args: ReadonlyArray<string>): ParsedFixArgsState =>
  A.reduce(stripPassthroughDelimiter(args), emptyParsedFixArgs, (parsed, arg) =>
    arg === "--fix" ? { ...parsed, fix: true } : { ...parsed, args: pipe(parsed.args, A.append(arg)) }
  );

const parseTestLaneSelection = (args: ReadonlyArray<string>): TestLaneSelectionState => {
  const selected = A.reduce(stripPassthroughDelimiter(args), emptyTestLaneSelection, (lanes, arg) =>
    Match.value(arg).pipe(
      Match.when("--unit", () => ({ ...lanes, unit: true })),
      Match.when("--integration", () => ({ ...lanes, integration: true })),
      Match.orElse(() => ({ ...lanes, args: pipe(lanes.args, A.append(arg)) }))
    )
  );
  const hasLane = selected.unit || selected.integration;
  return {
    unit: hasLane ? selected.unit : true,
    integration: hasLane ? selected.integration : true,
    args: selected.args,
  };
};

/**
 * Resolve which unit/integration lanes a root `test` invocation selects.
 * Exposed for focused unit tests.
 *
 * **Example** (Both lanes run when neither flag is passed)
 *
 * ```ts
 * import { parseTestLaneSelectionForTesting } from "@beep/repo-cli/commands/Quality/Tasks"
 *
 * console.log(parseTestLaneSelectionForTesting(["--concurrency=2"]))
 * // { unit: true, integration: true, args: ["--concurrency=2"] }
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const parseTestLaneSelectionForTesting = parseTestLaneSelection;

const VALUELESS_TEST_OPTIONS = HashSet.make(
  "--unit",
  "--integration",
  "--affected",
  "--allowOnly",
  "--coverage",
  "--dom",
  "--force",
  "--globals",
  "--hideSkippedTests",
  "--isolate",
  "--logHeapUsage",
  "--passWithNoTests",
  "--run",
  "--ui",
  "--watch",
  "-w"
);
const isValuelessTestOption = (arg: string): boolean =>
  HashSet.has(VALUELESS_TEST_OPTIONS, arg) || Str.startsWith("--no-")(arg) || Str.includes("=")(arg);
const isTestNameOption = (arg: string): boolean => arg === "-t" || Str.startsWith("--testNamePattern")(arg);
const isTestFilePath = (arg: string): boolean => /\.[cm]?[jt]sx?$/u.test(arg);

/**
 * Whether a root `test` invocation names the tests to run.
 *
 * **Details**
 *
 * A name pattern selects tests anywhere. A bare word selects them after the
 * `--` delimiter, and before it only as a source file path. The word after an
 * option written without `=` is read as that option's value unless the option
 * is known to take none, so an unclear command counts as the whole suite.
 *
 * **Example** (An option value is not a selector)
 *
 * ```ts
 * import { isFocusedTestSelectionForTesting } from "@beep/repo-cli/commands/Quality/Tasks"
 *
 * console.log(isFocusedTestSelectionForTesting(["--", "quality-host-budget"])) // true
 * console.log(isFocusedTestSelectionForTesting(["--", "--config=vitest.config.ts"])) // false
 * ```
 *
 * @param args - The arguments after the task name.
 * @returns True when the arguments select part of the suite.
 * @category utilities
 * @since 0.0.0
 */
export const isFocusedTestSelectionForTesting = (args: ReadonlyArray<string>): boolean =>
  A.reduce(args, { focused: false, forwarded: false, optionValue: false }, (state, arg) => {
    if (arg === "--") return { ...state, forwarded: true, optionValue: false };
    if (Str.startsWith("-")(arg))
      return {
        ...state,
        focused: state.focused || isTestNameOption(arg),
        optionValue: !isValuelessTestOption(arg),
      };
    const selects = !state.optionValue && (state.forwarded || isTestFilePath(arg));
    return { ...state, focused: state.focused || selects, optionValue: false };
  }).focused;

const parseRootAuditSelection = (args: ReadonlyArray<string>): RootAuditSelectionState =>
  A.match(stripPassthroughDelimiter(args), {
    onEmpty: () => ({
      mode: "packages",
      args: A.empty<string>(),
    }),
    onNonEmpty: ([head, ...tail]) => {
      if (isRootAuditMode(head)) {
        return {
          mode: head,
          args: tail,
        };
      }

      if (isGithubCheckMode(head)) {
        return {
          mode: "github",
          args: [head, ...tail],
        };
      }

      return {
        mode: "packages",
        args: [head, ...tail],
      };
    },
  });

const parsePackageJson = manifestParser(["name", "scripts"]);

/**
 * Read a quality-task `package.json` text: its `name` and `scripts`, each of
 * which must keep its JSON shape when present.
 *
 * **Details**
 *
 * Strict JSON only: JSONC text fails. The root's workspace patterns are not
 * read here: `workspaceTaskOwners` takes them from `@beep/repo-workspaces`
 * `WorkspacePatterns` (4-A2).
 *
 * **Example** (Read a package's scripts)
 *
 * ```ts
 * import { readQualityTaskManifest } from "@beep/repo-cli/test/Quality"
 * import * as Effect from "effect/Effect"
 *
 * const manifest = Effect.runSync(readQualityTaskManifest('{"name":"@beep/demo","scripts":{"check":"tsc"}}', "package.json"))
 * console.log(manifest.scripts) // { check: "tsc" }
 * ```
 *
 * @param content - `package.json` text.
 * @param filePath - Path named in a failure.
 * @returns The manifest through `LenientManifest`.
 * @category parsing
 * @since 0.0.0
 */
export const readQualityTaskManifest = Effect.fn("QualityTasks.readQualityTaskManifest")(function* (
  content: string,
  filePath: string
): Effect.fn.Return<LenientManifest, QualityTaskConfigurationError> {
  return yield* parsePackageJson(content).pipe(QualityTaskConfigurationError.mapError(`Failed to parse ${filePath}`));
});

const readPackageJsonFile = Effect.fn("QualityTasks.readPackageJsonFile")(function* (filePath: string) {
  const fs = yield* FileSystem.FileSystem;
  const content = yield* fs
    .readFileString(filePath)
    .pipe(QualityTaskConfigurationError.mapError(`Failed to read ${filePath}`));

  return yield* readQualityTaskManifest(content, filePath);
});

const resolvePackageDir = Effect.fn("QualityTasks.resolvePackageDir")(function* (
  repoRoot: string,
  cwd: string
): Effect.fn.Return<O.Option<string>, QualityTaskConfigurationError, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = path.resolve(repoRoot);

  const findPackageDir: (current: string) => Effect.Effect<O.Option<string>, QualityTaskConfigurationError> = Effect.fn(
    "QualityTasks.findPackageDir"
  )(function* (current): Effect.fn.Return<O.Option<string>, QualityTaskConfigurationError> {
    const packageJsonPath = path.join(current, "package.json");
    const exists = yield* fs.exists(packageJsonPath).pipe(Effect.orElseSucceed(thunkFalse));

    if (exists) {
      return current === root ? O.none() : O.some(current);
    }

    if (current === root) {
      return O.none();
    }

    const parent = path.dirname(current);
    if (parent === current) {
      return yield* QualityTaskConfigurationError.new(`Could not find package.json between ${cwd} and ${repoRoot}.`);
    }
    return yield* findPackageDir(parent);
  });

  return yield* findPackageDir(path.resolve(cwd));
});

const isSafeWorkspacePattern = (pattern: string): boolean =>
  pattern.length > 0 &&
  !Str.startsWith("/")(pattern) &&
  !A.some(Str.split("/")(pattern), (segment) => segment === "..");

const isWorkspaceExclusion = Str.startsWith("!");

const invalidWorkspacePattern = (error: GlobPatternError): QualityTaskConfigurationError =>
  QualityTaskConfigurationError.new(`Invalid workspace pattern "${error.pattern}": ${error.message}`);

const unenumerableWorkspacePattern = (failure: EnumerationFailure): QualityTaskConfigurationError =>
  QualityTaskConfigurationError.new(
    `Failed to enumerate workspace pattern "${failure.pattern}" (${failure.kind}: ${failure.detail})`
  );

const workspaceCandidateDirsForPattern = Effect.fn("QualityTasks.workspaceCandidateDirsForPattern")(function* (
  repoRoot: string,
  pattern: string
): Effect.fn.Return<ReadonlyArray<string>, QualityTaskConfigurationError, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  if (!isSafeWorkspacePattern(pattern)) {
    return yield* QualityTaskConfigurationError.new(
      `Unsafe workspace pattern "${pattern}" escapes the repository root.`
    );
  }

  const compiled = yield* GlobPattern.compile(pattern).pipe(Effect.mapError(invalidWorkspacePattern));
  if (O.isSome(compiled.literalPath)) {
    return [path.join(repoRoot, compiled.literalPath.value)];
  }

  if (Str.endsWith("/*")(pattern) && compiled.enumerationPrefix === Str.slice(0, -1)(pattern)) {
    const base = path.join(repoRoot, Str.slice(0, -2)(pattern));
    const entries = yield* fs
      .readDirectory(base)
      .pipe(
        Effect.mapError(() =>
          QualityTaskConfigurationError.make({ message: `Failed to read workspace directory ${base}` })
        )
      );

    return A.map(entries, (entry) => path.join(base, entry));
  }

  const globs = yield* GlobSet.compile([pattern]).pipe(Effect.mapError(invalidWorkspacePattern));
  const directories = yield* enumerate(repoRoot, globs).pipe(Effect.mapError(unenumerableWorkspacePattern));
  return A.map(directories, (directory) => directory.path);
});

const workspaceTaskOwners = Effect.fn("QualityTasks.workspaceTaskOwners")(function* (
  repoRoot: string
): Effect.fn.Return<
  ReadonlyArray<WorkspaceTaskOwner>,
  QualityTaskConfigurationError,
  FileSystem.FileSystem | Path.Path
> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const patterns = yield* WorkspacePatterns.read(repoRoot).pipe(
    QualityTaskConfigurationError.mapError(`Failed to read workspace patterns under ${repoRoot}`)
  );
  const { excludes } = yield* GlobSet.compile(patterns).pipe(Effect.mapError(invalidWorkspacePattern));
  const isExcludedDir = (packageDir: string): boolean => {
    const relativeDir = path.relative(repoRoot, packageDir);
    return A.some(excludes, (exclude) => exclude.matches(relativeDir));
  };
  const candidateDirs = yield* Effect.forEach(
    A.filter(patterns, P.not(isWorkspaceExclusion)),
    (pattern) => workspaceCandidateDirsForPattern(repoRoot, pattern),
    { concurrency: 4 }
  );

  const owners = yield* Effect.forEach(
    pipe(A.flatten(candidateDirs), A.filter(P.not(isExcludedDir)), A.dedupe, A.sort(Order.String)),
    Effect.fn(function* (packageDir) {
      const packageJsonPath = path.join(packageDir, "package.json");
      const exists = yield* fs.exists(packageJsonPath).pipe(Effect.orElseSucceed(thunkFalse));
      if (!exists) {
        return O.none<WorkspaceTaskOwner>();
      }

      const packageJson = yield* readPackageJsonFile(packageJsonPath);
      if (packageJson.name === undefined) {
        return O.none<WorkspaceTaskOwner>();
      }

      return O.some({
        packageName: packageJson.name,
        packageDir,
        scripts: packageJson.scripts ?? {},
      });
    }),
    { concurrency: 8 }
  );

  return pipe(
    owners,
    A.getSomes,
    A.sort(Order.mapInput(Order.String, (owner: WorkspaceTaskOwner) => owner.packageName))
  );
});

const ownerDefinesScript =
  (script: string) =>
  (owner: WorkspaceTaskOwner): boolean =>
    pipe(owner.scripts, R.get(script), O.isSome);

const ownerFilter = (owner: WorkspaceTaskOwner): string => `--filter=${owner.packageName}`;

const workspaceTaskFilters = Effect.fn("QualityTasks.workspaceTaskFilters")(function* (
  repoRoot: string,
  script: string
): Effect.fn.Return<ReadonlyArray<string>, QualityTaskConfigurationError, FileSystem.FileSystem | Path.Path> {
  const owners = yield* workspaceTaskOwners(repoRoot);

  return pipe(owners, A.filter(ownerDefinesScript(script)), A.map(ownerFilter));
});

const SPLIT_INTEGRATION_SCRIPTS = ["test:integration:parallel", "test:integration:serial"];

const INTEGRATION_TEST_FILTER = "test/integration";

const GENERATED_INTEGRATION_SCRIPTS: Readonly<Record<string, string>> = {
  "test:integration": "bun run beep:test:integration",
  "beep:test:integration": `bunx --bun vitest run ${INTEGRATION_TEST_FILTER} --passWithNoTests`,
};

// decision: integration-lane-skips-empty-packages
const hasNoIntegrationTest = Effect.fn("QualityTasks.hasNoIntegrationTest")(function* (
  owner: WorkspaceTaskOwner
): Effect.fn.Return<boolean, QualityTaskConfigurationError, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const usesGeneratedScripts = pipe(
    R.toEntries(GENERATED_INTEGRATION_SCRIPTS),
    A.every(([script, command]) => O.contains(R.get(owner.scripts, script), command))
  );
  if (!usesGeneratedScripts) return false;
  const testDir = path.join(owner.packageDir, "test");
  const testPaths = yield* fs.exists(testDir).pipe(
    Effect.flatMap((exists) => (exists ? fs.readDirectory(testDir, { recursive: true }) : Effect.succeed(A.empty()))),
    QualityTaskConfigurationError.mapError(`Failed to list the tests of ${owner.packageName}`)
  );
  return !A.some(testPaths, (testPath) => Str.includes(INTEGRATION_TEST_FILTER)(Str.toLowerCase(`test/${testPath}`)));
});

const unsplitIntegrationTaskArgs = Effect.fn("QualityTasks.unsplitIntegrationTaskArgs")(function* (
  repoRoot: string,
  args: ReadonlyArray<string>
): Effect.fn.Return<ReadonlyArray<string>, QualityTaskConfigurationError, FileSystem.FileSystem | Path.Path> {
  const owners = yield* workspaceTaskOwners(repoRoot);
  const isSplit = (owner: WorkspaceTaskOwner): boolean =>
    A.some(SPLIT_INTEGRATION_SCRIPTS, (script) => ownerDefinesScript(script)(owner));
  const unsplit = A.filter(owners, (owner) => ownerDefinesScript("test:integration")(owner) && !isSplit(owner));
  const emptyOwners = yield* Effect.filter(unsplit, hasNoIntegrationTest, { concurrency: 8 });
  const excluded = [...A.filter(owners, isSplit), ...emptyOwners];
  return A.match(A.difference(unsplit, emptyOwners), {
    onEmpty: A.empty<string>,
    onNonEmpty: (unsplitOwners) =>
      A.some(args, isExplicitTurboAffectedOrScopeArg)
        ? [...A.map(excluded, (owner) => `--filter=!${owner.packageName}`), ...args]
        : [...A.map(unsplitOwners, ownerFilter), ...args],
  });
});

/**
 * Resolve the plain integration lane without broadening explicit caller scope.
 *
 * **Details**
 *
 * A package that still ships a plain `test:integration`, without the parallel and
 * serial split, runs in the root integration lane beside the bounded-parallel
 * packages instead of being dropped from it. A package whose generated script would find
 * no integration test file is left out.
 *
 * **Example** (Prepare affected integration arguments)
 *
 * ```ts
 * import { unsplitIntegrationTaskArgsForTesting } from "@beep/repo-cli/test/Quality"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(unsplitIntegrationTaskArgsForTesting(".", ["--affected"]))) // true
 * ```
 *
 * @param repoRoot - Root whose workspace manifests define integration script owners.
 * @param args - Caller scope and task arguments, preserved after any owner exclusions.
 * @returns No arguments when there are no unsplit owners; otherwise the plain lane's scoped arguments.
 * @category utilities
 * @since 0.0.0
 */
export const unsplitIntegrationTaskArgsForTesting = unsplitIntegrationTaskArgs;

const requireWorkspaceTaskFilters = Effect.fn("QualityTasks.requireWorkspaceTaskFilters")(function* (
  repoRoot: string,
  script: string
): Effect.fn.Return<ReadonlyArray<string>, QualityTaskConfigurationError, FileSystem.FileSystem | Path.Path> {
  const filters = yield* workspaceTaskFilters(repoRoot, script);
  if (A.isReadonlyArrayEmpty(filters)) {
    return yield* QualityTaskConfigurationError.new(`No workspace packages define ${script}.`);
  }

  return filters;
});

const workspaceTaskArgs = Effect.fn("QualityTasks.workspaceTaskArgs")(function* (
  repoRoot: string,
  script: string,
  args: ReadonlyArray<string>
): Effect.fn.Return<ReadonlyArray<string>, QualityTaskConfigurationError, FileSystem.FileSystem | Path.Path> {
  if (A.some(args, isExplicitTurboAffectedOrScopeArg)) {
    return args;
  }

  const filters = yield* requireWorkspaceTaskFilters(repoRoot, script);
  return [...filters, ...args];
});

/**
 * Resolve Turbo filters for workspace packages that define a script.
 * Exposed for focused unit tests of root quality orchestration.
 *
 * **Details**
 *
 * Workspace patterns resolve as the package managers read them. A pattern that
 * names exactly one path is a literal member; a brace list without wildcards
 * names several. `dir/*` over a literal `dir` reads one level and keeps that
 * read's failure text. Any other pattern walks the bounded, pruned enumerator
 * workspace discovery uses. A `!pattern` entry contributes no candidates and
 * removes every candidate it matches.
 *
 * **Example** (Run a quality task)
 *
 * ```ts
 * import { workspaceTaskFiltersForTesting } from "@beep/repo-cli/test/Quality"
 *
 * const result = workspaceTaskFiltersForTesting("@beep/repo-cli")
 * console.log(result) // rendered command output
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const workspaceTaskFiltersForTesting = workspaceTaskFilters;

const commandText = formatCommandLine;

const isTurboConcurrencyArg = (arg: string): boolean =>
  arg === "--concurrency" || Str.startsWith("--concurrency=")(arg);

// The serial integration phase always pins --concurrency=1 (shared-SQL tests
// serialize by design); a caller-supplied concurrency flag would reach turbo
// twice, which it rejects as a duplicate argument.
const withoutTurboConcurrencyArgs: (args: ReadonlyArray<string>) => ReadonlyArray<string> = A.filter(
  (arg) => !isTurboConcurrencyArg(arg)
);

const isExplicitTurboScopeArg = (arg: string): boolean =>
  Str.startsWith("--filter")(arg) || Str.startsWith("--since")(arg);

const isExplicitTurboAffectedOrScopeArg = (arg: string): boolean =>
  arg === "--affected" || isExplicitTurboScopeArg(arg);

const TURBO_FILTER_ARG = "--filter";
const TURBO_FILTER_ARG_PREFIX = `${TURBO_FILTER_ARG}=`;

const inlineTurboFilterValue = (arg: string): O.Option<string> =>
  pipe(
    O.liftPredicate(Str.startsWith(TURBO_FILTER_ARG_PREFIX))(arg),
    O.map(Str.replace(TURBO_FILTER_ARG_PREFIX, "")),
    O.filter(Str.isNonEmpty)
  );

const explicitTurboFilterValues = (args: ReadonlyArray<string>): ReadonlyArray<string> => {
  const inlineValues = pipe(args, A.map(inlineTurboFilterValue), A.getSomes);
  const pairedValues = pipe(
    A.zip(args, A.drop(args, 1)),
    A.map(([arg, value]) => (arg === TURBO_FILTER_ARG && Str.isNonEmpty(value) ? O.some(value) : O.none())),
    A.getSomes
  );

  return pipe(A.appendAll(inlineValues, pairedValues), A.dedupe);
};

const isCoverageWriteBaselineArg = (arg: string): boolean => arg === COVERAGE_WRITE_BASELINE_ARG;
const isCoverageReplaceAllArg = (arg: string): boolean => arg === COVERAGE_REPLACE_ALL_ARG;
const isCoverageFullArg = (arg: string): boolean => arg === COVERAGE_FULL_ARG;

const isCoveragePassthroughDelimiter = (arg: string): boolean => arg === "--";

const stripCoverageControlArgs: (args: ReadonlyArray<string>) => ReadonlyArray<string> = A.filter(
  (arg) =>
    !isCoverageWriteBaselineArg(arg) &&
    !isCoverageReplaceAllArg(arg) &&
    !isCoverageFullArg(arg) &&
    arg !== COVERAGE_ADD_MISSING_FILES_ONLY_ARG &&
    !isCoveragePassthroughDelimiter(arg)
);

const localCoverageTurboConcurrencyArg = (ceiling: number, plan: QualityConcurrencyPlan): string =>
  `--concurrency=${Math.min(ceiling, plan.rootTurbo)}`;

const coverageTurboArgs = (
  args: ReadonlyArray<string>,
  plan: QualityConcurrencyPlan = localQualityConcurrencyPlan()
): ReadonlyArray<string> => {
  const stripped = stripCoverageControlArgs(stripPassthroughDelimiter(args));
  return A.some(stripped, isTurboConcurrencyArg)
    ? stripped
    : isCiSync()
      ? [CI_TURBO_CONCURRENCY_ARG, ...stripped]
      : [localCoverageTurboConcurrencyArg(ROOT_COVERAGE_TURBO_CONCURRENCY, plan), ...stripped];
};

const parseCoverageTaskOptions = (
  args: ReadonlyArray<string>,
  plan: QualityConcurrencyPlan = localQualityConcurrencyPlan()
): CoverageTaskOptions => {
  const stripped = stripPassthroughDelimiter(args);
  return {
    args: coverageTurboArgs(stripped, plan),
    ...(A.contains(stripped, COVERAGE_ADD_MISSING_FILES_ONLY_ARG) ? { addMissingFilesOnly: true } : {}),
    expectedPackageNames: A.empty<string>(),
    replaceAll: A.some(stripped, isCoverageReplaceAllArg),
    scoped: A.some(stripped, isExplicitTurboAffectedOrScopeArg),
    skip: false,
    writeBaseline: A.some(stripped, isCoverageWriteBaselineArg),
  };
};

const resolveExplicitCoveragePackageNames = Effect.fn("QualityTasks.resolveExplicitCoveragePackageNames")(function* (
  repoRoot: string,
  args: ReadonlyArray<string>
) {
  const requestedPackageNames = explicitTurboFilterValues(args);
  if (A.isReadonlyArrayEmpty(requestedPackageNames)) {
    return yield* QualityTaskConfigurationError.new(
      `Scoped ${COVERAGE_WRITE_BASELINE_ARG} runs require exact --filter=<workspace-package> selectors or --affected; Turbo ranges and --since cannot provide verifier-equivalent coverage shards.`
    );
  }

  const workspaceTaskOwners1 = yield* workspaceTaskOwners(repoRoot);
  const coverageOwnerNames = pipe(
    workspaceTaskOwners1,
    A.filter(ownerDefinesScript("coverage")),
    A.map((owner) => owner.packageName)
  );
  const unsupportedSelectors = A.filter(
    requestedPackageNames,
    (packageName) => !A.contains(coverageOwnerNames, packageName)
  );
  if (A.isReadonlyArrayNonEmpty(unsupportedSelectors)) {
    return yield* QualityTaskConfigurationError.new(
      `Scoped ${COVERAGE_WRITE_BASELINE_ARG} selectors must name exact workspace packages that define coverage. Unsupported selector(s): ${A.join(unsupportedSelectors, ", ")}.`
    );
  }

  return requestedPackageNames;
});

const resolveNonAffectedCoverageTaskOptions = Effect.fn("QualityTasks.resolveNonAffectedCoverageTaskOptions")(
  function* (repoRoot: string, args: ReadonlyArray<string>, parsed: CoverageTaskOptions) {
    if (!parsed.writeBaseline || !parsed.scoped) {
      const owners = yield* workspaceCoverageScopeOwners(repoRoot);
      return { ...parsed, topologyPackageNames: coverageSelectorPackageNames(owners, explicitTurboFilterValues(args)) };
    }

    const expectedPackageNames = yield* resolveExplicitCoveragePackageNames(repoRoot, args);
    return { ...parsed, expectedPackageNames };
  }
);

// decision: coverage-globs-dot-dialect
const coverageSelectorGlob = { dot: true } as const;

const isResolvableCoverageSelector = S.is(
  S.String.check(S.isPattern(/^(?:\.\.\.\^?)?(?:\{\.\/[^{}![\]^]+\}|[^{}![\]^]+?)(?:\^?\.\.\.)?$/u))
);

const coverageGraphClosure = (
  owners: ReadonlyArray<CoverageScopeOwner>,
  seeds: ReadonlyArray<string>,
  dependencies: boolean
): ReadonlyArray<string> => {
  let selected = seeds;
  let frontier = seeds;
  while (A.isReadonlyArrayNonEmpty(frontier)) {
    const next = dependencies
      ? A.flatMap(
          A.filter(owners, (owner) => A.contains(frontier, owner.packageName)),
          (owner: CoverageScopeOwner) => owner.workspaceDependencies
        )
      : A.map(
          A.filter(owners, (owner) => A.some(owner.workspaceDependencies, (name) => A.contains(frontier, name))),
          (owner) => owner.packageName
        );
    frontier = A.difference(
      A.intersection(
        next,
        A.map(owners, (owner) => owner.packageName)
      ),
      selected
    );
    selected = A.union(selected, frontier);
  }
  return selected;
};

/**
 * Resolve a Turbo package or directory selector against the workspace graph.
 *
 * **Details**
 *
 * A selector the glob compiler rejects is unsupported, like one that matches no
 * owner. Unsupported and unmatched selectors keep the conservative long-pole
 * Vitest topology.
 *
 * **Example** (Resolve an exact package)
 *
 * ```ts
 * import { resolveCoverageSelector } from "@beep/repo-cli/commands/Quality/Tasks"
 *
 * const result = resolveCoverageSelector([], "missing")
 * console.log(result._tag) // "None"
 * ```
 *
 * @param owners - Complete workspace inventory, including packages without coverage.
 * @param selector - Turbo name, name glob, or directory selector with graph operators.
 * @returns Sorted selected names, or None for unsupported or unmatched selectors.
 * @category utilities
 * @since 0.0.0
 */
export const resolveCoverageSelector: {
  (owners: ReadonlyArray<CoverageScopeOwner>, selector: string): O.Option<ReadonlyArray<string>>;
  (selector: string): (owners: ReadonlyArray<CoverageScopeOwner>) => O.Option<ReadonlyArray<string>>;
} = dual(2, (owners: ReadonlyArray<CoverageScopeOwner>, selector: string): O.Option<ReadonlyArray<string>> => {
  if (!isResolvableCoverageSelector(selector)) return O.none();
  const pattern = Str.replace(/^(?:\.\.\.\^?)|(?:\^?\.\.\.)$/gu, "")(selector);
  const directory = Str.startsWith("./")(pattern) || Str.startsWith("{./")(pattern);
  const normalized = Str.replace(/^\{?|\}$/gu, "")(pattern);
  const compiled = Glob.make(Str.replace(/^\.\//u, "")(normalized), coverageSelectorGlob);
  const seeds = A.map(
    A.filter(owners, (owner) => Glob.match(compiled, directory ? owner.packagePath : owner.packageName)),
    (owner) => owner.packageName
  );
  if (A.isReadonlyArrayEmpty(seeds)) return O.none();
  const dependencies = Str.endsWith("...")(selector) ? coverageGraphClosure(owners, seeds, true) : seeds;
  const dependents = Str.startsWith("...")(selector) ? coverageGraphClosure(owners, seeds, false) : seeds;
  const selected = A.union(dependencies, dependents);
  return O.some(A.sort(Str.contains("^")(selector) ? A.difference(selected, seeds) : selected, Order.String));
});

const coverageSelectorPackageNames = (
  owners: ReadonlyArray<CoverageScopeOwner>,
  selectors: ReadonlyArray<string>
): ReadonlyArray<string> =>
  A.isReadonlyArrayEmpty(selectors)
    ? A.map(owners, (owner) => owner.packageName)
    : pipe(
        selectors,
        A.flatMap((selector) =>
          O.getOrElse(resolveCoverageSelector(owners, selector), () => COVERAGE_FULL_TWO_WORKER_PACKAGE_NAMES)
        ),
        A.dedupe
      );

/**
 * The Vitest passthrough every coverage producer appends.
 *
 * **Details**
 *
 * Worker count is the only axis that varies, and it varies by package: the
 * serial-import long poles get two workers, everything else gets one. File
 * parallelism is always on. A baseline written under one topology and judged
 * under another produces a per-file V8 snapshot the writer's own rows cannot
 * satisfy, which is why the full shards, scoped writes, and the narrow ratchet
 * invocation all read their argv from here.
 *
 * **Example** (A long-pole selection earns two workers)
 *
 * ```ts
 * import { coverageVitestTopologyArgs } from "@beep/repo-cli/test/Quality"
 *
 * console.log(coverageVitestTopologyArgs(["@beep/repo-cli"]))
 * // [ "--", "--fileParallelism=true", "--maxWorkers=2" ]
 * ```
 *
 * @param packageNames - Coverage owners this invocation measures.
 * @returns The passthrough delimiter followed by the Vitest topology flags.
 * @category utilities
 * @since 0.0.0
 */
export const coverageVitestTopologyArgs = (packageNames: ReadonlyArray<string>): ReadonlyArray<string> => [
  "--",
  COVERAGE_FULL_VITEST_FILE_PARALLELISM_ARG,
  A.some(packageNames, (packageName) => A.contains(COVERAGE_FULL_TWO_WORKER_PACKAGE_NAMES, packageName))
    ? COVERAGE_FULL_VITEST_LONG_POLE_MAX_WORKERS_ARG
    : COVERAGE_FULL_VITEST_MIXED_MAX_WORKERS_ARG,
];

const isCoverageAffectedArg = (arg: string): boolean => arg === "--affected";
const withoutCoverageAffectedArg: (args: ReadonlyArray<string>) => ReadonlyArray<string> = A.filter(
  (arg) => !isCoverageAffectedArg(arg)
);

const isCoverageFullOwnedBooleanArg = (arg: string): boolean =>
  arg === COVERAGE_WRITE_BASELINE_ARG ||
  arg === COVERAGE_REPLACE_ALL_ARG ||
  arg === COVERAGE_ADD_MISSING_FILES_ONLY_ARG ||
  isCoverageFullArg(arg) ||
  arg === "--only" ||
  Str.startsWith("--only=")(arg) ||
  arg === "--summarize" ||
  Str.startsWith("--summarize=")(arg);

const isCoverageFullOwnedValueArg = (arg: string): boolean =>
  arg === "--concurrency" || arg === "--filter" || arg === "--since";

const isCoverageFullOwnedArg = (arg: string): boolean =>
  isCoverageAffectedArg(arg) ||
  isCoverageFullOwnedBooleanArg(arg) ||
  isCoverageFullOwnedValueArg(arg) ||
  isTurboConcurrencyArg(arg) ||
  isExplicitTurboScopeArg(arg);

const coverageFullPassthroughArgs = (args: ReadonlyArray<string>): ReadonlyArray<string> => {
  const passthrough: Array<string> = [];
  let skipValue = false;

  for (const arg of args) {
    if (skipValue && !Str.startsWith("--")(arg)) {
      skipValue = false;
      continue;
    }
    skipValue = false;
    if (isCoverageFullOwnedValueArg(arg)) {
      skipValue = true;
      continue;
    }
    if (!isCoverageFullOwnedArg(arg)) {
      passthrough.push(arg);
    }
  }

  return passthrough;
};

const validateCoverageFileIdentityTaskOptions = Effect.fn("QualityTasks.validateFileIdentityTaskOptions")(function* (
  parsed: CoverageTaskOptions,
  args: ReadonlyArray<string>
) {
  if (
    parsed.addMissingFilesOnly === true &&
    (!parsed.writeBaseline || !parsed.scoped || parsed.replaceAll || A.some(args, isCoverageAffectedArg))
  )
    return yield* QualityTaskConfigurationError.new(
      "--add-missing-files-only requires --write-baseline with exact --filter package selectors; --replace-all and --affected are unsupported."
    );
});

/**
 * Plan the affected coverage scope for `base...HEAD` exactly as `coverage --affected` does.
 *
 * **Details**
 *
 * Collects the changed files on both sides of the three-dot range plus the
 * dirty worktree, narrows a row-only coverage baseline edit to the packages
 * whose rows changed, and hands both to the shared workspace planner. The
 * affected coverage subprocess, hosted Test Unit planning and the
 * `yeet final-check` noop probe all call this one function, so a `noop` here
 * is the subprocess's `noop`.
 *
 * The row-delta line reports the baseline diff only; the planner's scope line is
 * the authority on what runs, since a row can still force `full` or `noop`.
 *
 * **Example** (Build the affected-scope effect)
 *
 * ```ts
 * import { resolveAffectedCoverageScope } from "@beep/repo-cli/commands/Quality/Tasks"
 * import * as Effect from "effect/Effect"
 * console.log(Effect.isEffect(resolveAffectedCoverageScope("/repo", "origin/main"))) // true
 * ```
 *
 * @param repoRoot - Absolute repository root containing the workspace manifest.
 * @param base - Git revision the three-dot range starts from, usually the merge base.
 * @returns The full, selected or no-op coverage scope for the range.
 * @category utilities
 * @since 0.0.0
 */
export const resolveAffectedCoverageScope = Effect.fn("QualityTasks.resolveAffectedCoverageScope")(function* (
  repoRoot: string,
  base: string
): Effect.fn.Return<CoverageAffectedScope, QualityTaskConfigurationError, QualityTaskEnvironment> {
  const changedFiles = yield* collectChangedFiles(repoRoot, base, "HEAD").pipe(
    QualityTaskConfigurationError.mapError(`Failed to collect affected coverage files from ${base}...HEAD.`)
  );
  const baselineRowPackages = A.contains(changedFiles, coverageRegressionBaselinePath)
    ? yield* coverageBaselineRowDeltaFromBase(repoRoot, base)
    : O.none<CoverageBaselineRowDelta>();
  yield* O.match(baselineRowPackages, {
    onNone: () => Effect.void,
    onSome: (delta) => {
      const rows = A.appendAll(
        A.map(delta.present, (packageName) => `${packageName} (present)`),
        A.map(delta.removed, (packageName) => `${packageName} (removed)`)
      );
      return Console.log(
        A.isReadonlyArrayNonEmpty(rows)
          ? `[beep-cli] coverage:affected: ${coverageRegressionBaselinePath} differs from ${base} only in the row(s) for ${A.join(rows, ", ")}; planning from those rows`
          : `[beep-cli] coverage:affected: ${coverageRegressionBaselinePath} differs from ${base} only in provenance fields`
      );
    },
  });
  return yield* planWorkspaceCoverageAffectedScope(repoRoot, changedFiles, baselineRowPackages);
});

const resolveCoverageTaskOptions = Effect.fn("QualityTasks.resolveCoverageTaskOptions")(function* (
  repoRoot: string,
  args: ReadonlyArray<string>,
  baseOverride?: string
): Effect.fn.Return<CoverageTaskOptions, QualityTaskConfigurationError, QualityTaskEnvironment> {
  const plan = yield* qualityConcurrencyPlan;
  const parsed = parseCoverageTaskOptions(args, plan);
  yield* validateCoverageFileIdentityTaskOptions(parsed, args);
  if (parsed.replaceAll && !parsed.writeBaseline) {
    return yield* QualityTaskConfigurationError.new(
      `${COVERAGE_REPLACE_ALL_ARG} requires ${COVERAGE_WRITE_BASELINE_ARG}; it only controls coverage baseline replacement.`
    );
  }
  if (!A.some(args, isCoverageAffectedArg)) {
    return yield* resolveNonAffectedCoverageTaskOptions(repoRoot, args, parsed);
  }
  if (A.some(args, (arg) => isExplicitTurboScopeArg(arg))) {
    return yield* QualityTaskConfigurationError.new(
      "Affected coverage cannot be combined with --filter or --since; let the coverage planner choose exact owners or a full fallback."
    );
  }

  const base = yield* (
    baseOverride === undefined ? configStringOption("TURBO_SCM_BASE") : Effect.succeedSome(baseOverride)
  ).pipe(
    Effect.flatMap(
      O.match({
        onNone: () => QualityTaskConfigurationError.new("Affected coverage requires TURBO_SCM_BASE."),
        onSome: Effect.succeed,
      })
    )
  );
  const scope = yield* resolveAffectedCoverageScope(repoRoot, base);
  const passthroughArgs = withoutCoverageAffectedArg(args);

  return yield* Match.value(scope).pipe(
    Match.discriminator("_tag")("full", ({ reasons }) =>
      Console.log(`[beep-cli] coverage:affected: full fallback (${A.join(reasons, "; ")})`).pipe(
        Effect.as(parseCoverageTaskOptions(passthroughArgs, plan))
      )
    ),
    Match.discriminator("_tag")("selected", ({ packageNames, dependentPackageNames }) =>
      Console.log(
        `[beep-cli] coverage:affected: selected ${A.join(packageNames, ", ")}${
          A.isReadonlyArrayNonEmpty(dependentPackageNames)
            ? ` (dependents: ${A.join(dependentPackageNames, ", ")})`
            : ""
        }`
      ).pipe(
        Effect.as({
          args: coverageTurboArgs([...passthroughArgs, ...A.map(packageNames, (name) => `--filter=${name}`)], plan),
          expectedPackageNames: packageNames,
          replaceAll: parsed.replaceAll,
          scoped: true,
          skip: false,
          writeBaseline: parsed.writeBaseline,
        })
      )
    ),
    Match.discriminator("_tag")("noop", () =>
      Effect.succeed({
        args: A.empty<string>(),
        expectedPackageNames: A.empty<string>(),
        replaceAll: parsed.replaceAll,
        scoped: true,
        skip: true,
        writeBaseline: parsed.writeBaseline,
      })
    ),
    Match.exhaustive
  );
});

const isCoverageExplicitScopeArg = (arg: string): boolean =>
  isExplicitTurboAffectedOrScopeArg(arg) ||
  isCoverageWriteBaselineArg(arg) ||
  isCoverageReplaceAllArg(arg) ||
  arg === COVERAGE_ADD_MISSING_FILES_ONLY_ARG;

/**
 * Decide how a root `coverage` invocation scopes itself.
 *
 * **Details**
 *
 * Caller-pinned arguments (`--filter`, `--since`, `--affected`,
 * `--write-baseline`, `--replace-all`, `--add-missing-files-only`) win and
 * resolve as written. Otherwise CI and the `--full` opt-in take the sharded
 * whole-workspace proof, and a bare local run plans against the merge base,
 * the same affected plan `yeet final-check` trusts. Hosted Test Unit stays
 * the proof of record either way; the local default only changes what a bare
 * invocation measures, and it says so on its first `[beep-cli]` line.
 *
 * `--full` is coverage-owned and never reaches Turbo.
 *
 * **Example** (A bare local run is affected, CI is full)
 *
 * ```ts
 * import { resolveCoverageScopeMode } from "@beep/repo-cli/test/Quality"
 *
 * console.log(resolveCoverageScopeMode([], false)) // "affected"
 * console.log(resolveCoverageScopeMode([], true)) // "full"
 * console.log(resolveCoverageScopeMode(["--filter=@beep/schema"], false)) // "explicit"
 * ```
 *
 * @param args - Root coverage arguments before any control flag is stripped.
 * @param ci - Whether the process runs under CI.
 * @returns The scope mode the root resolver applies.
 * @category utilities
 * @since 0.0.0
 */
export const resolveCoverageScopeMode: {
  (ci: boolean): (args: ReadonlyArray<string>) => CoverageScopeMode;
  (args: ReadonlyArray<string>, ci: boolean): CoverageScopeMode;
} = dual(2, (args: ReadonlyArray<string>, ci: boolean): CoverageScopeMode => {
  const stripped = stripPassthroughDelimiter(args);
  return A.some(stripped, isCoverageExplicitScopeArg)
    ? "explicit"
    : ci || A.some(stripped, isCoverageFullArg)
      ? "full"
      : "affected";
});

const resolveDefaultCoverageBase = Effect.fn("QualityTasks.resolveDefaultCoverageBase")(function* (repoRoot: string) {
  const configured = yield* configStringOption("TURBO_SCM_BASE");
  if (O.isSome(configured)) return configured;
  return yield* originMainMergeBase(repoRoot);
});

const resolveDefaultAffectedCoverageTaskOptions = Effect.fn("QualityTasks.resolveDefaultAffectedCoverageTaskOptions")(
  function* (
    repoRoot: string,
    args: ReadonlyArray<string>
  ): Effect.fn.Return<CoverageTaskOptions, QualityTaskConfigurationError, QualityTaskEnvironment> {
    const base = yield* resolveDefaultCoverageBase(repoRoot);
    return yield* O.match(base, {
      onNone: () =>
        Console.log(
          `[beep-cli] coverage: full fallback (TURBO_SCM_BASE is unset and no origin/main merge base resolves for HEAD; pass ${COVERAGE_FULL_ARG} to request the full proof explicitly); judging against the baseline committed at HEAD`
        ).pipe(
          Effect.andThen(resolveCoverageTaskOptions(repoRoot, args)),
          Effect.map((options): CoverageTaskOptions => ({ ...options, comparisonBase: "HEAD" }))
        ),
      onSome: (resolved) =>
        Console.log(
          `[beep-cli] coverage: bare local run defaults to --affected against ${resolved}; pass ${COVERAGE_FULL_ARG} for the full sharded proof (hosted Test Unit is the proof of record)`
        ).pipe(
          Effect.andThen(resolveCoverageTaskOptions(repoRoot, ["--affected", ...args], resolved)),
          Effect.map((options): CoverageTaskOptions => ({ ...options, comparisonBase: resolved }))
        ),
    });
  }
);

const resolveRootCoverageTaskOptions = Effect.fn("QualityTasks.resolveRootCoverageTaskOptions")(function* (
  repoRoot: string,
  args: ReadonlyArray<string>
): Effect.fn.Return<CoverageTaskOptions, QualityTaskConfigurationError, QualityTaskEnvironment> {
  const mode = resolveCoverageScopeMode(args, isCiSync());
  const fullRequested = A.some(args, isCoverageFullArg);
  return yield* Match.value(mode).pipe(
    Match.when("explicit", () =>
      fullRequested
        ? QualityTaskConfigurationError.new(
            `${COVERAGE_FULL_ARG} cannot be combined with --filter, --since, --affected, ${COVERAGE_WRITE_BASELINE_ARG}, ${COVERAGE_REPLACE_ALL_ARG} or ${COVERAGE_ADD_MISSING_FILES_ONLY_ARG}; those arguments already decide the coverage scope.`
          )
        : resolveCoverageTaskOptions(repoRoot, args)
    ),
    Match.when("full", () =>
      (fullRequested
        ? Console.log(`[beep-cli] coverage: ${COVERAGE_FULL_ARG} requested; running the full sharded proof`)
        : Effect.void
      ).pipe(Effect.andThen(resolveCoverageTaskOptions(repoRoot, args)))
    ),
    Match.when("affected", () => resolveDefaultAffectedCoverageTaskOptions(repoRoot, args)),
    Match.exhaustive
  );
});

/**
 * Resolve root coverage arguments the way `bun run coverage` does at run time.
 *
 * **Details**
 *
 * Unlike {@link validateCoverageTaskArgsForTesting}, this applies the local
 * scope default: a bare run outside CI plans against the merge base and
 * `--full` opts back into the sharded full proof.
 *
 * The default base is `TURBO_SCM_BASE` when the caller configured one, otherwise
 * the `origin/main` merge base of HEAD. With no base to plan from, the ratchet
 * still judges against the committed baseline at HEAD, so an uncommitted lowered
 * row is never its own floor. `--full` beside a scope-pinning flag is refused, so
 * the first `[beep-cli]` line never claims a full proof over a scoped run.
 *
 * **Example** (Build a root resolution effect)
 *
 * ```ts
 * import { resolveRootCoverageTaskOptionsForTesting } from "@beep/repo-cli/test/Quality"
 * import * as Effect from "effect/Effect";
 * console.log(Effect.isEffect(resolveRootCoverageTaskOptionsForTesting("/repo", ["--full"]))) // true
 * ```
 *
 * @param repoRoot - Repository root used for merge-base and workspace discovery.
 * @param args - Root coverage passthrough arguments.
 * @returns The resolved coverage options after the scope default is applied.
 * @category testing
 * @since 0.0.0
 */
export const resolveRootCoverageTaskOptionsForTesting = Effect.fn(
  "QualityTasks.resolveRootCoverageTaskOptionsForTesting"
)(function* (repoRoot: string, args: ReadonlyArray<string>) {
  return yield* resolveRootCoverageTaskOptions(repoRoot, args);
});

/**
 * Authoritative coverage owners and checkout identity for test producers.
 *
 * **Example** (Inspect the shared plan contract)
 * ```ts
 * import { CiCoverageArtifactPlan } from "@beep/repo-cli/commands/Quality/Tasks"
 * import * as S from "effect/Schema"
 * console.log(S.is(CiCoverageArtifactPlan)({})) // false
 * ```
 * @category models
 * @since 0.0.0
 */
export class CiCoverageArtifactPlan extends S.Opaque<CiCoverageArtifactPlan, { readonly brand: unique symbol }>()(
  S.Struct({ identity: CoverageProducerIdentity, owners: S.Array(CoverageScopeOwner), scoped: S.Boolean }).pipe(
    $RepoCliId.create("commands/Quality/Tasks").annoteSchema("CiCoverageArtifactPlan", {
      description: "Coverage planner owners and trusted workflow identity shared by producers and comparator.",
    })
  )
) {}

/**
 * Reuse the legacy coverage scope planner without cleaning or executing tests.
 *
 * **Example** (Build a report planning effect)
 * ```ts
 * import { resolveCiCoverageArtifactPlan } from "@beep/repo-cli/commands/Quality/Tasks"
 * import * as Effect from "effect/Effect"
 * console.log(Effect.isEffect(resolveCiCoverageArtifactPlan("/repo", [])))
 * ```
 * @category utilities
 * @since 0.0.0
 */
export const resolveCiCoverageArtifactPlan = Effect.fn("QualityTasks.resolveCiCoverageArtifactPlan")(function* (
  repoRoot: string,
  args: ReadonlyArray<string>,
  base?: string
) {
  const options = yield* resolveCoverageTaskOptions(repoRoot, args, base);
  const owners = yield* workspaceCoverageScopeOwners(repoRoot);
  const names = options.skip
    ? A.empty<string>()
    : options.scoped
      ? options.expectedPackageNames
      : A.map(
          A.filter(owners, (owner) => owner.hasCoverage),
          (owner) => owner.packageName
        );
  const selected = A.filter(owners, (owner) => A.contains(names, owner.packageName));
  const comparisonBase =
    base ??
    (yield* Effect.map(configStringOption("TURBO_SCM_BASE"), (value) => O.getOrElse(value, () => "origin/main")));
  return CiCoverageArtifactPlan.make({
    identity: yield* resolveCoverageProducerIdentity(repoRoot, { base: comparisonBase, packageNames: names }),
    owners: selected,
    scoped: options.scoped,
  });
});

/**
 * Validate root coverage arguments through the runtime option resolver.
 *
 * **Details**
 *
 * `--replace-all` requires `--write-baseline`. A scoped replace-all is the
 * deliberate re-measure path: it adopts every package the run measured, and the
 * hosted pull-request run judges every row it raises.
 *
 * **Example** (Build a validation effect)
 *
 * ```ts
 * import { validateCoverageTaskArgsForTesting } from "@beep/repo-cli/test/Quality"
 * import * as Effect from "effect/Effect";
 * console.log(Effect.isEffect(validateCoverageTaskArgsForTesting("/repo", ["--write-baseline"]))) // true
 * ```
 *
 * @param repoRoot - Repository root used if affected scope requires workspace discovery.
 * @param args - Root coverage passthrough arguments to validate.
 * @returns The resolved coverage options after scope validation.
 * @category testing
 * @since 0.0.0
 */
export const validateCoverageTaskArgsForTesting = Effect.fn("QualityTasks.validateCoverageTaskArgsForTesting")(
  function* (repoRoot: string, args: ReadonlyArray<string>) {
    return yield* resolveCoverageTaskOptions(repoRoot, args);
  }
);

const isLintFixAggregateArg = (arg: string): boolean => A.some(LINT_FIX_AGGREGATE_ARGS, (name) => name === arg);

const stripLintFixAggregateArgs: (args: ReadonlyArray<string>) => ReadonlyArray<string> = A.filter(
  (arg) => !isLintFixAggregateArg(arg)
);

const shouldForceAggregateLintFix = (args: ReadonlyArray<string>): boolean => A.some(args, isLintFixAggregateArg);

const shouldRunRepoWideSteps = (args: ReadonlyArray<string>): boolean => !A.some(args, isExplicitTurboScopeArg);
const shouldRunLintRepoWideSteps = (args: ReadonlyArray<string>): boolean =>
  !A.some(args, isExplicitTurboAffectedOrScopeArg);

const turboCachePlan = (args: ReadonlyArray<string>) =>
  resolveTurboCachePlan(readTurboCacheEnvironmentSync(), { args, ci: isCiSync() });

const localTurboCacheArgs = (args: ReadonlyArray<string>): ReadonlyArray<string> =>
  turboCachePlanArgs(turboCachePlan(args));

const turboStepLocalEnv: {
  (needsSecretSession: boolean): (env: Record<string, string | undefined> | undefined) => O.Option<boolean>;
  (env: Record<string, string | undefined> | undefined, needsSecretSession: boolean): O.Option<boolean>;
} = dual(
  2,
  (env: Record<string, string | undefined> | undefined, needsSecretSession: boolean): O.Option<boolean> =>
    env === undefined && needsSecretSession ? O.some(true) : O.none()
);

/**
 * Decide whether a Turbo step opts into a remote-cache secret session. Exposed
 * for focused unit tests.
 *
 * **Details**
 *
 * A step that carries its own environment stays outside the remote-cache secret
 * session; such steps are `cache: false` lanes, so they lose no remote hits. The
 * session verdict is a parameter: read from the ambient environment, the opt-in
 * arm would be unreachable on a checkout whose credentials are literal.
 *
 * **Example** (Opt a credential-free step in)
 *
 * ```ts
 * import { turboStepLocalEnvForTesting } from "@beep/repo-cli/test/Quality"
 *
 * console.log(turboStepLocalEnvForTesting(undefined, true))
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const turboStepLocalEnvForTesting = turboStepLocalEnv;

const needsTurboSecretSession = (): boolean => turboCacheEnvironmentNeedsSecretSession(readTurboCacheEnvironmentSync());

const ciFreshTurboArgs = (args: ReadonlyArray<string>): ReadonlyArray<string> =>
  isCiSync() && !A.some(args, isTurboCacheControlArg) ? ["--force", ...args] : args;

const isUnscopedInvocation = (args: ReadonlyArray<string>): boolean => A.isReadonlyArrayEmpty(args);

const isTurboPassthroughDelimiter = (arg: string): boolean => arg === "--";

// Split turbo args at the `--` passthrough delimiter so injected turbo options
// never leak into the child task argv (coverage steps forward Vitest args).
const splitAtTurboPassthrough = (
  args: ReadonlyArray<string>
): readonly [ReadonlyArray<string>, ReadonlyArray<string>] =>
  pipe(
    A.findFirstIndex(args, isTurboPassthroughDelimiter),
    O.match({
      onNone: (): readonly [ReadonlyArray<string>, ReadonlyArray<string>] => [args, A.empty<string>()],
      onSome: (index) => A.splitAt(args, index),
    })
  );

const turboCacheArgsFor = (tasks: ReadonlyArray<string>, args: ReadonlyArray<string>): ReadonlyArray<string> =>
  includesTurboCoverageTask(tasks, args)
    ? localOnlyTurboCacheArgs(localTurboCacheArgs(args))
    : localTurboCacheArgs(args);

const taskAudience = (): AudienceKind => Audience.detect(RuntimeEnv.fromRecord(Bun.env));

const isTurboOutputLogsArg = (arg: string): boolean => arg === "--output-logs" || Str.startsWith("--output-logs=")(arg);

const audienceStepEnv = (audience: AudienceKind): Readonly<Record<string, string>> =>
  AudienceKind.is.agent(audience) ? { AGENT: "1" } : {};

const audienceTurboArgs = (audience: AudienceKind, optionArgs: ReadonlyArray<string>): ReadonlyArray<string> =>
  AudienceKind.is.agent(audience) && !A.some(optionArgs, isTurboOutputLogsArg) ? ["--output-logs=errors-only"] : [];

const turboRunArgs = (
  tasks: ReadonlyArray<string>,
  args: ReadonlyArray<string>,
  audience: AudienceKind
): ReadonlyArray<string> => {
  const [optionArgs, passthroughArgs] = splitAtTurboPassthrough(args);
  const executionArgs = configStringEqualsSync("REGEN_GOLDENS", "1")
    ? ["--force", ...A.filter(optionArgs, (arg) => arg !== "--force" && !Str.startsWith(arg, "--force="))]
    : optionArgs;
  return [
    "turbo",
    "run",
    ...tasks,
    ...turboCacheArgsFor(tasks, args),
    ...audienceTurboArgs(audience, optionArgs),
    ...executionArgs,
    ...passthroughArgs,
  ];
};

const boundedRootTurboArgs = (
  args: ReadonlyArray<string>,
  plan: QualityConcurrencyPlan = localQualityConcurrencyPlan()
): ReadonlyArray<string> => (A.some(args, isTurboConcurrencyArg) ? args : [`--concurrency=${plan.rootTurbo}`, ...args]);

const VITEST_MAX_WORKERS_PLANNED_ENV = "BEEP_VITEST_MAX_WORKERS_PLANNED";

const withHostBudgetEnv = (step: QualityTaskStep, plan: QualityConcurrencyPlan): QualityTaskStep =>
  O.match(plan.vitestMaxWorkers, {
    onNone: () => step,
    onSome: (workers) =>
      QualityTaskStep.make({
        ...step,
        env: { ...step.env, [VITEST_MAX_WORKERS_ENV]: `${workers}`, [VITEST_MAX_WORKERS_PLANNED_ENV]: "1" },
      }),
  });

const includesTurboCoverageTask = (tasks: ReadonlyArray<string>, args: ReadonlyArray<string>): boolean =>
  A.some(tasks, (task) => task === "coverage") || A.some(args, (arg) => arg === "coverage");

const turboCoverageEnv = (
  tasks: ReadonlyArray<string>,
  args: ReadonlyArray<string>
): Record<string, string | undefined> | undefined =>
  includesTurboCoverageTask(tasks, args) ? coverageEnvironment() : undefined;

const collectExistingWorkingTreeChangedFiles = Effect.fn("QualityTasks.collectExistingWorkingTreeChangedFiles")(
  function* (repoRoot: string) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const changedFiles = yield* collectDirtyWorktreeFiles(repoRoot, {
      diffFilter: CHANGED_PATH_DIFF_FILTER,
      pathspecs: A.empty(),
      onProbeFailure: "ignore",
    }).pipe(Effect.orElseSucceed(A.empty<string>));

    return yield* Effect.filter(pipe(changedFiles, A.dedupe, A.sort(Order.String)), (file) =>
      fs.exists(path.join(repoRoot, file)).pipe(Effect.orElseSucceed(thunkFalse))
    );
  }
);

const lintFixChangedStep = (repoRoot: string, files: ReadonlyArray<string>) =>
  QualityTaskStep.make({
    label: "lint:fix:changed",
    command: LOCAL_BIOME_BIN,
    args: insertEndOfOptions(BIOME_FIX_CHANGED_ARGS, files),
    cwd: repoRoot,
  });

const usableSqlConnectionUri = (value: string | undefined): O.Option<string> =>
  pipe(
    O.fromUndefinedOr(value),
    O.filter(Str.isNonEmpty),
    O.filter((uri) => !isUnresolvedSecretReference(uri))
  );

const sqlIntegrationConnectionUriFromEnv = (env: Record<string, string | undefined>): O.Option<string> =>
  usableSqlConnectionUri(env.BEEP_TEST_DATABASE_URL);

const carriedStepProps = (step: QualityTaskStep) => ({
  ...optionalProp("env", O.fromUndefinedOr(step.env)),
  ...optionalProp("flakeQuarantine", O.fromUndefinedOr(step.flakeQuarantine)),
  ...optionalProp("captureTimeoutMillis", O.fromUndefinedOr(step.captureTimeoutMillis)),
});

const withoutUnusableRemoteCache: {
  (needsSecretSession: boolean): (step: QualityTaskStep) => QualityTaskStep;
  (step: QualityTaskStep, needsSecretSession: boolean): QualityTaskStep;
} = dual(
  2,
  (step: QualityTaskStep, needsSecretSession: boolean): QualityTaskStep =>
    needsSecretSession && hasRemoteTurboCacheArgs(step.args)
      ? QualityTaskStep.make({
          label: step.label,
          command: step.command,
          args: localOnlyTurboCacheArgs(step.args),
          cwd: step.cwd,
          ...carriedStepProps(step),
        })
      : step
);

/**
 * Strip an unusable remote cache posture from a step that will not run under
 * `op run`. Exposed for focused unit tests.
 *
 * **Details**
 *
 * A spawn outside `op run` sees the credentials as this process does, as
 * unresolved `op://` references, so it must not carry a remote cache posture. The
 * rewrite is a no-op for arguments that carry none. The session verdict is a
 * parameter so both arms are testable without mutating the environment.
 *
 * **Example** (Degrade an unwrapped step)
 *
 * ```ts
 * import { QualityTaskStep, withoutUnusableRemoteCacheForTesting } from "@beep/repo-cli/test/Quality"
 *
 * const step = QualityTaskStep.make({
 *   label: "check",
 *   command: "bunx",
 *   args: ["turbo", "run", "check", "--cache=local:rw,remote:r"],
 *   cwd: "/repo"
 * })
 * console.log(withoutUnusableRemoteCacheForTesting(step, true).args)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const withoutUnusableRemoteCacheForTesting = withoutUnusableRemoteCache;

/**
 * Wrap a Turbo step in the least-privilege remote-cache secret session.
 *
 * **Details**
 *
 * The wrapper does not load the project environment file. Its explicit child
 * environment retains only the Turbo credential references and ordinary
 * ambient values; spawn sites pair it with `extendEnv: false`.
 *
 * A missing, expired or denied 1Password session degrades the step to a
 * local-only cache instead of failing it.
 *
 * **Example** (Wrap a Turbo check step)
 *
 * ```ts
 * import { QualityTaskStep, turboSecretSessionStepForTesting } from "@beep/repo-cli/test/Quality"
 *
 * const step = QualityTaskStep.make({
 *   label: "check",
 *   command: "bunx",
 *   args: ["turbo", "run", "check"],
 *   cwd: "/repo"
 * })
 * console.log(turboSecretSessionStepForTesting(step, { PATH: "/usr/bin" }).command) // "op"
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const turboSecretSessionStepForTesting = turboSecretSessionStep;

// Who reports the checkout `.env` health warning for a Turbo step that loads the local environment.
// `step` probes and warns before the step, as every route except the bare lint sweep does. `route`
// leaves both to the caller: `runRootLintTask` forks one shared probe as its sweep starts and warns
// once when the sweep ends, so the probe's `op` calls never hold the first stage (perf plan P1).
const TurboEnvironmentHealthReport = LiteralKit(["step", "route"]);
type TurboEnvironmentHealthReport = typeof TurboEnvironmentHealthReport.Type;

const warnTurboEnvironmentHealth = flow(
  renderTurboEnvironmentHealthWarnings,
  O.match({ onNone: () => Effect.void, onSome: Console.warn })
);

const loadsLocalEnvironment = (step: QualityTaskStep): boolean => step.useLocalEnv === true;

const withTurboSecretSession = Effect.fn("QualityTasks.withTurboSecretSession")(function* (
  step: QualityTaskStep,
  environmentHealth: TurboEnvironmentHealthReport = TurboEnvironmentHealthReport.Enum.step
) {
  yield* assertCacheRuntimeKeyUnspecified(step.command, step.args, Bun.env, step.env ?? {}).pipe(
    QualityTaskConfigurationError.mapError("Rejected a caller-provided cache runtime identity.")
  );
  if (!loadsLocalEnvironment(step)) {
    return withoutUnusableRemoteCache(step, needsTurboSecretSession());
  }

  if (TurboEnvironmentHealthReport.is.step(environmentHealth)) {
    yield* Effect.flatMap(turboEnvironmentHealthWarnings(step.cwd, Bun.env), warnTurboEnvironmentHealth);
  }

  const canUseSecretSession = yield* canUseTurboCacheSecretSession(step.cwd, Bun.env);
  if (!canUseSecretSession) {
    return withoutUnusableRemoteCache(step, needsTurboSecretSession());
  }

  return turboSecretSessionStep(step, Bun.env);
});

const runStep = Effect.fn("QualityTasks.runStep")(function* (step: QualityTaskStep) {
  const resolved = yield* withTurboSecretSession(step);
  const envOverrides = yield* turboEnvOverrides(resolved.command, resolved.args, Bun.env);
  const runtime = cacheRuntimeStep(resolved);
  yield* Console.log(`[beep-cli] ${resolved.label}: ${commandText(resolved.command, resolved.args)}`);
  const exitCode = yield* runToExit({
    command: runtime.command,
    args: runtime.args,
    cwd: resolved.cwd,
    env: {
      ...envOverrides,
      ...(resolved.env ?? {}),
    },
    extendEnv: turboEnvExtendsAmbient(resolved.command, resolved.args),
    stdin: "inherit",
    stdio: "inherit",
  }).pipe(QualityTaskConfigurationError.mapError(`Failed to spawn ${commandText(resolved.command, resolved.args)}`));

  if (exitCode !== 0) {
    return yield* QualityTaskFailed.new(exitCode, resolved.label, commandText(resolved.command, resolved.args));
  }
});

const renderFailureSummary = (label: string, failures: ReadonlyArray<QualityTaskFailed>): string =>
  A.join(
    [
      `[beep-cli] ${label}: failed ${A.length(failures)} step(s)`,
      ...A.map(
        failures,
        (failure) =>
          `[beep-cli]   ${failure.label}: exit ${failure.exitCode}\n[beep-cli]     command: ${failure.command}`
      ),
    ],
    "\n"
  );

const failQualityTaskGroup = Effect.fn("QualityTasks.failQualityTaskGroup")(function* (
  label: string,
  failures: ReadonlyArray<QualityTaskFailed>
) {
  const firstFailure = A.head(failures);
  if (O.isSome(firstFailure)) {
    yield* Console.error(renderFailureSummary(label, failures));
    return yield* QualityTaskGroupFailed.new(failures, label, firstFailure.value.exitCode);
  }
});

const failQualityTaskFailures = Effect.fn("QualityTasks.failQualityTaskFailures")(function* (
  label: string,
  failures: ReadonlyArray<QualityTaskFailed>
) {
  yield* failQualityTaskGroup(label, failures);
});

type QuarantineStepAttempt = {
  readonly exitCode: number;
  readonly output: string;
  readonly truncated: boolean;
  readonly label: string;
  readonly command: string;
};

type QuarantineStandaloneRun = {
  readonly taskId: string;
  readonly packageName: string;
  readonly task: string;
  readonly standaloneCommand: string;
  readonly detectedAt: string;
  readonly standaloneDurationMs: number;
};

type QuarantineWave = {
  readonly tasks: ReadonlyArray<FlakeQuarantineTask>;
  readonly detectedAt: string;
};

const runStepCapturedForQuarantine = (
  step: QualityTaskStep
): Effect.Effect<QuarantineStepAttempt, QualityTaskConfigurationError, QualityTaskEnvironment> =>
  runStepCaptured(step, flakeQuarantineOutputBound, true);

const runStepBuffered = Effect.fn("QualityTasks.runStepBuffered")(function* (
  step: QualityTaskStep
): Effect.fn.Return<O.Option<QualityTaskFailed>, QualityTaskConfigurationError, QualityTaskEnvironment> {
  const attempt = yield* runStepCaptured(step, repoRunOutputBound, false);
  if (attempt.exitCode !== 0 || Str.isNonEmpty(Str.trim(attempt.output))) {
    yield* Console.log(`[beep-cli] ${attempt.label} output:\n${attempt.output}`);
  }
  return attempt.exitCode === 0
    ? O.none()
    : O.some(QualityTaskFailed.new(attempt.exitCode, attempt.label, attempt.command));
});

const runStepCaptured = Effect.fn("QualityTasks.runStepCaptured")(function* (
  step: QualityTaskStep,
  bound: OutputBound,
  tee: boolean
): Effect.fn.Return<QuarantineStepAttempt, QualityTaskConfigurationError, QualityTaskEnvironment> {
  const resolved = yield* withTurboSecretSession(step);
  const envOverrides = yield* turboEnvOverrides(resolved.command, resolved.args, Bun.env);
  const runtime = cacheRuntimeStep(resolved);
  const command = commandText(resolved.command, resolved.args);
  yield* Console.log(`[beep-cli] ${resolved.label}: ${command}`);
  const result = yield* runCaptured({
    command: runtime.command,
    args: runtime.args,
    cwd: resolved.cwd,
    env: {
      ...envOverrides,
      ...(resolved.env ?? {}),
    },
    extendEnv: turboEnvExtendsAmbient(resolved.command, resolved.args),
    source: "all",
    bound,
    tee,
  }).pipe(
    Effect.catchTag("CaptureCommandTimedOutError", (error) => error.pipe(capturedTimeoutResult, Effect.succeed)),
    QualityTaskConfigurationError.mapError(`Failed to spawn ${command}`)
  );

  return {
    exitCode: result.exitCode,
    output: result.output,
    truncated: result.truncated,
    label: resolved.label,
    command,
  };
});

const CHECK_GATE_LOG = ".beep/gates/check/report.log";

const checkGateLogText = (owner: WorkspaceTaskOwner) =>
  Effect.flatMap(Path.Path, (path) =>
    Effect.flatMap(FileSystem.FileSystem, (fs) =>
      fs.readFileString(path.join(owner.packageDir, CHECK_GATE_LOG)).pipe(
        Effect.map(
          flow(
            Str.split(/\r?\n/u),
            A.map((line) => `${owner.packageName}:check: ${line}`),
            A.join("\n")
          )
        ),
        Effect.orElseSucceed(() => "")
      )
    )
  );

const withCheckGateLogs = Effect.fn("QualityTasks.withCheckGateLogs")(function* (repoRoot: string, output: string) {
  const failedChecks = A.filter(failedTurboTasks(output), (task) => task.task === "check");
  if (A.isReadonlyArrayEmpty(failedChecks)) return output;
  const owners = yield* workspaceTaskOwners(repoRoot).pipe(Effect.orElseSucceed(A.empty<WorkspaceTaskOwner>));
  const logs = yield* Effect.forEach(
    A.filter(owners, (owner) => A.some(failedChecks, (task) => task.packageName === owner.packageName)),
    checkGateLogText,
    { concurrency: 1 }
  );
  return A.join([output, ...logs], "\n");
});

/**
 * Join the raw logs of a lane's failed `check` tasks to its output, as the
 * flake detector reads it. Exposed for focused unit tests.
 *
 * **Details**
 *
 * A package `check` gate shows its console through Turbo and writes the
 * compiler's lines to the package's raw log. The no-location TS2589 signature is
 * read from those lines, so each failed `check` task's log joins the lane output,
 * every line prefixed as Turbo prefixes task output. Without a readable workspace
 * the output is scanned as it is.
 *
 * **Example** (Leave a green lane alone)
 *
 * ```ts
 * import { withCheckGateLogsForTesting } from "@beep/repo-cli/commands/Quality/Tasks"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(withCheckGateLogsForTesting("/repo", "Tasks: 1 successful"))) // true
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const withCheckGateLogsForTesting = withCheckGateLogs;

const selectFlakeQuarantineWave = Effect.fn("QualityTasks.selectFlakeQuarantineWave")(function* (
  step: QualityTaskStep,
  attempt: QuarantineStepAttempt,
  standaloneRuns: ReadonlyArray<QuarantineStandaloneRun>
) {
  if (attempt.truncated) {
    yield* Console.log(`[flake-quarantine] ${step.label}: captured output truncated; keeping failure hard`);
    return O.none<QuarantineWave>();
  }

  const scanned = yield* withCheckGateLogs(step.cwd, attempt.output);
  const detected = detectNoLocationTs2589Flake(scanned);
  if (O.isNone(detected)) {
    yield* Console.log(
      `[flake-quarantine] ${step.label}: failure does not match the no-location TS2589 flake signature; keeping failure hard`
    );
    return O.none<QuarantineWave>();
  }

  const recordedTaskIds = A.map(standaloneRuns, (run) => run.taskId);
  const repeatedTaskIds = pipe(
    detected.value,
    A.filter((task) => A.contains(recordedTaskIds, task.taskId)),
    A.map((task) => task.taskId)
  );
  if (A.isReadonlyArrayNonEmpty(repeatedTaskIds)) {
    yield* Console.log(
      `[flake-quarantine] ${step.label}: lane rerun repeated the flake for ${A.join(repeatedTaskIds, ", ")}; keeping failure hard`
    );
    return O.none<QuarantineWave>();
  }

  if (A.length(detected.value) > MAX_QUARANTINED_TASKS_PER_LANE - A.length(standaloneRuns)) {
    yield* Console.log(
      `[flake-quarantine] ${step.label}: cumulative task cap ${MAX_QUARANTINED_TASKS_PER_LANE} exceeded; keeping failure hard`
    );
    return O.none<QuarantineWave>();
  }

  const detectedAt = yield* DateTime.now.pipe(Effect.map(DateTime.formatIso));
  yield* Console.log(
    `[flake-quarantine] ${step.label}: no-location TS2589 flake signature detected for ${A.join(
      A.map(detected.value, (task) => task.taskId),
      ", "
    )}; rerunning standalone once`
  );
  return O.some<QuarantineWave>({ tasks: detected.value, detectedAt });
});

const runStandaloneQuarantineWave = Effect.fn("QualityTasks.runStandaloneQuarantineWave")(function* (
  step: QualityTaskStep,
  wave: QuarantineWave
) {
  const runs: Array<QuarantineStandaloneRun> = [];
  for (const task of wave.tasks) {
    const [elapsed, rerun] = yield* runStepCapturedForQuarantine(standaloneQuarantineRerunStep(step, task)).pipe(
      Effect.timed
    );
    if (rerun.exitCode !== 0) {
      yield* Console.log(
        `[flake-quarantine] ${step.label}: standalone rerun for ${task.taskId} failed with exit ${rerun.exitCode}; keeping failure hard`
      );
      return O.none<ReadonlyArray<QuarantineStandaloneRun>>();
    }
    runs.push({
      taskId: task.taskId,
      packageName: task.packageName,
      task: task.task,
      standaloneCommand: rerun.command,
      detectedAt: wave.detectedAt,
      standaloneDurationMs: Duration.toMillis(elapsed),
    });
  }
  return O.some<ReadonlyArray<QuarantineStandaloneRun>>(runs);
});

const quarantineIncidents = (
  policy: NonNullable<QualityTaskStep["flakeQuarantine"]>,
  laneLabel: string,
  laneRerunDurationMs: number,
  runs: ReadonlyArray<QuarantineStandaloneRun>
): ReadonlyArray<FlakeQuarantineIncident> =>
  A.map(runs, (run) =>
    FlakeQuarantineIncident.make({
      policy,
      laneLabel,
      taskId: run.taskId,
      packageName: run.packageName,
      task: run.task,
      standaloneCommand: run.standaloneCommand,
      detectedAt: run.detectedAt,
      standaloneDurationMs: run.standaloneDurationMs,
      laneRerunDurationMs,
    })
  );

const runFlakeQuarantineWaves = Effect.fn("QualityTasks.runFlakeQuarantineWaves")(function* (
  step: QualityTaskStep,
  attempt: QuarantineStepAttempt,
  policy: NonNullable<QualityTaskStep["flakeQuarantine"]>
) {
  const standaloneRuns: Array<QuarantineStandaloneRun> = [];
  let currentAttempt = attempt;

  while (true) {
    const wave = yield* selectFlakeQuarantineWave(step, currentAttempt, standaloneRuns);
    if (O.isNone(wave)) return A.empty<FlakeQuarantineIncident>();

    const waveRuns = yield* runStandaloneQuarantineWave(step, wave.value);
    if (O.isNone(waveRuns)) return A.empty<FlakeQuarantineIncident>();
    standaloneRuns.push(...waveRuns.value);

    const [laneElapsed, laneRerun] = yield* runStepCapturedForQuarantine(laneQuarantineRerunStep(step)).pipe(
      Effect.timed
    );
    if (laneRerun.exitCode !== 0) {
      yield* Console.log(
        `[flake-quarantine] ${step.label}: lane rerun failed with exit ${laneRerun.exitCode}; checking for another quarantinable task`
      );
      currentAttempt = laneRerun;
      continue;
    }

    const laneRerunDurationMs = Duration.toMillis(laneElapsed);
    yield* Console.log(
      `[flake-quarantine] ${step.label}: quarantined ${A.length(standaloneRuns)} environment-only TS2589 flake incident(s); lane rerun green`
    );
    return quarantineIncidents(policy, step.label, laneRerunDurationMs, standaloneRuns);
  }
});

const attemptFlakeQuarantine = Effect.fn("QualityTasks.attemptFlakeQuarantine")(function* (
  step: QualityTaskStep,
  attempt: QuarantineStepAttempt
): Effect.fn.Return<ReadonlyArray<FlakeQuarantineIncident>, QualityTaskConfigurationError, QualityTaskEnvironment> {
  const policy = step.flakeQuarantine;
  if (policy === undefined) {
    return A.empty();
  }
  return yield* runFlakeQuarantineWaves(step, attempt, policy);
});

const quarantineArtifactCwd = (steps: ReadonlyArray<QualityTaskStep>): O.Option<string> =>
  pipe(
    A.findFirst(steps, (step) => step.flakeQuarantine !== undefined),
    O.filter(() => !isCiSync()),
    O.map((step) => step.cwd)
  );

const removeStaleFlakeQuarantineArtifact = Effect.fn("QualityTasks.removeStaleFlakeQuarantineArtifact")(function* (
  cwd: string
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fs.remove(path.join(cwd, FLAKE_QUARANTINE_ARTIFACT_RELATIVE_PATH)).pipe(Effect.ignore);
});

const writeFlakeQuarantineArtifact = Effect.fn("QualityTasks.writeFlakeQuarantineArtifact")(function* (
  cwd: string,
  incidents: ReadonlyArray<FlakeQuarantineIncident>
) {
  if (A.isReadonlyArrayEmpty(incidents)) {
    return;
  }
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const artifactPath = path.join(cwd, FLAKE_QUARANTINE_ARTIFACT_RELATIVE_PATH);
  yield* fs.makeDirectory(path.dirname(artifactPath), { recursive: true }).pipe(Effect.ignore);
  yield* FlakeQuarantineArtifactJson.encode(
    FlakeQuarantineArtifact.make({ schemaVersion: "yeet-flake-quarantine/v1", incidents })
  ).pipe(
    Effect.flatMap((text) => fs.writeFileString(artifactPath, `${text}\n`)),
    Effect.tap(() => Console.log(`[flake-quarantine] recorded ${A.length(incidents)} incident(s) at ${artifactPath}`)),
    Effect.catch((error) =>
      Console.error(`[flake-quarantine] failed to write ${artifactPath}: ${Inspectable.toStringUnknown(error)}`)
    )
  );
});

const runStepWithQuarantine = Effect.fn("QualityTasks.runStepWithQuarantine")(function* (
  step: QualityTaskStep,
  incidents: Ref.Ref<ReadonlyArray<FlakeQuarantineIncident>>
): Effect.fn.Return<O.Option<QualityTaskFailed>, QualityTaskConfigurationError, QualityTaskEnvironment> {
  if (step.flakeQuarantine === undefined || isCiSync()) {
    return yield* runStep(step).pipe(
      Effect.as(O.none<QualityTaskFailed>()),
      Effect.catchTag("QualityTaskFailed", (failure) => Effect.succeedSome(failure))
    );
  }

  const attempt = yield* runStepCapturedForQuarantine(step);
  if (attempt.exitCode === 0) {
    return O.none();
  }

  const quarantined = yield* attemptFlakeQuarantine(step, attempt);
  if (A.isReadonlyArrayEmpty(quarantined)) {
    return O.some(QualityTaskFailed.new(attempt.exitCode, attempt.label, attempt.command));
  }
  yield* Ref.update(incidents, A.appendAll(quarantined));
  return O.none();
});

interface StreamingStepOutcome {
  readonly durationMs: number;
  readonly endedAt: string;
  readonly failure: O.Option<QualityTaskFailed>;
  readonly startedAt: string;
  readonly step: QualityTaskStep;
}

type StreamingOutcomeObserver = (
  outcome: StreamingStepOutcome,
  index: number
) => Effect.Effect<void, QualityTaskConfigurationError, Digest.Digest | FileSystem.FileSystem | Path.Path>;

const ignoreStreamingOutcome: StreamingOutcomeObserver = () => Effect.void;

const argAt = (step: QualityTaskStep, index: number, expected: string): boolean =>
  O.contains(A.get(step.args, index), expected);

const isDirectTurboSummarizeStep = (step: QualityTaskStep): boolean =>
  step.command === "bunx" && argAt(step, 0, "turbo") && argAt(step, 1, "run") && A.contains(step.args, "--summarize");

const isWrapperLaneStep = (step: QualityTaskStep): boolean =>
  step.command === "bun" &&
  argAt(step, 0, "run") &&
  argAt(step, 1, "beep") &&
  argAt(step, 2, "ci") &&
  argAt(step, 3, "lane");

const directTurboTaskNames = (step: QualityTaskStep): O.Option<ReadonlyArray<string>> =>
  isDirectTurboSummarizeStep(step)
    ? O.some(pipe(A.drop(step.args, 2), A.takeWhile(P.not(Str.startsWith("-")))))
    : O.none();

const turboLaneLedgerPath = (): O.Option<string> => O.fromUndefinedOr(Bun.env[TURBO_LANE_LEDGER_ENV]);

const turboLaneLedgerDirectory = (path: Path.Path, cwd: string): string =>
  path.join(cwd, ".beep", "quality", "lane-ledgers");

const withTurboLaneLedger = Effect.fn("QualityTasks.withTurboLaneLedger")(function* (step: QualityTaskStep) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = turboLaneLedgerDirectory(path, step.cwd);
  yield* fs.makeDirectory(root, { recursive: true });
  const directory = yield* fs.makeTempDirectory({ directory: root, prefix: "lane-" });
  return QualityTaskStep.make({
    ...step,
    env: { ...step.env, [TURBO_LANE_LEDGER_ENV]: path.join(directory, "ledger.jsonl") },
  });
});

const removeTurboLaneLedger = Effect.fn("QualityTasks.removeTurboLaneLedger")(function* (ledgerPath: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fs.remove(path.dirname(ledgerPath), { recursive: true }).pipe(Effect.ignore);
});

const recordTurboLaneLedgerRow = Effect.fn("QualityTasks.recordTurboLaneLedgerRow")(function* (
  ledger: O.Option<string>,
  outcome: Pick<StreamingStepOutcome, "startedAt" | "step">
) {
  const tasks = directTurboTaskNames(outcome.step);
  if (O.isNone(ledger) || O.isNone(tasks)) {
    return O.none<boolean>();
  }
  const digest = yield* readTurboLaneDigest(outcome.step.cwd, outcome.startedAt, tasks.value).pipe(
    Effect.orElseSucceed(O.none<TurboLaneDigest>)
  );
  return yield* O.match(digest, {
    onNone: () => Effect.succeedSome(false),
    onSome: (declared) =>
      appendTurboLaneLedger(ledger.value, declared).pipe(
        Effect.as(O.some(true)),
        Effect.orElseSucceed(() => O.some(false))
      ),
  });
});

const closeTurboLaneLedgerIfNamed = (ledger: O.Option<string>, attempted: number) =>
  O.match(ledger, {
    onNone: () => Effect.void,
    onSome: (ledgerPath) => closeTurboLaneLedger(ledgerPath, attempted).pipe(Effect.ignore),
  });

const openTurboLaneLedgerGroup = Effect.fn("QualityTasks.openTurboLaneLedgerGroup")(function* () {
  const ledger = turboLaneLedgerPath();
  const attempts = yield* Ref.make(0);
  return {
    declare: (outcome: Pick<StreamingStepOutcome, "startedAt" | "step">) =>
      recordTurboLaneLedgerRow(ledger, outcome).pipe(
        Effect.flatMap(
          O.match({
            onNone: () => Effect.void,
            onSome: () => Ref.update(attempts, (attempted) => attempted + 1),
          })
        )
      ),
    close: Effect.flatMap(Ref.get(attempts), (attempted) => closeTurboLaneLedgerIfNamed(ledger, attempted)),
  };
});

type TurboLaneLedgerGroup = Effect.Success<ReturnType<typeof openTurboLaneLedgerGroup>>;

const collectStreamingStepOutcomes = Effect.fn("QualityTasks.collectStreamingStepOutcomes")(function* (
  label: string,
  steps: ReadonlyArray<QualityTaskStep>,
  concurrency = 1,
  onOutcome: StreamingOutcomeObserver = ignoreStreamingOutcome,
  buffered = false
) {
  if (A.isReadonlyArrayEmpty(steps)) {
    return A.empty<StreamingStepOutcome>();
  }

  const ledger = yield* openTurboLaneLedgerGroup();
  yield* Console.log(`[beep-cli] ${label}: running ${A.length(steps)} streaming step(s)`);
  const incidents = yield* Ref.make<ReadonlyArray<FlakeQuarantineIncident>>(A.empty());
  const artifactCwd = quarantineArtifactCwd(steps);
  yield* O.match(artifactCwd, {
    onNone: () => Effect.void,
    onSome: removeStaleFlakeQuarantineArtifact,
  });
  const outcomes = yield* Effect.forEach(
    steps,
    Effect.fnUntraced(function* (step, index) {
      const startedAt = yield* DateTime.now.pipe(Effect.map(DateTime.formatIso));
      const attempt = buffered === true ? runStepBuffered(step) : runStepWithQuarantine(step, incidents);
      const [elapsed, failure] = yield* Effect.timed(attempt);
      const endedAt = yield* DateTime.now.pipe(Effect.map(DateTime.formatIso));
      const durationMs = Duration.toMillis(elapsed);
      yield* Console.log(`[beep-cli] ${step.label}: ${O.isNone(failure) ? "ok" : "failed"} in ${durationMs}ms`);
      const outcome = { durationMs, endedAt, failure, startedAt, step };
      yield* onOutcome(outcome, index);
      yield* ledger.declare(outcome);
      return outcome;
    }),
    { concurrency }
  );
  yield* ledger.close;
  yield* O.match(artifactCwd, {
    onNone: () => Effect.void,
    onSome: (cwd) =>
      Effect.flatMap(Ref.get(incidents), (recorded) =>
        writeFlakeQuarantineArtifact(cwd, recorded).pipe(Effect.andThen(recordQuarantineHistory(cwd, recorded)))
      ),
  });

  return outcomes;
});

const collectStreamingStepFailures = Effect.fn("QualityTasks.collectStreamingStepFailures")(function* (
  label: string,
  steps: ReadonlyArray<QualityTaskStep>,
  concurrency = 1,
  buffered = false
) {
  const collectStreamingStepOutcomes2 = yield* collectStreamingStepOutcomes(
    label,
    steps,
    concurrency,
    ignoreStreamingOutcome,
    buffered
  );
  return pipe(
    collectStreamingStepOutcomes2,
    A.map((outcome) => outcome.failure),
    A.getSomes
  );
});

/**
 * Named wrapper-lane input paired with an executor-provided digest when one exists.
 *
 * **Example** (Name a lane without a digest)
 *
 * ```ts
 * import type { QualityTaskLaneInput } from "@beep/repo-cli/commands/Quality/Tasks"
 * import { QualityTaskStep } from "@beep/repo-cli/commands/Quality"
 * import * as O from "effect/Option"
 *
 * const input: QualityTaskLaneInput = [
 *   "check",
 *   QualityTaskStep.make({ label: "check", command: "bun", args: ["run", "check"], cwd: "." }),
 *   O.none()
 * ]
 * console.log(input[0]) // "check"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type QualityTaskLaneInput = readonly [
  id: string,
  step: QualityTaskStep,
  inputDigest: O.Option<string>,
  redSchedulingDecision?: GateRedSchedulingDecision,
];

type LaneInputResolution = {
  readonly inputDigest: O.Option<string>;
  readonly inputPackages: ReadonlyArray<string>;
  readonly inputsCacheable: boolean;
};

const qualityTaskLaneRunFromOutcome = (
  id: string,
  inputs: LaneInputResolution,
  outcome: StreamingStepOutcome,
  redSchedulingDecision: O.Option<GateRedSchedulingDecision> = O.none()
): QualityTaskLaneRun =>
  QualityTaskLaneRun.make({
    id,
    label: outcome.step.label,
    status: O.isSome(outcome.failure) ? "failed" : "passed",
    startedAt: O.some(outcome.startedAt),
    endedAt: O.some(outcome.endedAt),
    durationMs: O.some(outcome.durationMs),
    exitCode: O.some(
      pipe(
        outcome.failure,
        O.map((failure) => failure.exitCode),
        O.getOrElse(() => 0)
      )
    ),
    inputDigest: inputs.inputDigest,
    inputPackages: inputs.inputPackages,
    inputsCacheable: inputs.inputsCacheable,
    redSchedulingDecision: O.isSome(outcome.failure) ? redSchedulingDecision : O.none(),
    commandText: O.some(commandText(outcome.step.command, outcome.step.args)),
  });

const skippedQualityTaskLaneRun = (lane: GithubCheckLaneWaveSpec["lanes"][number]): QualityTaskLaneRun =>
  QualityTaskLaneRun.make({
    id: lane.id,
    label: lane.step.label,
    status: "not-run-early-stop",
    inputDigest: O.none(),
    commandText: O.some(commandText(lane.step.command, lane.step.args)),
  });

const appendSkippedQualityTaskLaneRun = Effect.fn("QualityTasks.appendSkippedLaneRun")(function* (
  lane: GithubCheckLaneWaveSpec["lanes"][number]
) {
  const laneRun = skippedQualityTaskLaneRun(lane);
  yield* appendQualityTaskLaneRun(laneRun);
  return laneRun;
});

const stopAfterRed = (): GateRedSchedulingDecision => GateRedSchedulingDecision.Enum["stop-after-red"];
const continueAfterImpreciseRed = (): GateRedSchedulingDecision =>
  GateRedSchedulingDecision.Enum["continue-after-imprecise-red"];

/**
 * Decide whether a red lane stops the local proof wave.
 *
 * **Details**
 *
 * An unseeded lane and a lane whose seed row is `precise` stop scheduling
 * after a red; only an explicitly `imprecise` lane lets the wave continue.
 *
 * **Example** (Stop after an unseeded red)
 *
 * ```ts
 * import { redSchedulingDecision } from "@beep/repo-cli/test/Quality"
 * import * as O from "effect/Option"
 *
 * console.log(redSchedulingDecision(O.none())) // "stop-after-red"
 * ```
 *
 * @param estimate - The lane's gate-order seed row, when the seed covers it.
 * @returns The scheduling decision applied when the lane turns red.
 * @category policies
 * @since 0.0.0
 */
export const redSchedulingDecision = (
  estimate: GithubCheckLaneWaveSpec["lanes"][number]["orderEstimate"]
): GateRedSchedulingDecision =>
  O.match(estimate, {
    onNone: stopAfterRed,
    onSome: (value) =>
      GatePrecisionClass.match(value.precision, {
        precise: stopAfterRed,
        imprecise: continueAfterImpreciseRed,
      }),
  });

type QualityTaskLaneRunObserver = (
  laneRun: QualityTaskLaneRun
) => Effect.Effect<void, QualityTaskConfigurationError, Digest.Digest | FileSystem.FileSystem | Path.Path>;

const ignoreQualityTaskLaneRun: QualityTaskLaneRunObserver = () => Effect.void;

const digestValue = (digest: TurboLaneDigest): string => digest.digest;

const unscopedLaneInputs = (inputDigest: O.Option<string>): LaneInputResolution => ({
  inputDigest,
  inputPackages: A.empty<string>(),
  inputsCacheable: false,
});

const laneInputsFromTurboDigest = (digest: O.Option<TurboLaneDigest>): LaneInputResolution => ({
  inputDigest: O.map(digest, digestValue),
  inputPackages: O.match(digest, { onNone: A.empty<string>, onSome: turboLaneDigestPackages }),
  inputsCacheable: O.exists(digest, turboLaneDigestCacheable),
});

const readLaneInputs = <Failure, Requirements>(
  read: Effect.Effect<O.Option<TurboLaneDigest>, Failure, Requirements>
): Effect.Effect<LaneInputResolution, never, Requirements> =>
  read.pipe(
    Effect.map(laneInputsFromTurboDigest),
    Effect.orElseSucceed(() => unscopedLaneInputs(O.none()))
  );

const resolveLaneInputDigestSource = Effect.fn("QualityTasks.resolveLaneInputDigestSource")(function* (
  outcome: StreamingStepOutcome,
  declared: O.Option<string>,
  ledger: O.Option<string>
) {
  if (O.isSome(declared)) {
    return unscopedLaneInputs(declared);
  }
  if (isWrapperLaneStep(outcome.step)) {
    return yield* O.match(ledger, {
      onNone: () => O.none().pipe(unscopedLaneInputs, Effect.succeed),
      onSome: (ledgerPath) => readLaneInputs(readTurboLaneLedger(ledgerPath)),
    });
  }
  return yield* O.match(directTurboTaskNames(outcome.step), {
    onNone: () => O.none().pipe(unscopedLaneInputs, Effect.succeed),
    onSome: (tasks) => readLaneInputs(readTurboLaneDigest(outcome.step.cwd, outcome.startedAt, tasks)),
  });
});

const resolveLaneInputDigest = Effect.fn("QualityTasks.resolveLaneInputDigest")(function* (
  outcome: StreamingStepOutcome,
  declared: O.Option<string>
) {
  const ledger = isWrapperLaneStep(outcome.step)
    ? O.fromUndefinedOr(outcome.step.env?.[TURBO_LANE_LEDGER_ENV])
    : O.none<string>();
  return yield* resolveLaneInputDigestSource(outcome, declared, ledger).pipe(
    Effect.ensuring(O.match(ledger, { onNone: () => Effect.void, onSome: removeTurboLaneLedger }))
  );
});

const laneStepsWithLedgers = Effect.fn("QualityTasks.laneStepsWithLedgers")(function* (
  lanes: ReadonlyArray<QualityTaskLaneInput>
) {
  return yield* Effect.forEach(
    lanes,
    ([, step]) => (isWrapperLaneStep(step) ? withTurboLaneLedger(step) : Effect.succeed(step)),
    { concurrency: 1 }
  ).pipe(QualityTaskConfigurationError.mapError("Failed to prepare a wrapper lane ledger"));
});

const collectQualityTaskLaneRuns = Effect.fn("QualityTasks.collectQualityTaskLaneRuns")(function* (
  label: string,
  lanes: ReadonlyArray<QualityTaskLaneInput>,
  concurrency = 1,
  onLaneRun: QualityTaskLaneRunObserver = appendQualityTaskLaneRun
) {
  const resolved = MutableHashMap.empty<number, LaneInputResolution>();
  const steps = yield* laneStepsWithLedgers(lanes);
  const outcomes = yield* collectStreamingStepOutcomes(label, steps, concurrency, (outcome, index) =>
    pipe(
      A.get(lanes, index),
      O.match({
        onNone: () => Effect.void,
        onSome: ([id, , inputDigest, decision]) =>
          resolveLaneInputDigest(outcome, inputDigest).pipe(
            Effect.flatMap((inputs) => {
              MutableHashMap.set(resolved, index, inputs);
              return onLaneRun(qualityTaskLaneRunFromOutcome(id, inputs, outcome, O.fromUndefinedOr(decision)));
            })
          ),
      })
    )
  );
  return {
    report: QualityTaskLaneRunReport.make({
      schemaVersion: "quality-task-lane-run/v1",
      lanes: A.map(A.zip(lanes, outcomes), ([[id, , inputDigest, decision], outcome], index) =>
        qualityTaskLaneRunFromOutcome(
          id,
          O.getOrElse(MutableHashMap.get(resolved, index), () => unscopedLaneInputs(inputDigest)),
          outcome,
          O.fromUndefinedOr(decision)
        )
      ),
    }),
    failures: pipe(
      outcomes,
      A.map((outcome) => outcome.failure),
      A.getSomes
    ),
  };
});

type GithubCheckWaveLane = GithubCheckLaneWaveSpec["lanes"][number];

const reportOnlySelectionEnabled = () =>
  pipe(
    configStringOptionSync("BEEP_QUALITY_REPORT_ONLY_SKIP"),
    O.map((value) => value === "1"),
    O.getOrElse(() => true)
  );

const reportOnlySkipReason = "clean docs-only diff; source-only lane inputs unchanged";

const reportFilesAreOrdinary = Effect.fn("QualityTasks.reportFilesAreOrdinary")(function* (
  repoRoot: string,
  paths: ReadonlyArray<string>,
  before: ReadonlyArray<LsTreeEntry>,
  after: ReadonlyArray<LsTreeEntry>
) {
  if (
    A.length(after) !== A.length(paths) ||
    !A.every([...before, ...after], (entry) => entry.mode === "100644" && entry.type === "blob")
  )
    return false;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return yield* Effect.forEach(paths, (relative) => fs.lstat(path.join(repoRoot, relative)), { concurrency: 1 }).pipe(
    Effect.map(A.every((info) => info.type === "File" && (info.mode & 0o111) === 0))
  );
});

// Query names only, never ignored contents. Metadata is checked before a
// docgen configuration can redirect discovery, and symlink files are refused.
const ordinaryTrackedScannerInputs = Effect.fn("QualityTasks.ordinaryTrackedScannerInputs")(function* (
  root: string,
  files: ReadonlyArray<string>,
  git: GitShape,
  changedPaths: ReadonlyArray<string>
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const absolute = A.dedupe(A.map(files, (file) => path.resolve(root, file)));
  // Preserve lexical ancestors: a regular leaf beneath a linked directory is
  // still mutable independently of the committed tree. Never resolve targets.
  if (
    A.some(absolute, (file) => {
      const relative = path.relative(root, file);
      return path.isAbsolute(relative) || Str.startsWith("..")(relative);
    })
  )
    return false;
  if (
    A.some(absolute, (file) =>
      A.some(changedPaths, (changed) => {
        const candidate = path.resolve(root, changed);
        return candidate === file || Str.startsWith(`${file}${path.sep}`)(candidate);
      })
    )
  )
    return false;
  const ancestors = A.dedupe(
    A.flatMap(absolute, (file) => {
      const relative = path.relative(root, file);
      const segments = Str.split(relative, path.sep);
      return A.map(segments, (_, index) => path.join(root, ...A.take(segments, index + 1)));
    })
  );
  const info = yield* Effect.forEach(ancestors, fs.lstat, { concurrency: 16 });
  const ignored = yield* git.checkIgnore(root, absolute);
  return (
    A.isReadonlyArrayEmpty(ignored) && A.every(info, (entry) => entry.type === "File" || entry.type === "Directory")
  );
});

const reportOnlyScannerInputsTracked = Effect.fn("QualityTasks.reportOnlyScannerInputsTracked")(
  function* (root: string, git: GitShape, changedPaths: ReadonlyArray<string>) {
    const fs = yield* FsUtils;
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const options = GlobOptions.make({ cwd: root, absolute: true, ignore: ["**/node_modules/**"] });
    // JSDoc inventory follows source-directory links. Preserve lexical names
    // to refuse linked ancestors before reading any source or configuration.
    const projectOptions = GlobOptions.make({ ...options, dot: true, followSymlinks: true, onStatError: "fail" });
    // Read only configuration locations the selected consumers actually use.
    // Local docs/build outputs may contain other ignored JSON files.
    const rootMetadata = yield* fs.globFiles(
      [
        "package.json",
        "docgen.json",
        "tsdoc.json",
        "tsconfig*.{json,jsonc}",
        "pnpm-workspace.yaml",
        defaultJSDocTotalsBaselinePath,
      ],
      projectOptions
    );
    if (!(yield* ordinaryTrackedScannerInputs(root, rootMetadata, git, changedPaths))) return false;
    const patterns = yield* WorkspacePatterns.read(root);
    const globs = yield* GlobSet.compile(WorkspacePatterns.forMatching(patterns));
    const workspaces = yield* enumerate(root, globs, { containWithinRoot: true, skipMissingBaseDirs: true });
    const directories = [root, ...A.map(workspaces, (workspace) => workspace.path)];
    const metadata = yield* Effect.forEach(
      directories,
      (directory) =>
        fs.globFiles(
          ["package.json", "docgen.json", "tsdoc.json", "tsconfig*.{json,jsonc}"],
          GlobOptions.make({ ...projectOptions, cwd: directory })
        ),
      { concurrency: 4 }
    );
    if (!(yield* ordinaryTrackedScannerInputs(root, A.flatten(metadata), git, changedPaths))) return false;
    const customSources = yield* Effect.forEach(
      directories,
      Effect.fnUntraced(function* (directory) {
        const configPath = path.join(directory, "docgen.json");
        const hasConfig = yield* fileSystem.exists(configPath);
        const config = hasConfig ? yield* readJsonc(configPath) : {};
        const source = path.resolve(directory, P.isString(config.srcDir) ? config.srcDir : "src");
        if (!(yield* fileSystem.exists(source))) return [];
        // Anchor configuration paths literally: brackets are directory names,
        // and an explicitly selected root may itself sit under node_modules.
        const lexicalSources = yield* fs.globFiles(
          "**/*.{ts,tsx}",
          GlobOptions.make({ ...projectOptions, cwd: source })
        );
        // Strict entry errors preserve the reference walk's fail-closed behavior.
        return [source, ...lexicalSources];
      }),
      { concurrency: 4 }
    );
    // Semantic scanners remain live: their transitive module inputs cannot be
    // proven from this bounded names-only discovery. No AST/project is built.
    const sources = yield* discoverEffectImportSourceFiles(EffectImportRulesOptions.make({ excludePaths: [] }), root);
    return yield* ordinaryTrackedScannerInputs(root, [...sources, ...A.flatten(customSources)], git, changedPaths);
  },
  (effect) =>
    Effect.scoped(
      Effect.gen(function* () {
        const services = yield* Layer.build(FsUtilsLive);
        return yield* effect.pipe(Effect.provide(services));
      })
    )
);

// Every unknown axis fails closed. Git owns NUL parsing, including Unicode and
// newline filenames. noRenames retains the source-side deletion of a move.
const cleanReportOnlyDiff = Effect.fn("QualityTasks.cleanReportOnlyDiff")(function* (repoRoot: string) {
  if (!reportOnlySelectionEnabled()) return false;
  const available = yield* Effect.serviceOption(Git);
  if (O.isNone(available)) return false;
  const git = available.value;
  return yield* Effect.gen(function* () {
    const status = yield* git.status(repoRoot, { untrackedFiles: "all", noOptionalLocks: true });
    if (A.isReadonlyArrayNonEmpty(status)) return false;
    const base = yield* git.revParse(repoRoot, "origin/main", { peel: "commit" });
    const pinned = pinnedLaneProofBaseSha();
    if (O.isSome(pinned) && pinned.value !== base) return false;
    const head = yield* git.revParse(repoRoot, "HEAD", { peel: "commit" });
    const mergeBase = yield* git.mergeBase(repoRoot, base, head);
    const entries = yield* git.nameStatus(repoRoot, { base: mergeBase, head, twoDot: true, noRenames: true });
    if (A.isReadonlyArrayEmpty(entries)) return false;
    if (
      !A.every(
        entries,
        (entry) => (entry.status === "added" || entry.status === "modified") && isHeavyDocsOnlyPath(entry.path)
      )
    )
      return false;
    const pathspec = A.map(entries, (entry) => `:(literal)${entry.path}`);
    const before = yield* git.lsTree(repoRoot, mergeBase, { pathspec, fullTree: true });
    const after = yield* git.lsTree(repoRoot, head, { pathspec, fullTree: true });
    if (
      !(yield* reportFilesAreOrdinary(
        repoRoot,
        A.map(entries, (entry) => entry.path),
        before,
        after
      ))
    )
      return false;
    // A fresh temporary index reads actual tracked contents, including edits
    // hidden from status by assume-unchanged or skip-worktree. The user's index
    // and its flags are never copied, refreshed or cleared.
    const headTree = yield* git.revParse(repoRoot, `${head}^{tree}`);
    const materializedTree = yield* laneProofVirtualTreeSha(repoRoot);
    const scannerInputsTracked = yield* reportOnlyScannerInputsTracked(
      repoRoot,
      git,
      A.map(entries, (entry) => entry.path)
    );
    const finalHead = yield* git.revParse(repoRoot, "HEAD", { peel: "commit" });
    const finalBase = yield* git.revParse(repoRoot, "origin/main", { peel: "commit" });
    const finalStatus = yield* git.status(repoRoot, { untrackedFiles: "all", noOptionalLocks: true });
    return A.every(
      [
        scannerInputsTracked,
        materializedTree === headTree,
        finalHead === head,
        finalBase === base,
        A.isReadonlyArrayEmpty(finalStatus),
      ],
      identity
    );
  }).pipe(Effect.orElseSucceed(thunkFalse));
});

const reportOnlyWavesCandidate = (lanes: ReadonlyArray<GithubCheckWaveLane>): boolean => {
  if (!reportOnlySelectionEnabled()) return false;
  const repoRoot = O.map(A.head(lanes), (lane) => lane.step.cwd);
  return (
    O.isSome(repoRoot) &&
    A.every(lanes, (lane) => lane.step.cwd === repoRoot.value) &&
    A.some(lanes, (lane) => lane.tier === "cheap-gates" && S.is(ReportOnlyInertLaneId)(lane.id))
  );
};

const shouldSkipReportLane = Effect.fnUntraced(function* (lane: GithubCheckWaveLane, reportOnly: boolean) {
  return (
    reportOnly &&
    lane.tier === "cheap-gates" &&
    S.is(ReportOnlyInertLaneId)(lane.id) &&
    (yield* cleanReportOnlyDiff(lane.step.cwd))
  );
});

type GithubCheckLaneOutcome = {
  readonly lane: GithubCheckWaveLane;
  readonly laneRun: O.Option<QualityTaskLaneRun>;
  readonly failures: ReadonlyArray<QualityTaskFailed>;
  readonly reused: boolean;
  readonly stopAfterRed: boolean;
};

const runGithubCheckLane = Effect.fn("QualityTasks.runGithubCheckLane")(function* (
  label: string,
  lane: GithubCheckWaveLane,
  session: O.Option<LaneProofSession>,
  reportOnly: boolean
) {
  if (yield* shouldSkipReportLane(lane, reportOnly)) {
    yield* Console.log(`[beep-cli] ${label}: skipped lane ${lane.id}: ${reportOnlySkipReason}`);
    return {
      lane,
      laneRun: QualityTaskLaneRun.makeOption({
        id: lane.id,
        label: lane.step.label,
        status: "skipped",
        reason: O.some(reportOnlySkipReason),
        inputDigest: O.none(),
      }),
      failures: A.empty<QualityTaskFailed>(),
      reused: false,
      stopAfterRed: false,
    } satisfies GithubCheckLaneOutcome;
  }
  const reusable = O.exists(session, (prepared) => hasReusableLaneProof(prepared, lane.id));
  const activeReuse = reusable && O.exists(session, (prepared) => prepared.mode === "active");
  if (reusable) {
    yield* Console.log(`[lane-proof] ${activeReuse ? "reusing" : "shadow hit for"} exact lane proof: ${lane.id}`);
  } else {
    yield* O.match(O.flatMap(session, explainLaneProofRefusal(lane.id)), {
      onNone: () => Effect.void,
      onSome: flow(renderLaneProofRefusal, Console.log),
    });
  }
  if (activeReuse) {
    return {
      lane,
      laneRun: QualityTaskLaneRun.makeOption({
        id: lane.id,
        label: lane.step.label,
        status: "reused",
        inputDigest: O.none(),
        commandText: O.some(commandText(lane.step.command, lane.step.args)),
      }),
      failures: A.empty<QualityTaskFailed>(),
      reused: true,
      stopAfterRed: false,
    } satisfies GithubCheckLaneOutcome;
  }

  yield* Console.log(`[beep-cli] ${label}: running lane ${lane.id}`);
  const result = yield* collectQualityTaskLaneRuns(
    `${label}:${lane.id}`,
    [[lane.id, lane.step, O.none(), redSchedulingDecision(lane.orderEstimate)]],
    1,
    ignoreQualityTaskLaneRun
  );
  const laneRun = A.head(result.report.lanes);
  return {
    lane,
    laneRun,
    failures: result.failures,
    reused: false,
    stopAfterRed:
      A.isReadonlyArrayNonEmpty(result.failures) &&
      O.exists(laneRun, (run) => O.exists(run.redSchedulingDecision, GateRedSchedulingDecision.is["stop-after-red"])),
  } satisfies GithubCheckLaneOutcome;
});

const githubCheckLaneProofSuccess = (
  outcome: GithubCheckLaneOutcome
): O.Option<readonly [lane: GithubCheckWaveLane, durationMs: number]> =>
  outcome.reused ||
  O.exists(outcome.laneRun, (run) => run.status === "skipped") ||
  A.isReadonlyArrayNonEmpty(outcome.failures)
    ? O.none()
    : O.some([
        outcome.lane,
        pipe(
          outcome.laneRun,
          O.flatMap((laneRun) => laneRun.durationMs),
          O.getOrElse(() => 0)
        ),
      ]);

const advanceGithubCheckLaneProofs = Effect.fn("QualityTasks.advanceGithubCheckLaneProofs")(function* (
  session: O.Option<LaneProofSession>,
  lanes: ReadonlyArray<GithubCheckWaveLane>,
  successes: ReadonlyArray<readonly [lane: GithubCheckWaveLane, durationMs: number]>
) {
  if (O.isNone(session)) {
    return session;
  }
  const refreshed = yield* prepareLaneProofSession(lanes, session.value.mode).pipe(
    QualityTaskConfigurationError.mapError("Failed to refresh the lane-proof session.")
  );
  yield* O.match(refreshed, {
    onNone: () => Effect.void,
    onSome: (current) =>
      persistLaneProofs(session.value, successes, current).pipe(
        Effect.catch((error) =>
          Console.error(`[lane-proof] could not persist lane proof: ${Inspectable.toStringUnknown(error)}`)
        )
      ),
  });
  return refreshed;
});

const journalGithubCheckLaneOutcome = Effect.fnUntraced(function* (
  lane: GithubCheckWaveLane | undefined,
  outcome: O.Option<GithubCheckLaneOutcome>
) {
  if (O.isSome(outcome)) {
    yield* O.match(outcome.value.laneRun, { onNone: () => Effect.void, onSome: appendQualityTaskLaneRun });
    return outcome.value.laneRun;
  }
  return P.isUndefined(lane)
    ? O.none<QualityTaskLaneRun>()
    : yield* Effect.asSome(appendSkippedQualityTaskLaneRun(lane));
});

/**
 * Split one wave's lanes into the segments that run in sequence.
 *
 * **Details**
 *
 * An `exclusive` lane (one that owns mutable state another lane could touch)
 * is a segment of its own, so nothing else runs beside it; every run of
 * consecutive shared lanes between exclusive lanes forms one segment, whose
 * lanes share a pool. Each entry keeps the lane's index in the wave so results
 * still fold in declaration order.
 *
 * **Example** (An exclusive lane splits its neighbours)
 *
 * ```ts
 * import { githubCheckLanePlan } from "@beep/repo-cli/test/Quality"
 * import { githubCheckWaveSegments } from "@beep/repo-cli/commands/Quality/Tasks"
 * import * as A from "effect/Array"
 *
 * const lane = (id: string) =>
 *   githubCheckLanePlan.githubCheckLane(id, "pre-push", "repo-quality", "test", githubCheckLanePlan.bunRunLane("/repo", id, ["x"]))
 * const lanes = [lane("a"), githubCheckLanePlan.exclusiveGithubCheckLane(lane("b")), lane("c")]
 * console.log(A.map(githubCheckWaveSegments(lanes), A.length)) // [1, 1, 1]
 * ```
 *
 * @param lanes - Lanes of one wave in execution order.
 * @returns Segments in execution order; every lane appears exactly once with its wave index.
 * @category utilities
 * @since 0.0.0
 */
export const githubCheckWaveSegments = (
  lanes: ReadonlyArray<GithubCheckLaneSpec>
): ReadonlyArray<ReadonlyArray<readonly [index: number, lane: GithubCheckLaneSpec]>> =>
  A.reduce(
    lanes,
    A.empty<ReadonlyArray<readonly [index: number, lane: GithubCheckLaneSpec]>>(),
    (segments, lane, index) => {
      const entry = [index, lane] as const;
      const previous = A.last(segments);
      const joinsPrevious =
        GithubCheckLaneIsolation.is.shared(lane.isolation) &&
        O.exists(previous, (segment) =>
          O.exists(A.last(segment), ([, held]) => GithubCheckLaneIsolation.is.shared(held.isolation))
        );
      return joinsPrevious
        ? A.append(A.dropRight(segments, 1), A.append(O.getOrElse(previous, A.empty), entry))
        : A.append(segments, [entry]);
    }
  );

const runGithubCheckWave = Effect.fn("QualityTasks.runGithubCheckWave")(function* (
  label: string,
  wave: GithubCheckLaneWaveSpec,
  failurePolicy: GithubCheckFailurePolicy,
  concurrency: number,
  session: O.Option<LaneProofSession>,
  reportOnly: boolean
) {
  const failFast = GithubCheckFailurePolicy.is["fail-fast"](failurePolicy);
  const stopRequested = yield* Ref.make(false);
  const journalPermit = yield* Semaphore.make(1);
  const finished = MutableHashMap.empty<number, O.Option<GithubCheckLaneOutcome>>();
  let journaledCount = 0;
  let laneRuns = A.empty<QualityTaskLaneRun>();
  const journalFinishedPrefix = Effect.fnUntraced(function* () {
    for (
      let next = MutableHashMap.get(finished, journaledCount);
      O.isSome(next);
      next = MutableHashMap.get(finished, journaledCount)
    ) {
      const laneRun = yield* journalGithubCheckLaneOutcome(wave.lanes[journaledCount], next.value);
      laneRuns = O.match(laneRun, { onNone: () => laneRuns, onSome: (run) => A.append(laneRuns, run) });
      journaledCount += 1;
    }
  });
  // A lane blocked by an earlier lane of its wave starts only once that lane
  // finished; the pool starts lanes in declaration order, so a waiting lane
  // never holds the slot its blocker needs.
  const laneFinished = yield* Effect.forEach(wave.lanes, () => Deferred.make<void>(), { concurrency: 1 });
  const awaitBlockers = (lane: GithubCheckWaveLane, index: number) =>
    Effect.forEach(
      A.filter(A.zip(A.take(wave.lanes, index), A.take(laneFinished, index)), ([blocker]) =>
        A.contains(lane.blockedBy, blocker.id)
      ),
      ([, blocker]) => Deferred.await(blocker),
      { concurrency: 1, discard: true }
    );
  const runPooledLane = ([index, lane]: readonly [index: number, lane: GithubCheckWaveLane]) =>
    awaitBlockers(lane, index).pipe(
      Effect.andThen(Ref.get(stopRequested)),
      Effect.flatMap((stop) =>
        stop
          ? Effect.succeed(O.none<GithubCheckLaneOutcome>())
          : runGithubCheckLane(label, lane, session, reportOnly).pipe(
              Effect.tap((outcome) => (failFast && outcome.stopAfterRed ? Ref.set(stopRequested, true) : Effect.void)),
              Effect.asSome
            )
      ),
      Effect.tap((outcome) =>
        Effect.sync(() => MutableHashMap.set(finished, index, outcome)).pipe(
          Effect.andThen(journalPermit.withPermit(journalFinishedPrefix()))
        )
      ),
      Effect.ensuring(
        O.match(A.get(laneFinished, index), {
          onNone: () => Effect.void,
          onSome: (done) => Deferred.succeed(done, undefined),
        })
      )
    );
  const forEach3 = yield* Effect.forEach(
    githubCheckWaveSegments(wave.lanes),
    (segment) => Effect.forEach(segment, runPooledLane, { concurrency: Math.max(1, concurrency) }),
    { concurrency: 1 }
  );
  const outcomes = A.flatten(forEach3);
  const ran = A.getSomes(outcomes);
  return {
    activeReusableIds: A.map(
      A.filter(ran, (outcome) => outcome.reused),
      (outcome) => outcome.lane.id
    ),
    failures: A.flatMap(ran, (outcome) => outcome.failures),
    laneRuns,
    skippedLaneIds: A.getSomes(
      A.map(A.zip(wave.lanes, outcomes), ([lane, outcome]) => (O.isNone(outcome) ? O.some(lane.id) : O.none()))
    ),
    stoppedAfterRed: yield* Ref.get(stopRequested),
    successes: A.getSomes(A.map(ran, githubCheckLaneProofSuccess)),
  };
});

const githubCheckLaneRunStatus = (
  lane: GithubCheckLaneWaveSpec["lanes"][number],
  activeReusableIds: ReadonlyArray<string>,
  failedLabels: ReadonlyArray<string>,
  skippedLaneIds: ReadonlyArray<string>
): GithubCheckLaneRun["status"] => {
  if (A.contains(skippedLaneIds, lane.id)) {
    return "not-run-early-stop";
  }
  if (A.contains(activeReusableIds, lane.id)) {
    return "reused";
  }
  if (A.contains(failedLabels, lane.step.label)) {
    return "failed";
  }
  return "passed";
};

const runStreamingStepGroup = Effect.fn("QualityTasks.runStreamingStepGroup")(function* (
  label: string,
  steps: ReadonlyArray<QualityTaskStep>,
  concurrency = 1,
  buffered = false
) {
  const failures = yield* collectStreamingStepFailures(label, steps, concurrency, buffered);
  yield* failQualityTaskFailures(label, failures);
});

const collectGithubCheckLaneWaves = Effect.fn("QualityTasks.collectGithubCheckLaneWaves")(function* (
  label: string,
  waves: ReadonlyArray<GithubCheckLaneWaveSpec>,
  failurePolicy: GithubCheckFailurePolicy,
  laneProofMode?: LaneProofSession["mode"],
  concurrency = 1
) {
  let failures = A.empty<QualityTaskFailed>();
  let laneRuns = A.empty<GithubCheckLaneRun>();
  let qualityTaskLaneRuns = A.empty<QualityTaskLaneRun>();
  let stopped = false;
  const allLanes = A.flatMap(waves, (wave) => wave.lanes);
  const reportOnly = reportOnlyWavesCandidate(allLanes);
  let session = yield* prepareLaneProofSession(allLanes, laneProofMode).pipe(
    QualityTaskConfigurationError.mapError("Failed to prepare the lane-proof session.")
  );

  for (const [waveIndex, wave] of A.map(waves, (wave, index) => [index, wave] as const)) {
    if (stopped) {
      laneRuns = A.appendAll(
        laneRuns,
        A.map(wave.lanes, (lane) =>
          GithubCheckLaneRun.make({ id: lane.id, stage: lane.stage, status: "not-run-early-stop", wave: lane.wave })
        )
      );
      const forEach4 = yield* Effect.forEach(wave.lanes, appendSkippedQualityTaskLaneRun, { concurrency: 1 });
      qualityTaskLaneRuns = A.appendAll(qualityTaskLaneRuns, forEach4);
      continue;
    }

    const {
      activeReusableIds,
      failures: waveFailures,
      laneRuns: waveLaneRuns,
      skippedLaneIds,
      stoppedAfterRed,
      successes,
    } = yield* runGithubCheckWave(`${label}:${wave.wave}`, wave, failurePolicy, concurrency, session, reportOnly);
    if (A.isReadonlyArrayNonEmpty(successes) || (!stoppedAfterRed && waveIndex < A.length(waves) - 1)) {
      session = yield* advanceGithubCheckLaneProofs(session, allLanes, successes);
    }
    const failedLabels = A.map(waveFailures, (failure) => failure.label);
    laneRuns = A.appendAll(
      laneRuns,
      A.map(wave.lanes, (lane) =>
        GithubCheckLaneRun.make({
          id: lane.id,
          stage: lane.stage,
          status: O.getOrElse(
            A.findFirst(waveLaneRuns, (run) => run.id === lane.id),
            () => ({ status: githubCheckLaneRunStatus(lane, activeReusableIds, failedLabels, skippedLaneIds) })
          ).status,
          reason: O.flatMap(
            A.findFirst(waveLaneRuns, (run) => run.id === lane.id),
            (run) => run.reason
          ),
          wave: lane.wave,
        })
      )
    );
    qualityTaskLaneRuns = A.appendAll(qualityTaskLaneRuns, waveLaneRuns);
    failures = A.appendAll(failures, waveFailures);
    stopped = stoppedAfterRed;
  }

  const firstRed = pipe(
    A.head(failures),
    O.map((failure) => failure.label)
  );
  const skippedAfterRed = A.length(
    A.filter(laneRuns, (lane) => GithubCheckLaneRunStatus.is["not-run-early-stop"](lane.status))
  );

  return {
    report: GithubCheckRunReport.make({
      failurePolicy,
      firstRed,
      lanes: laneRuns,
      schemaVersion: "github-check-run/v1",
      skippedAfterRed,
    }),
    laneReport: QualityTaskLaneRunReport.make({
      schemaVersion: "quality-task-lane-run/v1",
      lanes: qualityTaskLaneRuns,
    }),
    failures,
  };
});

const githubCheckRunReportJson = JsonStringCodec(GithubCheckRunReport);
const qualityTaskLaneRunReportJson = JsonStringCodec(QualityTaskLaneRunReport);
const laneReportTextEncoder = new TextEncoder();

const laneRunArtifactPath = (): O.Option<string> => O.fromUndefinedOr(Bun.env[QUALITY_TASK_LANE_RUN_ARTIFACT_PATH_ENV]);
const laneRunParentId = (): O.Option<string> => O.fromUndefinedOr(Bun.env[QUALITY_TASK_LANE_RUN_PARENT_ID_ENV]);

const appendDurableReportLine = Effect.fn("QualityTasks.appendDurableReportLine")(function* (
  target: string,
  line: string,
  failureMessage: string
) {
  yield* Effect.scoped(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      yield* fs.makeDirectory(path.dirname(target), { recursive: true });
      const file = yield* fs.open(target, { flag: "a" });
      yield* file.writeAll(laneReportTextEncoder.encode(Line.frame([line])));
      yield* file.sync;
    }).pipe(QualityTaskConfigurationError.mapError(failureMessage))
  );
});

const appendQualityTaskLaneRun = Effect.fn("QualityTasks.appendLaneRun")(function* (lane: QualityTaskLaneRun) {
  yield* O.match(laneRunArtifactPath(), {
    onNone: () => Effect.void,
    onSome: Effect.fn("QualityTasks.appendLaneRun.onSome")(function* (target) {
      const reportJson = yield* qualityTaskLaneRunReportJson
        .encode(
          QualityTaskLaneRunReport.make({
            schemaVersion: "quality-task-lane-run/v1",
            parentLaneId: laneRunParentId(),
            lanes: [lane],
          })
        )
        .pipe(QualityTaskConfigurationError.mapError("Failed to encode the quality-task lane run report."));
      yield* appendDurableReportLine(target, reportJson, "Failed to write the durable quality-task lane report.");
    }),
  });
});

const emitQualityTaskLaneRunReport = Effect.fn("QualityTasks.emitLaneRunReport")(function* (
  report: QualityTaskLaneRunReport
) {
  if (O.isSome(laneRunArtifactPath())) {
    return;
  }
  const reportJson = yield* qualityTaskLaneRunReportJson
    .encode(QualityTaskLaneRunReport.make({ ...report, parentLaneId: laneRunParentId() }))
    .pipe(QualityTaskConfigurationError.mapError("Failed to encode the quality-task lane run report."));
  yield* Console.log(`${QUALITY_TASK_LANE_RUN_REPORT_PREFIX}${reportJson}`);
});

const githubCheckRunReportPathFor = (path: Path.Path, laneReportPath: string): string =>
  path.join(path.dirname(laneReportPath), GITHUB_CHECK_RUN_REPORT_FILE_NAME);

const emitGithubCheckRunReport = Effect.fn("QualityTasks.emitGithubCheckRunReport")(function* (
  report: GithubCheckRunReport
) {
  yield* O.match(laneRunArtifactPath(), {
    onNone: Effect.fnUntraced(function* () {
      const reportJson = yield* githubCheckRunReportJson
        .encode(report)
        .pipe(QualityTaskConfigurationError.mapError("Failed to encode the GitHub-check wave report."));
      yield* Console.log(`${GITHUB_CHECK_RUN_REPORT_PREFIX}${reportJson}`);
    }),
    onSome: Effect.fnUntraced(function* (laneReportPath) {
      const path = yield* Path.Path;
      const reportJson = yield* githubCheckRunReportJson
        .encode(GithubCheckRunReport.make({ ...report, parentLaneId: laneRunParentId() }))
        .pipe(QualityTaskConfigurationError.mapError("Failed to encode the GitHub-check wave report."));
      yield* appendDurableReportLine(
        githubCheckRunReportPathFor(path, laneReportPath),
        reportJson,
        "Failed to write the durable GitHub-check wave report."
      );
    }),
  });
});

/**
 * Run local GitHub-check waves, emit their schema-backed report, and fail with
 * the aggregate failures from every wave that was scheduled.
 *
 * **Details**
 *
 * Fail-fast works per lane: after a precise red, lanes not yet started are
 * skipped and running lanes finish; imprecise reds continue, and the collect-all
 * policy schedules every lane. The report lists results in declaration order
 * whatever the completion order.
 *
 * Report-only selection only schedules possible skips: each lane still proves
 * its scanners' current inputs unchanged before its subprocess is omitted, and
 * every unknown axis fails closed. When the Yeet lane-report side channel is set,
 * the GitHub-check report is written to its own file beside the lane report
 * instead of stdout.
 *
 * **Example** (Run an empty battery)
 *
 * ```ts
 * import { runQualityTaskGithubCheckLaneWaves } from "@beep/repo-cli/commands/Quality/Tasks"
 * import * as Effect from "effect/Effect";
 * console.log(Effect.isEffect(runQualityTaskGithubCheckLaneWaves("pre-push", [], "fail-fast"))) // true
 * ```
 *
 * @param label - Group label rendered in CLI output.
 * @param waves - Static lane waves in execution order.
 * @param failurePolicy - Whether a precise red stops subsequent scheduling.
 * @param concurrency - Lanes run at once inside one wave (D9: 4 for the cheap tier, 1 for pre-push).
 * @category execution
 * @since 0.0.0
 */
export const runQualityTaskGithubCheckLaneWaves = Effect.fn("QualityTasks.runGithubCheckLaneWaves")(function* (
  label: string,
  waves: ReadonlyArray<GithubCheckLaneWaveSpec>,
  failurePolicy: GithubCheckFailurePolicy,
  concurrency = 1
) {
  const result = yield* collectGithubCheckLaneWaves(label, waves, failurePolicy, undefined, concurrency);
  yield* emitGithubCheckRunReport(result.report);
  yield* O.match(result.report.firstRed, {
    onNone: () => Effect.void,
    onSome: (firstRed) =>
      Console.error(
        `[beep-cli] ${label}: first red ${firstRed}; skipped ${result.report.skippedAfterRed} lane(s) after red`
      ),
  });
  yield* emitQualityTaskLaneRunReport(result.laneReport);
  yield* failQualityTaskFailures(label, result.failures);
});

/**
 * Execute named streaming lanes, emit their execution report, and retain every
 * failure before returning.
 *
 * **Details**
 *
 * When a parent Yeet step names the lane-report side channel
 * (`BEEP_YEET_INNER_LANE_REPORT_PATH`), each lane is journalled under it as it
 * finishes and those files are the record; the summary envelope prints to stdout
 * only for a bare terminal run.
 *
 * **Example** (Run an empty named battery)
 *
 * ```ts
 * import { runQualityTaskStreamingLaneGroup } from "@beep/repo-cli/commands/Quality/Tasks"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(runQualityTaskStreamingLaneGroup("ci:local", []))) // true
 * ```
 *
 * @param label - Group label rendered in CLI output.
 * @param lanes - Stable lane ids, executable steps, and optional executor-provided digests.
 * @param concurrency - Maximum number of lanes executed concurrently.
 * @category execution
 * @since 0.0.0
 */
export const runQualityTaskStreamingLaneGroup = Effect.fn("QualityTasks.runStreamingLaneGroup")(function* (
  label: string,
  lanes: ReadonlyArray<QualityTaskLaneInput>,
  concurrency = 1
) {
  const result = yield* collectQualityTaskLaneRuns(label, lanes, concurrency);
  yield* emitQualityTaskLaneRunReport(result.report);
  yield* failQualityTaskFailures(label, result.failures);
});

const collectResolvedStepOutput = Effect.fn("QualityTasks.collectResolvedStepOutput")(function* (
  step: QualityTaskStep
): Effect.fn.Return<
  QualityTaskStepOutput,
  QualityTaskConfigurationError,
  ChildProcessSpawner.ChildProcessSpawner | SecureRandom.SecureRandom
> {
  yield* assertCacheRuntimeKeyUnspecified(step.command, step.args, Bun.env, step.env ?? {}).pipe(
    QualityTaskConfigurationError.mapError("Rejected a caller-provided cache runtime identity.")
  );
  const command = commandText(step.command, step.args);
  const envOverrides = yield* turboEnvOverrides(step.command, step.args, Bun.env);
  const runtime = cacheRuntimeStep(step);
  const captureTimeout = step.captureTimeoutMillis;
  const result = yield* runCaptured({
    command: runtime.command,
    args: runtime.args,
    cwd: step.cwd,
    env: {
      ...envOverrides,
      ...(step.env ?? {}),
    },
    extendEnv: turboEnvExtendsAmbient(step.command, step.args),
    source: "all",
    bound: qualityStepOutputBound,
    trim: true,
    ...(P.isUndefined(captureTimeout)
      ? {}
      : {
          forceKillAfter: QUALITY_CAPTURE_FORCE_KILL_AFTER,
          timeout: captureTimeout,
        }),
  }).pipe(
    Effect.catchTag("CaptureCommandTimedOutError", (error) => error.pipe(capturedTimeoutResult, Effect.succeed)),
    QualityTaskConfigurationError.mapError(`Failed to spawn ${command}`)
  );

  return {
    command,
    exitCode: result.exitCode,
    output: result.output,
    step,
  };
});

const collectStepOutputInternal = Effect.fn("QualityTasks.collectStepOutput")(function* (
  step: QualityTaskStep
): Effect.fn.Return<QualityTaskStepOutput, QualityTaskConfigurationError, QualityTaskEnvironment> {
  const resolved = yield* withTurboSecretSession(step);
  return yield* collectResolvedStepOutput(resolved);
});

const renderStepOutput = Effect.fn("QualityTasks.renderStepOutput")(function* (result: QualityTaskStepOutput) {
  if (Str.isNonEmpty(result.output)) {
    yield* Console.log(`[beep-cli] ${result.step.label} output:\n${result.output}`);
  }
});

const failureFromOutput = (result: QualityTaskStepOutput) =>
  QualityTaskFailed.new(result.exitCode, result.step.label, result.command);

const failedStepOutputs: (results: ReadonlyArray<QualityTaskStepOutput>) => ReadonlyArray<QualityTaskFailed> = flow(
  A.filter((result) => result.exitCode !== 0),
  A.map(failureFromOutput)
);

const collectTimedStepOutput = Effect.fnUntraced(function* (step: QualityTaskStep) {
  const [elapsed, result] = yield* Effect.timed(collectResolvedStepOutput(step));
  yield* Console.log(`[beep-cli] ${step.label}: done in ${Duration.toMillis(elapsed)}ms`);
  return result;
});

const runStepGroup = Effect.fn("QualityTasks.runStepGroup")(function* (
  label: string,
  steps: ReadonlyArray<QualityTaskStep>,
  concurrency: number
) {
  if (A.isReadonlyArrayEmpty(steps)) {
    return;
  }

  yield* Console.log(`[beep-cli] ${label}: running ${A.length(steps)} step(s) with concurrency ${concurrency}`);
  // Not point-free: `forEach` passes the index second, where it would land in `environmentHealth`.
  const resolvedSteps = yield* Effect.forEach(steps, (step) => withTurboSecretSession(step), { concurrency: 1 });
  yield* Effect.forEach(
    resolvedSteps,
    (step) => Console.log(`[beep-cli] ${step.label}: ${commandText(step.command, step.args)}`),
    { concurrency: 1 }
  );
  const results = yield* Effect.forEach(resolvedSteps, collectTimedStepOutput, { concurrency });

  yield* Effect.forEach(results, renderStepOutput, { concurrency: 1, discard: true });

  const failures = failedStepOutputs(results);
  yield* failQualityTaskGroup(label, failures);
});

const turboStep = (
  cwd: string,
  label: string,
  tasks: ReadonlyArray<string>,
  args: ReadonlyArray<string>,
  audience: AudienceKind = taskAudience()
) => {
  const ownEnv = turboCoverageEnv(tasks, args);
  const env = AudienceKind.is.agent(audience) ? { ...ownEnv, ...audienceStepEnv(audience) } : ownEnv;
  return QualityTaskStep.make({
    label,
    command: "bunx",
    args: turboRunArgs(tasks, args, audience),
    cwd,
    ...O.getSomesStruct({
      env: O.fromUndefinedOr(env),
      useLocalEnv: turboStepLocalEnv(ownEnv, turboCachePlanNeedsSecretSession(turboCachePlan(args))),
    }),
  });
};

const boundedRootTurboStep = (
  cwd: string,
  label: string,
  tasks: ReadonlyArray<string>,
  args: ReadonlyArray<string>,
  plan: QualityConcurrencyPlan = localQualityConcurrencyPlan()
): QualityTaskStep => withHostBudgetEnv(turboStep(cwd, label, tasks, boundedRootTurboArgs(args, plan)), plan);

/**
 * Build one root `turbo run` step bounded by a concurrency plan. Exposed for focused unit tests.
 *
 * **Details**
 *
 * A `--concurrency` the caller passed wins; otherwise the plan's root Turbo
 * width is passed explicitly. A plan with a Vitest worker count puts
 * `VITEST_MAX_WORKERS` in the step environment; a `ci` plan has none, so the
 * hosted step environment is unchanged.
 *
 * **Example** (Bound a local test graph)
 *
 * ```ts
 * import { QualityConcurrencyPlan } from "@beep/repo-cli/commands/Quality"
 * import { boundedRootTurboStepForTesting } from "@beep/repo-cli/test/Quality"
 * import * as O from "effect/Option"
 *
 * const plan = QualityConcurrencyPlan.make({
 *   profile: "current", rootTurbo: 3, policyLint: 4, cheapGates: 4, prePushLanes: 1, oxlintThreads: 4,
 *   vitestMaxWorkers: O.some(3), notes: []
 * })
 * console.log(boundedRootTurboStepForTesting("/repo", "test:unit", ["test"], [], plan).env?.VITEST_MAX_WORKERS) // "3"
 * ```
 *
 * @param cwd - Repository root directory.
 * @param label - Log prefix the runner prints for the step.
 * @param tasks - Turbo tasks to run.
 * @param args - Caller arguments, possibly carrying `--concurrency`.
 * @param plan - The concurrency plan to bound the step by.
 * @returns The `turbo run` step with its width and environment.
 * @category testing
 * @since 0.0.0
 */
export const boundedRootTurboStepForTesting: {
  (
    cwd: string,
    label: string,
    tasks: ReadonlyArray<string>,
    args: ReadonlyArray<string>,
    plan: QualityConcurrencyPlan
  ): QualityTaskStep;
  (
    label: string,
    tasks: ReadonlyArray<string>,
    args: ReadonlyArray<string>,
    plan: QualityConcurrencyPlan
  ): (cwd: string) => QualityTaskStep;
} = dual(5, boundedRootTurboStep);

/**
 * Build the step for one root `turbo run` invocation for an explicit audience.
 * Exposed for focused unit tests.
 *
 * **Details**
 *
 * The task path reads the audience once per step from `@beep/runtime-env` and
 * passes it here. Under `agent`, the step's environment carries `AGENT=1` and
 * its argv carries `--output-logs=errors-only` unless the caller already passed
 * an `--output-logs` option; `human` and `ci` leave both untouched.
 *
 * `AGENT=1` is the one variable Bun's quiet mode reads under every agent; it
 * does not read `AI_AGENT` or `CODEX_*`. Turbo hides undeclared variables and
 * replays a cache hit with the log of whichever audience ran first, so errors-only
 * replay is requested explicitly. The secret-session choice keys on the step's
 * own environment, never on the audience variable, so an agent run wraps exactly
 * the steps a human run does. With `REGEN_GOLDENS=1` the step forces execution,
 * because a cached golden regeneration would write no fixtures.
 *
 * **Example** (Build a quiet agent check step)
 *
 * ```ts
 * import { turboStepForTesting } from "@beep/repo-cli/test/Quality"
 * import * as A from "effect/Array"
 *
 * const step = turboStepForTesting("/repo", "check", ["check"], ["--summarize"], "agent")
 * console.log(step.env?.AGENT) // "1"
 * console.log(A.contains(step.args, "--output-logs=errors-only")) // true
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const turboStepForTesting: {
  (
    cwd: string,
    label: string,
    tasks: ReadonlyArray<string>,
    args: ReadonlyArray<string>,
    audience: AudienceKind
  ): QualityTaskStep;
  (
    label: string,
    tasks: ReadonlyArray<string>,
    args: ReadonlyArray<string>,
    audience: AudienceKind
  ): (cwd: string) => QualityTaskStep;
} = dual(5, turboStep);

const coverageStep = (
  cwd: string,
  options: CoverageTaskOptions,
  plan: QualityConcurrencyPlan = localQualityConcurrencyPlan()
) => withHostBudgetEnv(coverageStepUnbudgeted(cwd, options), plan);

const coverageStepUnbudgeted = (cwd: string, options: CoverageTaskOptions) => {
  const topologyPackageNames =
    options.topologyPackageNames ??
    (A.isReadonlyArrayNonEmpty(options.expectedPackageNames)
      ? options.expectedPackageNames
      : explicitTurboFilterValues(options.args));
  const audience = taskAudience();
  return QualityTaskStep.make({
    label: options.writeBaseline ? "coverage:baseline" : "coverage:ratchet",
    command: "bunx",
    args: turboRunArgs(["coverage"], [...options.args, ...coverageVitestTopologyArgs(topologyPackageNames)], audience),
    cwd,
    env: {
      ...coverageEnvironment(),
      ...(options.writeBaseline ? { VITEST_COVERAGE_REPORT_ONLY: "1" } : {}),
      ...audienceStepEnv(audience),
    },
  });
};

const coverageFullShardStep = (
  cwd: string,
  index: number,
  packageNames: ReadonlyArray<string>,
  passthroughArgs: ReadonlyArray<string>,
  writeBaseline: boolean,
  plan: QualityConcurrencyPlan
) => {
  const audience = taskAudience();
  const step = QualityTaskStep.make({
    label: `coverage:shard-${index}`,
    command: "bunx",
    args: turboRunArgs(
      ["coverage"],
      [
        "--only",
        "--concurrency=1",
        "--summarize",
        ...passthroughArgs,
        ...A.map(packageNames, (packageName) => `--filter=${packageName}`),
        ...coverageVitestTopologyArgs(packageNames),
      ],
      audience
    ),
    cwd,
    env: {
      ...coverageEnvironment(),
      ...(writeBaseline ? { VITEST_COVERAGE_REPORT_ONLY: "1" } : {}),
      ...audienceStepEnv(audience),
    },
  });
  return withHostBudgetEnv(step, plan);
};

const bunRunStep = (cwd: string, label: string, args: ReadonlyArray<string>) =>
  QualityTaskStep.make({
    label,
    command: "bun",
    args: ["run", ...args],
    cwd,
  });

const bunxStep = (cwd: string, label: string, args: ReadonlyArray<string>) =>
  QualityTaskStep.make({
    label,
    command: "bunx",
    args,
    cwd,
  });

const repoCliStep = (cwd: string, label: string, args: ReadonlyArray<string>) =>
  bunRunStep(cwd, label, [REPO_CLI_ENTRY_PATH, "--", ...args]);

type SqlIntegrationChildCommand = {
  readonly args: ReadonlyArray<string>;
  readonly command: string;
};

type SqlIntegrationLaneResource = Pick<PgliteTestcontainerResource, "connectionUri">;

type SqlIntegrationLaneOptions = {
  readonly acquireResource: Effect.Effect<SqlIntegrationLaneResource, QualityTaskConfigurationError, Scope.Scope>;
  readonly args: ReadonlyArray<string>;
  readonly childCommand?: SqlIntegrationChildCommand;
  readonly repoRoot: string;
};

const sqlIntegrationEnv = (connectionUri: string): Record<string, string> => ({
  BEEP_TEST_DATABASE_CONNECT_TIMEOUT_MS: "5000",
  BEEP_TEST_DATABASE_DRIVER: "pg-external",
  BEEP_TEST_DATABASE_ISOLATION: "schema",
  BEEP_TEST_DATABASE_MAX_CONNECTIONS: "1",
  BEEP_TEST_DATABASE_SCHEMA_PREFIX: "beep_test",
  BEEP_TEST_DATABASE_SSL: "false",
  BEEP_TEST_DATABASE_URL: connectionUri,
});

const sqlIntegrationChildCommand = (
  args: ReadonlyArray<string>,
  audience: AudienceKind
): SqlIntegrationChildCommand => ({
  command: "bunx",
  args: turboRunArgs(["test:integration:serial"], ["--concurrency=1", ...withoutTurboConcurrencyArgs(args)], audience),
});

const withRyukDisabledDuringAcquire = <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
  Effect.acquireUseRelease(
    Effect.sync(() => {
      const env = globalThis.process.env;
      const previous = env.TESTCONTAINERS_RYUK_DISABLED;
      if (previous === undefined) {
        env.TESTCONTAINERS_RYUK_DISABLED = "true";
      }
      return previous;
    }),
    () => effect,
    (previous) =>
      Effect.sync(() => {
        const env = globalThis.process.env;
        if (previous === undefined) {
          delete env.TESTCONTAINERS_RYUK_DISABLED;
        } else {
          env.TESTCONTAINERS_RYUK_DISABLED = previous;
        }
      })
  );

const sqlIntegrationStep = (
  repoRoot: string,
  args: ReadonlyArray<string>,
  resource: SqlIntegrationLaneResource,
  childCommand?: SqlIntegrationChildCommand,
  plan: QualityConcurrencyPlan = localQualityConcurrencyPlan()
) => {
  const audience = taskAudience();
  const child = childCommand ?? sqlIntegrationChildCommand(args, audience);
  return withHostBudgetEnv(
    QualityTaskStep.make({
      label: "test:integration:serial",
      command: child.command,
      args: child.args,
      cwd: repoRoot,
      env: { ...sqlIntegrationEnv(resource.connectionUri), ...audienceStepEnv(audience) },
    }),
    plan
  );
};

const loadTestUtilsModule = Effect.tryPromise({
  try: () => import("@beep/test-utils"),
  catch: (cause) =>
    QualityTaskConfigurationError.new(
      `Failed to load @beep/test-utils SQL integration helpers: ${Inspectable.toStringUnknown(cause, 0)}`
    ),
});

const acquireTestcontainersSqlIntegrationResource = withRyukDisabledDuringAcquire(
  Effect.flatMap(loadTestUtilsModule, ({ makePgliteTestcontainerResource }) => makePgliteTestcontainerResource())
).pipe(QualityTaskConfigurationError.mapError("Failed to start shared PGLite SQL integration database"));

const acquireExternalSqlIntegrationResource = (connectionUri: string): Effect.Effect<SqlIntegrationLaneResource> =>
  Effect.succeed({ connectionUri });

const acquireDefaultSqlIntegrationResource = Effect.gen(function* () {
  const beepTestDatabaseUrl = yield* configStringOption("BEEP_TEST_DATABASE_URL");
  const databaseUrl = yield* configStringOption("DATABASE_URL");
  const databaseUrlUnpooled = yield* configStringOption("DATABASE_URL_UNPOOLED");

  return yield* pipe(
    sqlIntegrationConnectionUriFromEnv({
      BEEP_TEST_DATABASE_URL: O.getOrUndefined(beepTestDatabaseUrl),
      DATABASE_URL: O.getOrUndefined(databaseUrl),
      DATABASE_URL_UNPOOLED: O.getOrUndefined(databaseUrlUnpooled),
    }),
    O.match({
      onNone: () => acquireTestcontainersSqlIntegrationResource,
      onSome: acquireExternalSqlIntegrationResource,
    })
  );
});

const runSqlIntegrationTestLane = Effect.fn("QualityTasks.runSqlIntegrationTestLane")(function* (
  options: SqlIntegrationLaneOptions
) {
  yield* Effect.scoped(
    Effect.gen(function* () {
      const resource = yield* options.acquireResource;
      yield* runStep(sqlIntegrationStep(options.repoRoot, options.args, resource, options.childCommand));
    })
  );
});

type SqlIntegrationStepForTestingOptions = {
  readonly connectionUri: string;
};

/**
 * Build the SQL integration test subprocess step. Exposed for focused unit tests.
 *
 * **Example** (Run a quality task)
 *
 * ```ts
 * import { sqlIntegrationStepForTesting } from "@beep/repo-cli/commands/Quality"
 *
 * const step = sqlIntegrationStepForTesting("/repo", ["--filter", "@beep/db"], {
 *   connectionUri: "postgres://localhost:5432/test"
 * })
 * console.log(step.label) // "test:integration"
 * ```
 *
 * @param repoRoot - Repository root directory.
 * @param args - Turbo passthrough arguments.
 * @param options - Shared PostgreSQL-compatible test database options.
 * @returns Planned SQL integration subprocess step.
 * @category utilities
 * @since 0.0.0
 */
export const sqlIntegrationStepForTesting: {
  (repoRoot: string, args: ReadonlyArray<string>, options: SqlIntegrationStepForTestingOptions): QualityTaskStep;
  (args: ReadonlyArray<string>, options: SqlIntegrationStepForTestingOptions): (repoRoot: string) => QualityTaskStep;
} = dual(3, (repoRoot: string, args: ReadonlyArray<string>, options: SqlIntegrationStepForTestingOptions) =>
  sqlIntegrationStep(repoRoot, args, options)
);

/**
 * Run the SQL integration lane with an injected resource and child command.
 * Exposed for lifecycle-focused unit tests.
 *
 * **Example** (Run a quality task)
 *
 * ```ts
 * import { runSqlIntegrationTestLaneForTesting } from "@beep/repo-cli/commands/Quality"
 * import * as Effect from "effect/Effect";
 * const program = runSqlIntegrationTestLaneForTesting({
 *   acquireResource: Effect.die("provide a real SQL resource acquisition"),
 *   args: [],
 *   repoRoot: "/repo"
 * })
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const runSqlIntegrationTestLaneForTesting = runSqlIntegrationTestLane;

/**
 * Resolve the SQL integration database connection URI from environment variables.
 * Exposed for focused unit tests.
 *
 * **Example** (Run a quality task)
 *
 * ```ts
 * import { sqlIntegrationConnectionUriFromEnvForTesting } from "@beep/repo-cli/commands/Quality"
 *
 * const result = sqlIntegrationConnectionUriFromEnvForTesting({ DATABASE_URL: "postgres://localhost/beep" })
 * console.log(result) // rendered command output
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const sqlIntegrationConnectionUriFromEnvForTesting = sqlIntegrationConnectionUriFromEnv;

const optionalQualityTaskStep = ({ enabled, step }: OptionalQualityTaskStep): ReadonlyArray<QualityTaskStep> =>
  enabled ? A.of(step()) : A.empty();

const rootBuildSteps = (
  repoRoot: string,
  args: ReadonlyArray<string>,
  plan: QualityConcurrencyPlan = localQualityConcurrencyPlan()
) => [
  QualityTaskStep.make({
    ...boundedRootTurboStep(repoRoot, "build", ["build"], args, plan),
    flakeQuarantine: "ts2589-no-location",
  }),
];

const rootCheckSteps = (
  repoRoot: string,
  args: ReadonlyArray<string>,
  plan: QualityConcurrencyPlan = localQualityConcurrencyPlan()
) => [
  QualityTaskStep.make({
    ...boundedRootTurboStep(repoRoot, "check", ["check"], args, plan),
    flakeQuarantine: "ts2589-no-location",
  }),
  ...optionalQualityTaskStep({
    enabled: shouldRunRepoWideSteps(args),
    step: () => repoCliStep(repoRoot, "quality:tsgo-smoke", ["quality", "tsgo-smoke"]),
  }),
];

const policyLintTurboStep = (
  repoRoot: string,
  label: string,
  tasks: ReadonlyArray<string>,
  base?: string,
  plan: QualityConcurrencyPlan = localQualityConcurrencyPlan(),
  width: number = plan.policyLint
): QualityTaskStep => {
  const affected = !P.isUndefined(base);
  const step = turboStep(repoRoot, label, tasks, [
    `--concurrency=${width}`,
    "--continue=dependencies-successful",
    "--summarize",
    ...(affected ? ["--affected"] : []),
  ]);
  return QualityTaskStep.make({
    ...step,
    ...(affected ? { env: { ...step.env, TURBO_SCM_BASE: base } } : {}),
  });
};

const withProofBase = (step: QualityTaskStep, base: string): QualityTaskStep =>
  QualityTaskStep.make({ ...step, env: { ...step.env, BEEP_PROOF_BASE: base } });

const deprecatedApisTurboStep = (
  repoRoot: string,
  base?: string,
  plan: QualityConcurrencyPlan = localQualityConcurrencyPlan()
): QualityTaskStep => policyLintTurboStep(repoRoot, "lint:deprecated-apis", ["lint:deprecated-apis"], base, plan);

const decodeLintPolicySweeps = Jsonc.bind(LintPolicySweeps).decode;
const oxlintPolicySweeps = LintPolicySweeps.make({ schemaVersion: "lint-policy-sweeps/v1", deprecatedApis: "oxlint" });

/**
 * Read the required repository sweep selection, failing on missing or invalid JSONC.
 *
 * **Example** (Read the sweep configuration)
 * ```ts
 * import { readLintPolicySweeps } from "@beep/repo-cli/commands/Quality"
 * import * as Effect from "effect/Effect"
 * console.log(Effect.isEffect(readLintPolicySweeps("/repo")))
 * ```
 *
 * @param repoRoot - Repository containing the required standards file.
 * @returns The validated sweep configuration.
 * @category configuration
 * @since 0.0.0
 */
export const readLintPolicySweeps = Effect.fn("QualityTasks.readLintPolicySweeps")(function* (repoRoot: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const file = path.join(repoRoot, "standards/lint-policy.sweeps.jsonc");
  return yield* fs
    .readFileString(file)
    .pipe(
      Effect.flatMap(decodeLintPolicySweeps),
      QualityTaskConfigurationError.mapError(`Cannot read lint policy sweep configuration: ${file}`)
    );
});

// decision: policy-cheap-tasks-partition
const policyCheapTasks = [
  "lint:package-scripts",
  "lint:deprecated-imports",
  "lint:policy-fingerprint",
  "lint:tsgo-rules",
  "lint:ecosystem-polarity",
  "lint:allowlist",
  "goals:index-check",
  "lint:reflection-artifacts",
  "lint:roadmap-refs",
  "lint:judge-rubric",
];
const policyMediumTasks = [
  "lint:laws",
  "lint:schema-first",
  "lint:circular",
  "lint:effect-imports",
  "lint:holds",
  "lint:tsconfig-overlay",
  "lint:package-test-typecheck",
  "lint:effect-vitest",
];
// Index-only membership changes cannot drive native affected selection until
// the complete discovery boundary is qualified, even with result caching off.
// Every member lists its candidates with `git ls-files` (the Markdown import
// scan filters its walk to git-visible paths) and reads working-tree bytes, so
// staging an unchanged or ignored file changes the scan without changing a key.
const policyTrackedDiscoveryTasks = [
  "lint:markdown-fences",
  "lint:retired-effect-paths",
  "lint:entity-kit-freeze",
  "lint:retired-iri-authorities",
  "lint:private-home-paths",
  "lint:tracked-shell-allowlist",
  "lint:no-tracked-python",
  "lint:decisions",
  "lint:opaque-roundtrips",
  "lint:schema-tag-idioms",
  "lint:jsdoc-module-tags",
  "lint:effect-imports-markdown",
];
const policyGitDeltaTasks = ["knowledge:semantic-delta", "knowledge:refs-check", "lint:comment-law"];
// decision: lint-shadcn-owned-by-repo-sanity
const policyStateTasks = [
  ...policyGitDeltaTasks,
  "goals:doctor",
  "lint:oxlint",
  "lint:identity-registry",
  "lint:typos",
  "jsdoc:inventory:check",
  "jsdoc:ratchet:check",
  ...policyTrackedDiscoveryTasks,
];
const policyCachedStateTasks = ["jsdoc:inventory:check", "jsdoc:ratchet:check"];
// decision: lint-policy-leaves-home-paths-to-repo-sanity
const requiredLanePolicyTasks = [
  { context: "JSDoc Ratchet", tasks: policyCachedStateTasks },
  { context: "Repo Sanity", tasks: ["lint:private-home-paths"] },
];
const fullScopeStateTasks = (hosted: boolean, tasksLeft: ReadonlyArray<string>): ReadonlyArray<string> =>
  A.difference(policyStateTasks, hosted ? tasksLeft : policyGitDeltaTasks);
const policyUnscopedStateTasks = A.filter(policyStateTasks, (task) => !A.contains(policyCachedStateTasks, task));
// decision: policy-state-width-from-remaining-slots
const POLICY_UNSCOPED_STATE_MAX_WIDTH = 2;
// decision: hosted-policy-steps-run-abreast
const HOSTED_ABREAST_POLICY_LINT_WIDTH = 6;
const policyLongPoleTasks = ["lint:schema-first", "lint:opaque-roundtrips"];
// decision: laws-sweep-in-two-processes
const lawsSweepShards = ["1/2", "2/2"];
const LAWS_TARGETS_PER_PROCESS = 60;
// Root documentation lint always runs oxlint; Turbo owns package/incremental caches. Its worker
// count comes from the concurrency plan, as the deprecated-API sweep's does, so the root process
// does not take one thread per core beside the sweep it runs abreast of (perf plan S6). The flag
// lives here, never in a package script: the root scripts block is a global Turbo input.
const rootDocsArgs = (docsConfig: string, plan: QualityConcurrencyPlan): ReadonlyArray<string> => [
  "oxlint",
  ".",
  "--config",
  docsConfig,
  "--max-warnings=0",
  `--threads=${plan.oxlintThreads}`,
];
const affectedDocsArgs = (
  docsConfig: string,
  targets: ReadonlyArray<string>,
  plan: QualityConcurrencyPlan
): ReadonlyArray<string> => [
  "oxlint",
  "--config",
  docsConfig,
  "--max-warnings=0",
  `--threads=${plan.oxlintThreads}`,
  ...targets,
];
const rootDocsCacheKeySources = [
  ".oxlintrc.docs.json",
  "tsdoc.json",
  "bun.lock",
  "packages/tooling/policy-pack/lint-rules/package.json",
  "packages/tooling/policy-pack/lint-rules/src",
];
const UNKEYED_ROOT_DOCS_CACHE = "unkeyed";

const listRootDocsCacheKeyFiles = Effect.fnUntraced(function* (repoRoot: string, source: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const absolute = path.join(repoRoot, source);
  const info = yield* fs.stat(absolute);
  if (info.type !== "Directory") {
    return [source];
  }
  const entries = yield* fs.readDirectory(absolute, { recursive: true });
  const candidates = A.filter(
    entries,
    (entry) => Str.endsWith(".ts")(entry) || Str.endsWith(".mjs")(entry) || Str.endsWith(".json")(entry)
  );
  const files = yield* Effect.filter(candidates, (entry) =>
    fs.stat(path.join(absolute, entry)).pipe(Effect.map((entryInfo) => entryInfo.type === "File"))
  );
  return A.map(files, (entry) => `${source}/${entry}`);
});

/**
 * Digest documentation config, plugin source and the installed dependency lock.
 *
 * **Details**
 * Package lint caches are owned by Turbo. Root oxlint does not use a persistent
 * result cache; this digest records the documentation inputs for plan consumers.
 * Missing inputs yield the unkeyed sentinel.
 *
 * **Example** (Identify documentation inputs)
 * ```ts
 * import { rootDocsCacheKey } from "@beep/repo-cli/commands/Quality"
 * import * as Effect from "effect/Effect"
 * console.log(Effect.isEffect(rootDocsCacheKey("/repo")))
 * ```
 * @param repoRoot - Repository root directory.
 * @returns A deterministic input digest.
 * @category utilities
 * @since 0.0.0
 */
export const rootDocsCacheKey = Effect.fn("QualityTasks.rootDocsCacheKey")(
  function* (repoRoot: string) {
    const fs = yield* FileSystem.FileSystem;
    const crypto = yield* Digest.Digest;
    const forEach7 = yield* Effect.forEach(
      rootDocsCacheKeySources,
      (source) => listRootDocsCacheKeyFiles(repoRoot, source),
      { concurrency: 1 }
    );
    const files = pipe(forEach7, A.flatten, A.sort(Order.String));
    const parts = yield* Effect.forEach(
      files,
      (file) => fs.readFileString(`${repoRoot}/${file}`).pipe(Effect.map((content) => `${file}\0${content}\0`)),
      { concurrency: 1 }
    );
    const digest = yield* crypto.digest(Digest.sha256, new TextEncoder().encode(A.join(parts, "")));
    return Str.slice(0, 16)(Hex.encode(digest));
  },
  Effect.orElseSucceed(() => UNKEYED_ROOT_DOCS_CACHE)
);

// The Stage-2 knowledge doctor runs wherever the semantic delta runs (hosted full scope, and every
// changed-scope plan with its base). `doctor ci` stays report-only (exit 0 on findings) until the
// merge-base tracks the sealed baseline the CI mint opens; a branch touching the baseline or
// promotions gets the gate and its seal guard even before then. Under the gate only promoted kinds
// and governance findings block (K24). A local full-scope plan leaves it to the hosted plan.
const knowledgeDoctorPolicySteps = (repoRoot: string, base: string | undefined, hosted: boolean) =>
  O.match(O.fromUndefinedOr(base), {
    onNone: () => (hosted ? [repoCliStep(repoRoot, "knowledge:doctor", ["knowledge", "doctor", "ci"])] : []),
    onSome: (ref) => [repoCliStep(repoRoot, "knowledge:doctor", ["knowledge", "doctor", "ci", "--base", ref])],
  });

type LintPolicyPlanOptions = {
  readonly docsConfig?: string | undefined;
  readonly targets?: LintPolicyAffectedTargets | undefined;
  readonly requiredContexts?: ReadonlyArray<string> | undefined;
};

const tasksLeftToRequiredLanes = (hosted: boolean, options: LintPolicyPlanOptions): ReadonlyArray<string> => {
  const required = hosted ? (options.requiredContexts ?? A.empty<string>()) : A.empty<string>();
  return A.flatMap(requiredLanePolicyTasks, ({ context, tasks }) =>
    A.contains(required, context) ? tasks : A.empty<string>()
  );
};

const BranchProtectionContexts = S.Struct({ requiredStatusChecks: S.Array(S.NonEmptyString) });
const decodeBranchProtectionContexts = S.decodeUnknownEffect(S.fromJsonString(BranchProtectionContexts));

const readRequiredContexts = Effect.fn("QualityTasks.readRequiredContexts")(function* (
  repoRoot: string,
  hosted: boolean
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const file = path.join(repoRoot, "standards", "branch-protection-contexts.json");
  const message = `Cannot read the branch-protection contexts snapshot: ${file}`;
  const present = hosted && (yield* fs.exists(file).pipe(QualityTaskConfigurationError.mapError(message)));
  if (!present) return A.empty<string>();
  const decoded = yield* fs
    .readFileString(file)
    .pipe(Effect.flatMap(decodeBranchProtectionContexts), QualityTaskConfigurationError.mapError(message));
  return decoded.requiredStatusChecks;
});

type LintPolicyStage = A.NonEmptyReadonlyArray<QualityTaskStep>;

const withPolicyCaptureTimeout = (step: QualityTaskStep): QualityTaskStep =>
  QualityTaskStep.make({ ...step, captureTimeoutMillis: QUALITY_CAPTURE_TIMEOUT_MILLIS });

const policyStage = (...steps: A.NonEmptyReadonlyArray<QualityTaskStep>): LintPolicyStage =>
  A.map(steps, withPolicyCaptureTimeout);

// The test lane's own Turbo task is `package-test-typecheck` (uncached by tripwire
// ruling); the orchestrating command stays a repo-cli step.
const testTsgoStep = (repoRoot: string): QualityTaskStep =>
  repoCliStep(repoRoot, "quality:test-tsgo", ["quality", "test-tsgo"]);

type LintPolicyContext = {
  readonly docsConfig: string;
  readonly hosted: boolean;
  readonly plan: QualityConcurrencyPlan;
  readonly repoRoot: string;
  readonly sweeps: LintPolicySweeps;
  readonly tasksLeft: ReadonlyArray<string>;
};

const longPoleSteps = ({ plan, repoRoot }: LintPolicyContext, base?: string): LintPolicyStage => [
  policyLintTurboStep(repoRoot, "lint:schema-first", ["lint:schema-first"], base, plan, 1),
  policyLintTurboStep(repoRoot, "lint:opaque-roundtrips", ["lint:opaque-roundtrips"], undefined, plan, 1),
];

const lawsSweepSteps = (repoRoot: string): ReadonlyArray<QualityTaskStep> =>
  A.map(lawsSweepShards, (shard) =>
    repoCliStep(repoRoot, `lint:laws:${shard}`, ["lint", "laws", "--all-packages", "--shard", shard])
  );

const fullScopeTailSteps = ({ docsConfig, plan, repoRoot, sweeps }: LintPolicyContext): LintPolicyStage => [
  bunxStep(repoRoot, "lint:jsdoc", rootDocsArgs(docsConfig, plan)),
  ...optionalQualityTaskStep({
    enabled: sweeps.deprecatedApis === "oxlint",
    step: () => repoCliStep(repoRoot, "lint:deprecated-apis", ["lint", "deprecated-apis", "--full"]),
  }),
  testTsgoStep(repoRoot),
];

const fullScopeRollbackStages = ({ plan, repoRoot, sweeps }: LintPolicyContext): ReadonlyArray<LintPolicyStage> =>
  sweeps.deprecatedApis === "oxlint" ? [] : [policyStage(deprecatedApisTurboStep(repoRoot, undefined, plan))];

const stagedFullScopeStages = (context: LintPolicyContext): ReadonlyArray<LintPolicyStage> => {
  const { hosted, plan, repoRoot, tasksLeft } = context;
  return [
    policyStage(policyLintTurboStep(repoRoot, "lint:policy:cheap", policyCheapTasks, undefined, plan)),
    policyStage(
      policyLintTurboStep(
        repoRoot,
        "lint:policy:medium",
        [...policyMediumTasks, ...fullScopeStateTasks(hosted, tasksLeft)],
        undefined,
        plan
      ),
      ...knowledgeDoctorPolicySteps(repoRoot, undefined, hosted)
    ),
    policyStage(...fullScopeTailSteps(context)),
    ...fullScopeRollbackStages(context),
  ];
};

const abreastFullScopeStages = (context: LintPolicyContext): ReadonlyArray<LintPolicyStage> => {
  const { hosted, plan, repoRoot, tasksLeft } = context;
  const grouped = A.difference(
    [...policyCheapTasks, ...policyMediumTasks, ...fullScopeStateTasks(hosted, tasksLeft)],
    ["lint:laws", ...policyLongPoleTasks]
  );
  return [
    policyStage(
      ...longPoleSteps(context),
      ...lawsSweepSteps(repoRoot),
      policyLintTurboStep(
        repoRoot,
        "lint:policy:medium",
        grouped,
        undefined,
        plan,
        plan.policyLint - A.length(policyLongPoleTasks)
      ),
      ...knowledgeDoctorPolicySteps(repoRoot, undefined, hosted),
      ...fullScopeTailSteps(context)
    ),
    ...fullScopeRollbackStages(context),
  ];
};

const targetArgs = (targets: ReadonlyArray<string>): ReadonlyArray<string> =>
  A.flatMap(targets, (target) => ["--target", target]);

const lawsTargetsStep = (repoRoot: string, label: string, targets: ReadonlyArray<string>): QualityTaskStep =>
  repoCliStep(repoRoot, label, ["lint", "laws", ...targetArgs(targets)]);

const changedScopeLawsSteps = (
  repoRoot: string,
  targets: O.Option<LintPolicyAffectedTargets>
): ReadonlyArray<QualityTaskStep> =>
  O.match(targets, {
    onNone: A.empty<QualityTaskStep>,
    onSome: ({ laws }) =>
      A.length(laws) > LAWS_TARGETS_PER_PROCESS
        ? A.map(lawsSweepShards, (shard, half) =>
            lawsTargetsStep(
              repoRoot,
              `lint:laws:${shard}`,
              A.filter(laws, (_, index) => index % 2 === half)
            )
          )
        : optionalQualityTaskStep({
            enabled: A.isReadonlyArrayNonEmpty(laws),
            step: () => lawsTargetsStep(repoRoot, "lint:laws", laws),
          }),
  });

const changedScopeDocsSteps = (
  { docsConfig, plan, repoRoot }: LintPolicyContext,
  targets: O.Option<LintPolicyAffectedTargets>
) =>
  O.match(targets, {
    onNone: A.empty<QualityTaskStep>,
    onSome: ({ jsdoc }) =>
      optionalQualityTaskStep({
        enabled: A.isReadonlyArrayNonEmpty(jsdoc),
        step: () => bunxStep(repoRoot, "lint:jsdoc", affectedDocsArgs(docsConfig, jsdoc, plan)),
      }),
  });

type ChangedScopeDeprecatedApis = {
  readonly abreast: ReadonlyArray<QualityTaskStep>;
  readonly wholeWidth: ReadonlyArray<QualityTaskStep>;
};

const changedScopeDeprecatedApis = (
  { plan, repoRoot, sweeps }: LintPolicyContext,
  base: string,
  targets: O.Option<LintPolicyAffectedTargets>
): ChangedScopeDeprecatedApis =>
  O.match(
    O.filter(targets, () => sweeps.deprecatedApis === "oxlint"),
    {
      onNone: () => ({ abreast: [], wholeWidth: [deprecatedApisTurboStep(repoRoot, base, plan)] }),
      onSome: ({ deprecatedApis }) => ({
        abreast: optionalQualityTaskStep({
          enabled: A.isReadonlyArrayNonEmpty(deprecatedApis),
          step: () =>
            repoCliStep(repoRoot, "lint:deprecated-apis", ["lint", "deprecated-apis", ...targetArgs(deprecatedApis)]),
        }),
        wholeWidth: [],
      }),
    }
  );

type ChangedScopeGraphs = {
  readonly affectedTasks: ReadonlyArray<string>;
  readonly plannedElsewhere: ReadonlyArray<string>;
  readonly width: number;
};

const changedScopeGraphSteps = (
  { plan, repoRoot, tasksLeft }: LintPolicyContext,
  base: string,
  { affectedTasks, plannedElsewhere, width }: ChangedScopeGraphs
): readonly [medium: QualityTaskStep, state: QualityTaskStep] => {
  const stateWidth = N.clamp(width - 2, { minimum: 1, maximum: POLICY_UNSCOPED_STATE_MAX_WIDTH });
  const mediumWidth = width < 3 ? width : width - stateWidth;
  const omitted = [...tasksLeft, ...plannedElsewhere];
  const mediumTasks = A.difference([...affectedTasks, "lint:jsdoc:root", ...policyCachedStateTasks], omitted);
  const stateTasks = A.difference(policyUnscopedStateTasks, omitted);
  return [
    policyLintTurboStep(repoRoot, "lint:policy:medium", mediumTasks, base, plan, mediumWidth),
    withProofBase(policyLintTurboStep(repoRoot, "lint:policy:state", stateTasks, undefined, plan, stateWidth), base),
  ];
};

const stagedChangedScopeStages = (
  context: LintPolicyContext,
  base: string,
  targets: O.Option<LintPolicyAffectedTargets>
): ReadonlyArray<LintPolicyStage> => {
  const { hosted, plan, repoRoot } = context;
  const [medium, state] = changedScopeGraphSteps(context, base, {
    affectedTasks: [...policyMediumTasks, ...(O.isNone(targets) ? ["lint:jsdoc"] : [])],
    plannedElsewhere: [],
    width: plan.policyLint,
  });
  const doctor = knowledgeDoctorPolicySteps(repoRoot, base, hosted);
  const deprecatedApis = changedScopeDeprecatedApis(context, base, targets);
  const tail = [
    ...changedScopeDocsSteps(context, targets),
    ...deprecatedApis.abreast,
    ...deprecatedApis.wholeWidth,
    testTsgoStep(repoRoot),
  ];
  return [
    policyStage(policyLintTurboStep(repoRoot, "lint:policy:cheap", policyCheapTasks, base, plan)),
    ...(plan.policyLint < 3
      ? [policyStage(medium), policyStage(state), ...A.map(doctor, (step) => policyStage(step))]
      : [policyStage(medium, state, ...doctor)]),
    ...A.map(tail, (step) => policyStage(step)),
  ];
};

const abreastChangedScopeStages = (
  context: LintPolicyContext,
  base: string,
  targets: O.Option<LintPolicyAffectedTargets>
): ReadonlyArray<LintPolicyStage> => {
  const { hosted, plan, repoRoot } = context;
  const graphs = changedScopeGraphSteps(context, base, {
    affectedTasks: [...policyCheapTasks, ...policyMediumTasks, ...(O.isNone(targets) ? ["lint:jsdoc"] : [])],
    plannedElsewhere: [...policyLongPoleTasks, ...(O.isSome(targets) ? ["lint:laws"] : [])],
    width: plan.policyLint - A.length(policyLongPoleTasks),
  });
  const deprecatedApis = changedScopeDeprecatedApis(context, base, targets);
  return [
    policyStage(
      ...longPoleSteps(context, base),
      ...changedScopeLawsSteps(repoRoot, targets),
      ...graphs,
      ...knowledgeDoctorPolicySteps(repoRoot, base, hosted),
      ...changedScopeDocsSteps(context, targets),
      ...deprecatedApis.abreast,
      testTsgoStep(repoRoot)
    ),
    ...A.map(deprecatedApis.wholeWidth, (step) => policyStage(step)),
  ];
};

const runsPolicyStepsAbreast = ({ hosted, plan }: LintPolicyContext): boolean =>
  hosted && QualityHardwareProfile.is.ci(plan.profile) && plan.policyLint >= HOSTED_ABREAST_POLICY_LINT_WIDTH;

// The overlay, test-typecheck, effect-vitest and JSDoc ratchet checks are root Turbo
// tasks (cached, fingerprint-closed) inside the medium and state phases; the JSDoc ratchet
// depends on the inventory task, so Turbo's `--continue=dependencies-successful` skips the
// compare whenever the inventory phase is red instead of a label-keyed rule here. The
// documentation input digest stays a plan input for consumers; the argv does not carry it.
const rootRepoLintPolicyStages = (
  repoRoot: string,
  base: string | undefined,
  sweeps: LintPolicySweeps,
  hosted: boolean,
  _docsCacheKey: string,
  plan: QualityConcurrencyPlan = localQualityConcurrencyPlan(),
  options: LintPolicyPlanOptions = {}
): ReadonlyArray<LintPolicyStage> => {
  const context: LintPolicyContext = {
    docsConfig: options.docsConfig ?? DOCS_OXLINT_CONFIG,
    hosted,
    plan,
    repoRoot,
    sweeps,
    tasksLeft: tasksLeftToRequiredLanes(hosted, options),
  };
  const abreast = runsPolicyStepsAbreast(context);
  const targets = O.fromUndefinedOr(options.targets);
  return O.match(O.fromUndefinedOr(base), {
    onNone: () => (abreast ? abreastFullScopeStages(context) : stagedFullScopeStages(context)),
    onSome: (ref) =>
      abreast ? abreastChangedScopeStages(context, ref, targets) : stagedChangedScopeStages(context, ref, targets),
  });
};

const rootRepoLintPolicySteps = (
  repoRoot: string,
  _files: ReadonlyArray<string> | undefined,
  base: string | undefined,
  sweeps: LintPolicySweeps,
  hosted: boolean,
  docsCacheKey: string,
  plan: QualityConcurrencyPlan = localQualityConcurrencyPlan(),
  options: LintPolicyPlanOptions = {}
): ReadonlyArray<QualityTaskStep> =>
  A.flatten(rootRepoLintPolicyStages(repoRoot, base, sweeps, hosted, docsCacheKey, plan, options));

const stopsAfterCheapRed = (step: QualityTaskStep, collectAll: boolean, result: QualityTaskStepOutput): boolean =>
  !collectAll && step.label === "lint:policy:cheap" && result.exitCode !== 0;

const runPolicyStage = Effect.fn("QualityTasks.runPolicyStage")(function* (
  stage: LintPolicyStage,
  environmentHealth: TurboEnvironmentHealthReport
) {
  const resolved = yield* Effect.forEach(stage, (step) => withTurboSecretSession(step, environmentHealth), {
    concurrency: 1,
  });
  yield* Effect.forEach(
    stage,
    (step) => Console.log(`[beep-cli] ${step.label}: ${commandText(step.command, step.args)}`),
    { concurrency: 1, discard: true }
  );
  const results = yield* Effect.forEach(resolved, collectTimedStepOutput, { concurrency: "unbounded" });
  yield* Effect.forEach(results, renderStepOutput, { concurrency: 1, discard: true });
  return results;
});

const runPolicyStages = Effect.fn("QualityTasks.runPolicyStages")(function* (
  stages: ReadonlyArray<LintPolicyStage>,
  collectAll: boolean,
  environmentHealth: TurboEnvironmentHealthReport = TurboEnvironmentHealthReport.Enum.step
) {
  const results = A.empty<QualityTaskStepOutput>();
  yield* Console.log(`[beep-cli] lint:policy: running ${A.length(A.flatten(stages))} ordered step(s)`);
  for (const stage of stages) {
    const stageResults = yield* runPolicyStage(stage, environmentHealth);
    A.appendAllInPlace(results, stageResults);
    if (A.some(A.zip(stage, stageResults), ([step, result]) => stopsAfterCheapRed(step, collectAll, result))) {
      yield* failQualityTaskGroup("lint:policy", failedStepOutputs(results));
    }
  }
  yield* failQualityTaskGroup("lint:policy", failedStepOutputs(results));
});

/**
 * Build the repo-wide root lint policy subprocess steps.
 *
 * **Example** (Run a quality task)
 *
 * ```ts
 * import { rootLintPolicyStepsForTesting } from "@beep/repo-cli/commands/Quality"
 *
 * console.log(rootLintPolicyStepsForTesting("/repo").map((step) => step.label))
 * ```
 *
 * @param repoRoot - Repository root directory.
 * @param files - Compatibility input; Turbo now owns file selection from the caller base.
 * @param base - Caller base for affected Turbo tasks; omitted for full scope.
 * @param sweeps - Explicit sweep selection; pure test plans default to oxlint.
 * @param hosted - Whether the plan is a hosted (CI) plan; a local full-scope plan leaves the
 *   git-delta knowledge checks and the report-only knowledge doctor to the hosted run. Defaults to
 *   the live CI detection.
 * @param docsCacheKey - Documentation input digest; the runtime digests the docs
 *   configuration sources, a pure plan carries `unkeyed`.
 * @param options - Runtime-resolved documentation config and Turbo target probe; a pure plan
 *   lints with the source docs config and keeps the per-package documentation tasks.
 * @returns Planned subprocess steps for policy-only lint verification.
 * @category utilities
 * @since 0.0.0
 */
export const rootLintPolicyStepsForTesting: {
  (
    files?: ReadonlyArray<string>,
    base?: string,
    sweeps?: LintPolicySweeps,
    hosted?: boolean,
    docsCacheKey?: string,
    options?: LintPolicyPlanOptions
  ): (repoRoot: string) => ReadonlyArray<QualityTaskStep>;
  (
    repoRoot: string,
    files?: ReadonlyArray<string>,
    base?: string,
    sweeps?: LintPolicySweeps,
    hosted?: boolean,
    docsCacheKey?: string,
    options?: LintPolicyPlanOptions
  ): ReadonlyArray<QualityTaskStep>;
} = dual(
  (args: IArguments) => P.isString(args[0]),
  (
    repoRoot: string,
    files?: ReadonlyArray<string>,
    base?: string,
    sweeps = oxlintPolicySweeps,
    hosted = isCiSync(),
    docsCacheKey = UNKEYED_ROOT_DOCS_CACHE,
    options: LintPolicyPlanOptions = {}
  ): ReadonlyArray<QualityTaskStep> =>
    rootRepoLintPolicySteps(repoRoot, files, base, sweeps, hosted, docsCacheKey, localQualityConcurrencyPlan(), options)
);

type LintPolicyStagesRequest = LintPolicyPlanOptions & {
  readonly plan?: QualityConcurrencyPlan | undefined;
  readonly base?: string | undefined;
  readonly hosted?: boolean | undefined;
  readonly sweeps?: LintPolicySweeps | undefined;
};

/**
 * Build the repo-wide root lint policy plan as ordered stages of abreast steps.
 *
 * **Details**
 *
 * A base means a scoped local run and no base means full scope. Policy lint
 * takes its width from the concurrency plan (`BEEP_QUALITY_CHECK_CONCURRENCY`
 * over the profile's policy budget), and graphs running abreast split it.
 * Stages run in order and the steps of one stage run abreast.
 *
 * A local full-scope plan leaves the uncached git-delta checks and the knowledge
 * doctor to the hosted plan and to a changed-scope run with a base. Changed scope
 * splits the state phase: certified cached tasks join the affected medium graph,
 * while git-delta, clock and uncertified checks stay unfiltered in a graph
 * running abreast of it. A hosted plan whose ruleset snapshot requires
 * `JSDoc Ratchet` leaves the JSDoc inventory and ratchet to that lane, and one
 * whose snapshot requires `Repo Sanity` leaves the home path law to that lane; a
 * local plan, a pure plan and a hosted plan without the snapshot keep all three.
 *
 * With a Turbo target probe, the changed-scope documentation and deprecated-API
 * lint each run as one root oxlint process over the selected directories, and an
 * empty selection plans no step; a pure plan keeps the per-package tasks. The
 * knowledge doctor runs wherever the semantic delta runs. The full sweep's tail
 * runs the root documentation lint, the deprecated-API sweep and the test-file
 * typecheck abreast, while the Turbo rollback sweep takes the whole width in a
 * stage of its own.
 *
 * A hosted plan on a runner wide enough for six Turbo slots puts every step in
 * one stage: the two longest scans start first in graphs of their own, the
 * package laws run as `beep lint laws` processes over the packages the scope
 * selects, and the remaining tasks share one graph (two for a changed scope).
 * It plans the same checks as the staged form.
 *
 * **Example** (Inspect the changed-scope stages)
 *
 * ```ts
 * import { rootLintPolicyStagesForTesting } from "@beep/repo-cli/test/Quality"
 *
 * const stages = rootLintPolicyStagesForTesting("/repo", { base: "origin/main", hosted: true })
 * console.log(stages.map((stage) => stage.map((step) => step.label)))
 * ```
 *
 * @param repoRoot - Repository root directory.
 * @param request - Scope base (omitted for full scope), hosted posture (defaults to the live CI
 *   detection), sweep selection (defaults to the oxlint sweep), documentation config and Turbo
 *   target probe, with an optional concurrency plan for deterministic profile tests.
 * @returns The plan's stages; each stage's steps run abreast.
 * @category utilities
 * @since 0.0.0
 */
export const rootLintPolicyStagesForTesting: {
  (request: LintPolicyStagesRequest): (repoRoot: string) => ReadonlyArray<ReadonlyArray<QualityTaskStep>>;
  (repoRoot: string, request: LintPolicyStagesRequest): ReadonlyArray<ReadonlyArray<QualityTaskStep>>;
} = dual(
  2,
  (repoRoot: string, request: LintPolicyStagesRequest): ReadonlyArray<ReadonlyArray<QualityTaskStep>> =>
    rootRepoLintPolicyStages(
      repoRoot,
      request.base,
      request.sweeps ?? oxlintPolicySweeps,
      request.hosted ?? isCiSync(),
      UNKEYED_ROOT_DOCS_CACHE,
      request.plan ?? localQualityConcurrencyPlan(),
      request
    )
);

// Turbo's dry-run plan carries every task's input hash map (tens of MiB on this graph), so the
// probe reads stdout under its own bound instead of the step output bound.
const LINT_POLICY_TARGET_PROBE_BOUND = OutputBound.make({
  maxChars: 512 * 1024 * 1024,
  truncatedNotice: "\n[beep-cli] lint:policy:targets: dry-run plan truncated",
});

const lintPolicyTargetProbeArgs = (): ReadonlyArray<string> => [
  "turbo",
  "run",
  ...LINT_POLICY_TARGET_TASKS,
  "--affected",
  "--dry=json",
  "--cache=local:r",
];

const probeLintPolicyAffectedTargets = Effect.fn("QualityTasks.probeLintPolicyAffectedTargets")(function* (
  repoRoot: string,
  base: string
) {
  const args = lintPolicyTargetProbeArgs();
  yield* Console.log(`[beep-cli] lint:policy:targets: TURBO_SCM_BASE=${base} ${commandText("bunx", args)}`);
  const probe = yield* runCaptured({
    command: "bunx",
    args,
    cwd: repoRoot,
    env: { TURBO_SCM_BASE: base },
    extendEnv: true,
    source: "stdout",
    bound: LINT_POLICY_TARGET_PROBE_BOUND,
  }).pipe(
    QualityTaskConfigurationError.mapError("Failed to spawn the lint policy target probe."),
    Effect.filterOrFail(
      (result) => result.exitCode === 0 && !result.truncated,
      (result) =>
        QualityTaskConfigurationError.new(
          result.truncated
            ? "The lint policy target probe exceeded its capture bound."
            : `The lint policy target probe exited with code ${result.exitCode}.`
        )
    ),
    Effect.flatMap((result) => lintPolicyAffectedTargetsFromDryRun(result.output)),
    Effect.tapError((error) =>
      Console.log(`[beep-cli] lint:policy:targets: ${error.message} Keeping the per-package Turbo tasks.`)
    ),
    Effect.option
  );
  yield* O.match(probe, {
    onNone: () => Effect.void,
    onSome: ({ jsdoc, deprecatedApis, laws }) =>
      Console.log(
        `[beep-cli] lint:policy:targets: lint:jsdoc ${A.length(jsdoc)} package(s), lint:deprecated-apis ${A.length(deprecatedApis)} package(s), lint:laws ${A.length(laws)} package(s)`
      ),
  });
  return probe;
});

const LINT_POLICY_SCOPE_LOGGED_ESCALATIONS = 10;

const lintPolicyScopeLine = (scope: LintPolicyScope): string =>
  LintPolicyScope.match(scope, {
    affected: ({ changedFileCount }) => `changed (${changedFileCount} files)`,
    full: ({ escalations }) =>
      A.match(escalations, {
        onEmpty: () => "full",
        onNonEmpty: (all) => {
          const shown = A.map(
            A.take(all, LINT_POLICY_SCOPE_LOGGED_ESCALATIONS),
            ({ trigger, path }) => `${trigger} ${path}`
          );
          const hidden = A.length(all) - A.length(shown);
          return `full (escalated: ${A.join(shown, "; ")}${hidden > 0 ? `; +${hidden} more` : ""})`;
        },
      }),
  });

const runRootLintPolicyTaskInternal = Effect.fn("QualityTasks.runRootLintPolicyTask")(function* (
  full: boolean,
  base: string
): Effect.fn.Return<void, QualityTaskError, QualityTaskEnvironment> {
  const path = yield* Path.Path;
  const cwd = path.resolve(process.cwd());
  const repoRoot = yield* findRepoRoot(cwd);
  const sweeps = yield* readLintPolicySweeps(repoRoot);
  const scope = full ? LintPolicyFullScope.make({ escalations: [] }) : yield* resolveLintPolicyScope(repoRoot, base);
  yield* Console.log(`[beep-cli] lint:policy: scope=${lintPolicyScopeLine(scope)}`);
  const runFull = scope._tag === "full";
  const targets = runFull ? O.none() : yield* probeLintPolicyAffectedTargets(repoRoot, base);
  const docsConfig = yield* prepareDocsOxlintConfig(repoRoot);
  const docsCacheKey = yield* rootDocsCacheKey(repoRoot);
  const plan = yield* qualityConcurrencyPlan;
  const requiredContexts = yield* readRequiredContexts(repoRoot, isCiSync());
  yield* runPolicyStages(
    rootRepoLintPolicyStages(repoRoot, runFull ? undefined : base, sweeps, isCiSync(), docsCacheKey, plan, {
      docsConfig,
      targets: O.getOrUndefined(targets),
      requiredContexts,
    }),
    runFull || isCiSync()
  );
});

/**
 * Run the root lint policy battery (changed-scope by default, full on demand).
 *
 * **Details**
 *
 * Full-scope and hosted runs collect every failure; only a local changed-scope
 * run stops after a red cheap phase. Each stage announces every command line
 * before it starts and renders outputs in plan order once it finishes, so steps
 * running abreast never interleave. When the Turbo target probe fails, the
 * per-package `lint:jsdoc`, `lint:deprecated-apis` and `lint:laws` tasks run
 * instead; they are slower but select the same packages. On a hosted run, an
 * unreadable or malformed ruleset snapshot fails the lane.
 *
 * **Example** (Use runRootLintPolicyTask)
 *
 * ```ts
 * import { runRootLintPolicyTask } from "@beep/repo-cli/commands/Quality"
 * import * as Effect from "effect/Effect"
 *
 * const program = runRootLintPolicyTask(false)
 * console.log(Effect.isEffect(program))
 * ```
 *
 * @param full - Run the full-repo sweep instead of the changed-scope default; the
 *   command decides this from `--full` or `CI`, so the task never reads the environment.
 * @param base - Caller base for changed files and affected Turbo tasks.
 * @returns The lint policy battery effect.
 * @category tasks
 * @since 0.0.0
 */
export const runRootLintPolicyTask: {
  (full?: boolean): Effect.Effect<void, QualityTaskError, QualityTaskEnvironment>;
  (full: boolean, base: string): Effect.Effect<void, QualityTaskError, QualityTaskEnvironment>;
  (base: string): (full: boolean) => Effect.Effect<void, QualityTaskError, QualityTaskEnvironment>;
} = dual(
  (args: IArguments) => !P.isString(args[0]),
  (full = false, base = "origin/main") => runRootLintPolicyTaskInternal(full, base)
);

/**
 * Run the same bounded deprecated-API Turbo step used by the policy plan.
 *
 * **Example** (Build an affected deprecated-API check)
 *
 * ```ts
 * import { runRootDeprecatedApisTask } from "@beep/repo-cli/commands/Quality"
 * import * as Effect from "effect/Effect"
 * console.log(Effect.isEffect(runRootDeprecatedApisTask("origin/main"))) // true
 * ```
 *
 * @param base - Caller base for affected selection; omitted for a full Turbo sweep.
 * @category tasks
 * @since 0.0.0
 */
export const runRootDeprecatedApisTask = Effect.fn("QualityTasks.runRootDeprecatedApisTask")(function* (base?: string) {
  const repoRoot = yield* findRepoRoot();
  const qualityConcurrencyPlan8 = yield* qualityConcurrencyPlan;
  yield* runStep(deprecatedApisTurboStep(repoRoot, base, qualityConcurrencyPlan8));
});

const runsRootLintPolicy = (args: ReadonlyArray<string>, fix: boolean): boolean =>
  !fix && shouldRunLintRepoWideSteps(args);

const rootLintPolicyStages = (
  repoRoot: string,
  args: ReadonlyArray<string>,
  fix: boolean,
  docsConfig: string,
  plan: QualityConcurrencyPlan
): ReadonlyArray<LintPolicyStage> =>
  runsRootLintPolicy(args, fix)
    ? rootRepoLintPolicyStages(repoRoot, undefined, oxlintPolicySweeps, isCiSync(), UNKEYED_ROOT_DOCS_CACHE, plan, {
        docsConfig,
      })
    : A.empty<LintPolicyStage>();

const AGGREGATE_LINT_CONTINUE_ARG = "--continue=dependencies-successful";

const isTurboContinueArg = (arg: string): boolean => arg === "--continue" || Str.startsWith("--continue=")(arg);

const withAggregateLintContinue = (args: ReadonlyArray<string>): ReadonlyArray<string> =>
  A.some(args, isTurboContinueArg) ? args : A.prepend(args, AGGREGATE_LINT_CONTINUE_ARG);

const rootLintStages = (
  repoRoot: string,
  args: ReadonlyArray<string>,
  fix: boolean,
  docsConfig: string = DOCS_OXLINT_CONFIG,
  plan: QualityConcurrencyPlan = localQualityConcurrencyPlan()
): A.NonEmptyReadonlyArray<LintPolicyStage> => [
  A.of(
    fix
      ? boundedRootTurboStep(repoRoot, "lint:fix", ["lint:fix"], stripLintFixAggregateArgs(args), plan)
      : boundedRootTurboStep(repoRoot, "lint", ["lint"], withAggregateLintContinue(args), plan)
  ),
  ...rootLintPolicyStages(repoRoot, args, fix, docsConfig, plan),
];

// An interrupted sweep has no reader for the environment-health warning, and joining the probe from
// an uninterruptible finalizer would hold Ctrl-C until its `op` calls return.
const isInterruptOnlyExit = <A, E>(exit: Exit.Exit<A, E>): boolean =>
  Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause);

const runRootLintTask = Effect.fn("QualityTasks.runRootLintTask")(function* (
  repoRoot: string,
  args: ReadonlyArray<string>,
  fix: boolean
) {
  const strippedLintArgs = fix ? stripLintFixAggregateArgs(args) : args;
  if (fix && !shouldForceAggregateLintFix(args) && isUnscopedInvocation(strippedLintArgs)) {
    const files = yield* collectExistingWorkingTreeChangedFiles(repoRoot);
    if (A.isReadonlyArrayEmpty(files)) {
      yield* Console.log("[beep-cli] lint:fix: no changed files");
      return;
    }

    yield* runStep(lintFixChangedStep(repoRoot, files));
    return;
  }

  const plan = yield* qualityConcurrencyPlan;
  const docsConfig = runsRootLintPolicy(args, fix) ? yield* prepareDocsOxlintConfig(repoRoot) : DOCS_OXLINT_CONFIG;
  const stages = rootLintStages(repoRoot, args, fix, docsConfig, plan);
  if (A.length(stages) === 1) {
    yield* runStep(A.headNonEmpty(A.headNonEmpty(stages)));
    return;
  }

  // The `.env` health probe only prints a warning, yet inline it held the first Turbo step for a
  // whole-file `op run` plus one isolated probe per reference (perf plan P1). The sweep owns it
  // instead, and only when a step loads the local environment, the same condition under which a
  // step would probe. One cached probe is forked as the sweep starts. Every stage resolves its
  // sessions with `route`, so no step starts a second sweep while it is in flight (the EnvConfig
  // memo is written only when a probe finishes). The warning prints once from `onExit`, because
  // `runPolicyStages` fails a red sweep and a join placed after it would be skipped exactly when
  // the operator reads the log.
  if (!A.some(A.flatten(stages), loadsLocalEnvironment)) {
    yield* runPolicyStages(stages, true);
    return;
  }

  const environmentHealth = yield* Effect.cached(turboEnvironmentHealthWarnings(repoRoot, Bun.env));
  yield* Effect.forkScoped(environmentHealth);
  yield* Effect.onExit(runPolicyStages(stages, true, TurboEnvironmentHealthReport.Enum.route), (exit) =>
    isInterruptOnlyExit(exit) ? Effect.void : Effect.flatMap(environmentHealth, warnTurboEnvironmentHealth)
  );
}, Effect.scoped);

const rootAuditPackagesArgs = (args: ReadonlyArray<string>): ReadonlyArray<string> => ciFreshTurboArgs(args);

const rootAuditPackagesStaticSteps = (
  repoRoot: string,
  args: ReadonlyArray<string>,
  plan: QualityConcurrencyPlan = localQualityConcurrencyPlan()
): ReadonlyArray<QualityTaskStep> => [
  ...rootBuildSteps(repoRoot, args, plan),
  ...rootCheckSteps(repoRoot, args, plan),
  ...A.flatten(rootLintStages(repoRoot, args, false, undefined, plan)),
];

const rootAuditSteps = (
  repoRoot: string,
  args: ReadonlyArray<string>,
  plan: QualityConcurrencyPlan = localQualityConcurrencyPlan()
) => {
  const selection = parseRootAuditSelection(args);

  if (selection.mode === "packages") {
    return rootAuditPackagesStaticSteps(repoRoot, rootAuditPackagesArgs(selection.args), plan);
  }

  const auditArgs = selection.args;
  const scriptMode = pipe(
    A.head(auditArgs),
    O.getOrElse(() => "pre-push")
  );
  const scriptArgs = A.match(auditArgs, {
    onEmpty: () => ["pre-push"],
    onNonEmpty: () => auditArgs,
  });

  return [repoCliStep(repoRoot, `audit:${scriptMode}`, ["quality", "github-checks", ...scriptArgs])];
};

const runRootAuditPackagesTask = Effect.fn("QualityTasks.runRootAuditPackagesTask")(function* (
  repoRoot: string,
  args: ReadonlyArray<string>
) {
  const graphArgs = rootAuditPackagesArgs(args);
  const plan = yield* qualityConcurrencyPlan;
  yield* runStreamingStepGroup("audit", [
    ...rootBuildSteps(repoRoot, graphArgs, plan),
    ...rootCheckSteps(repoRoot, graphArgs, plan),
  ]);
  yield* runRootTestTask(repoRoot, graphArgs);
  yield* runRootLintTask(repoRoot, graphArgs, false);
});

const invocationArgs = (invocation: QualityTaskInvocation): ReadonlyArray<string> =>
  invocation.args ?? A.empty<string>();
const invocationFix = (invocation: QualityTaskInvocation): boolean => invocation.fix ?? false;

const rootStepsFor = (
  repoRoot: string,
  invocation: QualityTaskInvocation,
  plan: QualityConcurrencyPlan = localQualityConcurrencyPlan()
): ReadonlyArray<QualityTaskStep> =>
  pipe(invocation, (current) =>
    Match.type<QualityTaskName>().pipe(
      Match.when("build", () => rootBuildSteps(repoRoot, invocationArgs(current), plan)),
      Match.when("check", () => rootCheckSteps(repoRoot, invocationArgs(current), plan)),
      Match.when("lint", () =>
        A.flatten(rootLintStages(repoRoot, invocationArgs(current), invocationFix(current), undefined, plan))
      ),
      Match.when("audit", () => rootAuditSteps(repoRoot, invocationArgs(current), plan)),
      Match.whenOr("test", "coverage", A.empty<QualityTaskStep>),
      Match.exhaustive
    )(current.task)
  );

/**
 * Build root quality task subprocess steps. Exposed for focused unit tests.
 *
 * **Details**
 *
 * Only `build`, `check`, `lint`, and `audit` have a static plan; `test` and
 * `coverage` return no steps because their runners plan at run time. The
 * package `audit` plan lists its build, check and lint steps; its test lane is
 * run-time planned like `test`.
 *
 * `check` owns only the tsgo smoke canary: `lint:tsgo-rules` and the test-file
 * typecheck belong to the lint-policy plan, so run
 * `bun run beep quality test-tsgo` directly for a check-only session. The root
 * `audit` is the four cached graphs in order (build, check, test, lint), not a
 * per-package `audit` script; CI forces every graph fresh and a local run reuses
 * caches.
 *
 * **Example** (Run a quality task)
 *
 * ```ts
 * import { rootQualityStepsForTesting } from "@beep/repo-cli/commands/Quality"
 * import { QualityTaskInvocation } from "@beep/repo-cli/commands/Quality/Tasks"
 *
 * const steps = rootQualityStepsForTesting(
 *   "/repo",
 *   QualityTaskInvocation.make({ task: "check", args: [], fix: false })
 * )
 * console.log(steps.length > 0) // true
 * ```
 *
 * @param repoRoot - Repository root directory.
 * @param invocation - Parsed quality invocation.
 * @returns Planned subprocess steps.
 * @category utilities
 * @since 0.0.0
 */
export const rootQualityStepsForTesting: {
  (repoRoot: string, invocation: QualityTaskInvocation): ReadonlyArray<QualityTaskStep>;
  (invocation: QualityTaskInvocation): (repoRoot: string) => ReadonlyArray<QualityTaskStep>;
} = dual(
  2,
  (repoRoot: string, invocation: QualityTaskInvocation): ReadonlyArray<QualityTaskStep> =>
    rootStepsFor(repoRoot, invocation)
);

const requestsSerialTurbo = (args: ReadonlyArray<string>): boolean => A.contains(args, SERIAL_TURBO_CONCURRENCY_ARG);

const coverageShardedSteps = (
  repoRoot: string,
  packageNames: ReadonlyArray<string>,
  passthroughArgs: ReadonlyArray<string>,
  writeBaseline: boolean,
  prebuildFilterArgs: ReadonlyArray<string>,
  serial: boolean,
  plan: QualityConcurrencyPlan
): readonly [QualityTaskStep, ...ReadonlyArray<QualityTaskStep>] => {
  // A shard count above the owner count leaves empty shards; an empty shard
  // would hand turbo a filter-less `coverage` run over the whole workspace.
  const shards = pipe(
    planCoverageFullShards(packageNames, COVERAGE_FULL_SHARD_COUNT),
    A.filter((shard) => A.isReadonlyArrayNonEmpty(shard.packageNames))
  );

  return [
    turboStep(
      repoRoot,
      "coverage:prebuild",
      ["build"],
      [
        serial
          ? SERIAL_TURBO_CONCURRENCY_ARG
          : isCiSync()
            ? CI_TURBO_CONCURRENCY_ARG
            : localCoverageTurboConcurrencyArg(CI_TURBO_CONCURRENCY, plan),
        "--summarize",
        ...prebuildFilterArgs,
        ...passthroughArgs,
      ]
    ),
    ...A.map(shards, (shard) =>
      coverageFullShardStep(repoRoot, shard.index, shard.packageNames, passthroughArgs, writeBaseline, plan)
    ),
  ];
};

const coverageFullSteps = (
  repoRoot: string,
  packageNames: ReadonlyArray<string>,
  args: ReadonlyArray<string>,
  plan: QualityConcurrencyPlan = localQualityConcurrencyPlan()
): readonly [QualityTaskStep, ...ReadonlyArray<QualityTaskStep>] =>
  coverageShardedSteps(
    repoRoot,
    packageNames,
    coverageFullPassthroughArgs(args),
    A.some(args, isCoverageWriteBaselineArg),
    packageFilterArgs(packageNames),
    requestsSerialTurbo(args),
    plan
  );

const packageFilterArgs: (packageNames: ReadonlyArray<string>) => ReadonlyArray<string> = A.map(
  (packageName: string) => `--filter=${packageName}`
);

const coverageSelectedShardedSteps = (
  repoRoot: string,
  options: CoverageTaskOptions,
  plan: QualityConcurrencyPlan
): readonly [QualityTaskStep, ...ReadonlyArray<QualityTaskStep>] =>
  coverageShardedSteps(
    repoRoot,
    options.expectedPackageNames,
    coverageFullPassthroughArgs(options.args),
    options.writeBaseline,
    packageFilterArgs(options.expectedPackageNames),
    requestsSerialTurbo(options.args),
    plan
  );

// Baseline writes and ratchet checks must use the same worker topology. Repo-cli
// deliberately changes file parallelism in the weighted executor; falling back
// to Turbo's local scheduling therefore produces a different per-file V8
// coverage snapshot that the writer's own baseline cannot satisfy.
const usesShardedCoverageExecutor = (_hosted: boolean, _writeBaseline: boolean): boolean => true;

const isWideSelectedCoverage = (options: CoverageTaskOptions): boolean =>
  options.scoped &&
  A.isReadonlyArrayNonEmpty(options.expectedPackageNames) &&
  coverageScopeWeightSeconds(options.expectedPackageNames) > COVERAGE_SELECTED_SINGLE_RUN_MAX_WEIGHT_SECONDS;

const coverageSelectedSteps = (
  repoRoot: string,
  options: CoverageTaskOptions,
  shardedExecutor: boolean,
  plan: QualityConcurrencyPlan = localQualityConcurrencyPlan()
): readonly [QualityTaskStep, ...ReadonlyArray<QualityTaskStep>] =>
  shardedExecutor && (options.writeBaseline || isWideSelectedCoverage(options))
    ? coverageSelectedShardedSteps(repoRoot, options, plan)
    : [coverageStep(repoRoot, options, plan)];

/**
 * Build the steps a planned selected coverage scope executes.
 *
 * **Details**
 *
 * Narrow ratchet selections stay one Turbo invocation. Baseline writes and
 * selections whose planner weight exceeds the single-invocation budget run
 * like the full lane: one prebuild filtered to the selected owners, then
 * weighted `--only` shards with verifier-equivalent Vitest worker counts.
 *
 * **Example** (Inspect a narrow selection)
 *
 * ```ts
 * import { coverageSelectedStepsForTesting } from "@beep/repo-cli/test/Quality"
 *
 * const steps = coverageSelectedStepsForTesting("/repo", ["@beep/types"], [], { hosted: true, writeBaseline: false })
 * console.log(steps.length) // 1
 * ```
 *
 * @param repoRoot - Repository root directory.
 * @param packageNames - Exact selected coverage owners, dependents included.
 * @param args - Turbo arguments the planner already resolved for the selection.
 * @param options - Whether the run is hosted (`CI=true` in production) and whether it regenerates the baseline.
 * @returns One ratchet step, or a prebuild step followed by the selected shards.
 * @category testing
 * @since 0.0.0
 */
export const coverageSelectedStepsForTesting: {
  (
    packageNames: ReadonlyArray<string>,
    args: ReadonlyArray<string>,
    options: { readonly hosted: boolean; readonly writeBaseline: boolean }
  ): (repoRoot: string) => readonly [QualityTaskStep, ...ReadonlyArray<QualityTaskStep>];
  (
    repoRoot: string,
    packageNames: ReadonlyArray<string>,
    args: ReadonlyArray<string>,
    options: { readonly hosted: boolean; readonly writeBaseline: boolean }
  ): readonly [QualityTaskStep, ...ReadonlyArray<QualityTaskStep>];
} = dual(
  4,
  (
    repoRoot: string,
    packageNames: ReadonlyArray<string>,
    args: ReadonlyArray<string>,
    options: { readonly hosted: boolean; readonly writeBaseline: boolean }
  ): readonly [QualityTaskStep, ...ReadonlyArray<QualityTaskStep>] =>
    coverageSelectedSteps(
      repoRoot,
      {
        args: coverageTurboArgs([...args, ...packageFilterArgs(packageNames)]),
        expectedPackageNames: packageNames,
        replaceAll: false,
        scoped: true,
        skip: false,
        writeBaseline: options.writeBaseline,
      },
      usesShardedCoverageExecutor(options.hosted, options.writeBaseline)
    )
);

/**
 * Build the single Turbo coverage invocation for one set of caller args.
 *
 * **Details**
 *
 * This is the step the selected coverage path runs when the selection fits one
 * Turbo run; wide selections and the full lane shard instead (see
 * {@link coverageSelectedStepsForTesting}). It is not a root plan — root
 * `bun run coverage` resolves its scope at run time — but the env posture
 * (`CI=true`, scrubbed remote-cache credentials, Node options, fast-check
 * seed) is decided here for every coverage child, so it is testable alone.
 *
 * A generated `--cache=local:rw,remote:r` argument would outrank `TURBO_CACHE`
 * and read a remote cache whose credentials the posture scrubbed, so coverage
 * downgrades it to local-only; a caller-owned cache argument stays as passed.
 * Without planner-supplied owners, the Vitest topology is read from the Turbo
 * filters.
 *
 * **Example** (Inspect the ratchet step)
 *
 * ```ts
 * import { coverageStepForTesting } from "@beep/repo-cli/test/Quality"
 *
 * console.log(coverageStepForTesting("/repo", []).label) // "coverage:ratchet"
 * ```
 *
 * @param repoRoot - Repository root directory.
 * @param args - Caller-visible coverage args, `--` passthrough included.
 * @param owners - Optional workspace graph for exercising direct selector resolution.
 * @returns The ratchet or baseline-write coverage step.
 * @category testing
 * @since 0.0.0
 */
export const coverageStepForTesting: {
  (repoRoot: string, args: ReadonlyArray<string>, owners?: ReadonlyArray<CoverageScopeOwner>): QualityTaskStep;
  (args: ReadonlyArray<string>, owners?: ReadonlyArray<CoverageScopeOwner>): (repoRoot: string) => QualityTaskStep;
} = dual(
  (args) => P.isString(args[0]),
  (repoRoot: string, args: ReadonlyArray<string>, owners?: ReadonlyArray<CoverageScopeOwner>): QualityTaskStep =>
    coverageStep(repoRoot, {
      ...parseCoverageTaskOptions(args),
      ...O.getSomesStruct({
        topologyPackageNames: O.map(O.fromUndefinedOr(owners), (owners) =>
          coverageSelectorPackageNames(owners, explicitTurboFilterValues(args))
        ),
      }),
    })
);

/**
 * Build the prebuild and weighted shard steps for a full hosted coverage run.
 *
 * **Details**
 *
 * The prebuild builds only the coverage owners and their `^build` closure, never
 * the whole workspace. A local run bounds the prebuild width and each shard's
 * Vitest worker count by the concurrency plan: the one the root coverage task
 * resolved (environment, then the fleet host-budget file, then the
 * derivation), or the synchronous local plan when none is passed.
 *
 * **Example** (Preserve caller cache controls)
 *
 * ```ts
 * import { coverageFullStepsForTesting } from "@beep/repo-cli/test/Quality"
 *
 * const steps = coverageFullStepsForTesting("/repo", ["@beep/schema"], ["--remote-only"])
 * console.log(steps[0]?.args)
 * ```
 *
 * @param repoRoot - Repository root directory.
 * @param packageNames - Coverage-owning workspace package names.
 * @param args - Parsed Turbo arguments supplied by the caller.
 * @param plan - The concurrency plan bounding the local widths.
 * @returns One prebuild step followed by the weighted coverage shard steps.
 * @category testing
 * @since 0.0.0
 */
export const coverageFullStepsForTesting: {
  (
    packageNames: ReadonlyArray<string>,
    args: ReadonlyArray<string>,
    plan?: QualityConcurrencyPlan
  ): (repoRoot: string) => readonly [QualityTaskStep, ...ReadonlyArray<QualityTaskStep>];
  (
    repoRoot: string,
    packageNames: ReadonlyArray<string>,
    args: ReadonlyArray<string>,
    plan?: QualityConcurrencyPlan
  ): readonly [QualityTaskStep, ...ReadonlyArray<QualityTaskStep>];
} = dual((args) => P.isString(args[0]), coverageFullSteps);

const runFullShardedCoverage = Effect.fn("QualityTasks.runFullShardedCoverage")(function* (
  repoRoot: string,
  args: ReadonlyArray<string>
) {
  const owners = yield* workspaceTaskOwners(repoRoot);
  const packageNames = pipe(
    owners,
    A.filter(ownerDefinesScript("coverage")),
    A.map((owner) => owner.packageName)
  );
  if (A.isReadonlyArrayEmpty(packageNames)) {
    return yield* QualityTaskConfigurationError.new("No workspace packages define coverage.");
  }

  const plan = yield* qualityConcurrencyPlan;
  yield* runShardedCoverage("coverage:full", coverageFullSteps(repoRoot, packageNames, args, plan), args);
});

/**
 * How many coverage shards run at once for one set of caller args.
 *
 * **Details**
 *
 * The weighted shards run side by side, one per shard, unless the caller
 * pinned `--concurrency=1`: then they run one after another, like the
 * prebuild before them, so a forced worker run holds one Turbo task at a time.
 *
 * **Example** (Serial shards under concurrency 1)
 *
 * ```ts
 * import { coverageShardConcurrencyForTesting } from "@beep/repo-cli/test/Quality"
 *
 * console.log(coverageShardConcurrencyForTesting(["--affected", "--concurrency=1"])) // 1
 * console.log(coverageShardConcurrencyForTesting([])) // 10
 * ```
 *
 * @param args - Caller-visible coverage args.
 * @returns The shard group concurrency.
 * @category testing
 * @since 0.0.0
 */
export const coverageShardConcurrencyForTesting = (args: ReadonlyArray<string>): number =>
  requestsSerialTurbo(args) ? 1 : COVERAGE_FULL_SHARD_COUNT;

const runShardedCoverage = Effect.fn("QualityTasks.runShardedCoverage")(function* (
  label: string,
  steps: readonly [QualityTaskStep, ...ReadonlyArray<QualityTaskStep>],
  args: ReadonlyArray<string>
) {
  const [prebuildStep, ...shardSteps] = steps;
  yield* Console.log(
    `[beep-cli] ${label}: prebuild once, then ${A.length(shardSteps)} weighted in-job shard(s) with aggregate Vitest worker cap ${COVERAGE_FULL_VITEST_WORKER_CAP}`
  );
  yield* runStep(prebuildStep);
  yield* runStreamingStepGroup(label, shardSteps, coverageShardConcurrencyForTesting(args));
});

const runSelectedCoverage = Effect.fn("QualityTasks.runSelectedCoverage")(function* (
  repoRoot: string,
  options: CoverageTaskOptions
) {
  const plan = yield* qualityConcurrencyPlan;
  const steps = coverageSelectedSteps(
    repoRoot,
    options,
    usesShardedCoverageExecutor(isCiSync(), options.writeBaseline),
    plan
  );
  if (A.isReadonlyArrayNonEmpty(A.tailNonEmpty(steps))) {
    yield* Console.log(
      options.writeBaseline
        ? "[beep-cli] coverage:affected: baseline regeneration uses the weighted shard executor for verifier-equivalent worker topology"
        : `[beep-cli] coverage:affected: selection weighs ${Math.round(coverageScopeWeightSeconds(options.expectedPackageNames))}s of planner budget (> ${COVERAGE_SELECTED_SINGLE_RUN_MAX_WEIGHT_SECONDS}s); using the weighted shard executor`
    );
    return yield* runShardedCoverage("coverage:selected", steps, options.args);
  }
  yield* runStep(A.headNonEmpty(steps));
});

const compareRootCoverage = (
  repoRoot: string,
  options: CoverageTaskOptions,
  validatedActuals?: ReadonlyArray<CoverageSnapshotEntry>
) =>
  compareCoverageRegressionBaseline(
    repoRoot,
    options.scoped,
    options.expectedPackageNames,
    validatedActuals,
    options.comparisonBase
  );

/**
 * Run the coverage ratchet comparison exactly as `bun run coverage` does after its tests.
 *
 * **Details**
 *
 * The comparison pins the base the options planned from (`comparisonBase`, set by a bare
 * local run to its merge base); options without one fall back to `TURBO_SCM_BASE`, so a
 * dirty baseline row in the working tree never becomes its own floor.
 *
 * **Example** (Build a comparison effect)
 *
 * ```ts
 * import { compareRootCoverageForTesting, resolveRootCoverageTaskOptionsForTesting } from "@beep/repo-cli/test/Quality"
 * import * as Effect from "effect/Effect";
 *
 * const compared = Effect.flatMap(resolveRootCoverageTaskOptionsForTesting("/repo", []), (options) =>
 *   compareRootCoverageForTesting("/repo", options, [])
 * )
 * console.log(Effect.isEffect(compared)) // true
 * ```
 *
 * @param repoRoot - Repository root holding the committed baseline.
 * @param options - Resolved root coverage options.
 * @param validatedActuals - Measured snapshots; omission reads package-local reports.
 * @returns The ratchet verdict effect.
 * @category testing
 * @since 0.0.0
 */
export const compareRootCoverageForTesting = Effect.fn("QualityTasks.compareRootCoverageForTesting")(function* (
  repoRoot: string,
  options: CoverageTaskOptions,
  validatedActuals?: ReadonlyArray<CoverageSnapshotEntry>
) {
  return yield* compareRootCoverage(repoRoot, options, validatedActuals);
});

const runRootCoverageTask = Effect.fn("QualityTasks.runRootCoverageTask")(function* (
  repoRoot: string,
  args: ReadonlyArray<string>
) {
  yield* requireCoverageNode(repoRoot);
  const options = yield* resolveRootCoverageTaskOptions(repoRoot, args);
  if (!options.writeBaseline && configStringEqualsSync("VITEST_COVERAGE_REPORT_ONLY", "1")) {
    return yield* QualityTaskConfigurationError.new(
      "VITEST_COVERAGE_REPORT_ONLY is only supported for coverage baseline regeneration. Run `bun run coverage:baseline:write` to regenerate the baseline, or unset it for the coverage gate."
    );
  }

  if (options.skip) {
    yield* Console.log("[beep-cli] coverage:affected: no affected packages (no coverage-bearing inputs changed)");
    return;
  }

  yield* cleanCoverageRegressionOutputs(repoRoot);
  if (!options.scoped && usesShardedCoverageExecutor(isCiSync(), options.writeBaseline)) {
    yield* runFullShardedCoverage(repoRoot, options.args);
  } else {
    yield* runSelectedCoverage(repoRoot, options);
  }

  if (options.writeBaseline) {
    yield* writeCoverageRegressionBaseline(repoRoot, options.scoped, options.expectedPackageNames, {
      replaceAll: options.replaceAll,
      addMissingFilesOnly: options.addMissingFilesOnly === true,
    });
    return;
  }

  yield* compareRootCoverage(repoRoot, options);
});

const requireCoverageNode = Effect.fn("QualityTasks.requireCoverageNode")(function* (cwd: string) {
  const instruction = `Coverage requires Node ${coverageNodeVersion}. Put that version first on PATH and rerun.`;
  const version = yield* runCaptured({
    command: "node",
    args: ["--print", "process.versions.node"],
    cwd,
    env: coverageEnvironment(),
    extendEnv: true,
    source: "stdout",
    trim: true,
  }).pipe(QualityTaskConfigurationError.mapError(instruction));

  if (version.exitCode !== 0 || version.truncated || version.output !== coverageNodeVersion) {
    const observed = version.exitCode === 0 && !version.truncated && Str.isNonEmpty(version.output);
    if (observed) {
      yield* reportCoverageDiagnostics(() => [
        CoverageDiagnostic.cases["wrong-runtime"].make({
          expectedVersion: coverageNodeVersion,
          actualVersion: version.output,
        }),
      ]);
    }
    return yield* QualityTaskConfigurationError.new(
      `${instruction} Detected: ${observed ? version.output : "unavailable"}.`
    );
  }
});

const readPackageJson = Effect.fn("QualityTasks.readPackageJson")(function* (packageDir: string) {
  const path = yield* Path.Path;
  return yield* readPackageJsonFile(path.join(packageDir, "package.json"));
});

const packageAuditTasks: ReadonlyArray<QualityTaskName> = ["build", "check", "test", "lint"];

const packageTaskNeedsCoverageNode = (task: QualityTaskName, script: string): boolean =>
  QualityTaskName.is.coverage(task) && O.isNone(Str.match(/^bunx\s+--bun\s+vitest\s+[^;&|\r\n]+$/u)(Str.trim(script)));

const packageGate = (
  packageDir: string,
  invocation: QualityTaskInvocation,
  scripts: { readonly [name: string]: string }
) => {
  const { flags, rest } = splitAudienceArgs(invocationArgs(invocation));
  const checkGate = O.as(
    O.filter(
      R.get(scripts, "check"),
      (script) => QualityTaskName.is.check(invocation.task) && script === PACKAGE_CHECK_GATE_COMMAND
    ),
    runCheckGate(packageDir, flags)
  );
  return O.orElse(checkGate, () =>
    O.as(
      O.liftPredicate(invocation.task, QualityTaskName.is.test),
      runTestGate(packageDir, profileByTask.test.script, rest, flags)
    )
  );
};

const runPackageTask: (
  packageDir: string,
  invocation: QualityTaskInvocation
) => Effect.Effect<void, QualityTaskError, QualityTaskEnvironment> = Effect.fn("QualityTasks.runPackageTask")(
  function* (packageDir: string, invocation: QualityTaskInvocation) {
    if (invocation.task === "audit") {
      for (const task of packageAuditTasks) {
        yield* runPackageTask(packageDir, QualityTaskInvocation.make({ ...invocation, task }));
      }
      return;
    }

    const packageJson = yield* readPackageJson(packageDir);
    const scripts = packageJson.scripts ?? {};
    const profile = profileByTask[invocation.task];
    const fix = invocationFix(invocation);
    const args = invocationArgs(invocation);
    const script = pipe(
      O.fromUndefinedOr(profile.fixScript),
      O.filter(() => fix),
      O.getOrElse(() => profile.script)
    );
    const packageName = packageJson.name ?? packageDir;

    const scriptBody = R.get(scripts, script);
    if (O.isNone(scriptBody)) {
      yield* Console.log(`[beep-cli] ${packageName} ${invocation.task}${fix ? ":fix" : ""}: no-op`);
      return;
    }

    yield* Effect.when(
      requireCoverageNode(packageDir),
      Effect.succeed(packageTaskNeedsCoverageNode(invocation.task, scriptBody.value))
    );
    yield* O.getOrElse(packageGate(packageDir, invocation, scripts), () =>
      runStep(
        QualityTaskStep.make({
          label: `${packageName} ${script}`,
          command: "bun",
          args: ["run", script, ...args],
          cwd: packageDir,
        })
      )
    );
  }
);

const TURBO_SUMMARIZE_ARG = "--summarize";

const withTurboSummary = (args: ReadonlyArray<string>): ReadonlyArray<string> =>
  A.some(args, (arg) => arg === TURBO_SUMMARIZE_ARG || Str.startsWith(`${TURBO_SUMMARIZE_ARG}=`)(arg))
    ? args
    : [...args, TURBO_SUMMARIZE_ARG];

/**
 * Test hook for the run-summary flag a root gate step needs.
 *
 * **Details**
 *
 * Turbo rejects a repeated flag, so a caller's own `--summarize` is kept and
 * never added twice.
 *
 * **Example** (Keep a caller's own flag)
 *
 * ```ts
 * import { withTurboSummaryForTesting } from "@beep/repo-cli/commands/Quality/Tasks"
 *
 * console.log(withTurboSummaryForTesting(["--affected", "--summarize"])) // ["--affected", "--summarize"]
 * console.log(withTurboSummaryForTesting(["--affected"])) // ["--affected", "--summarize"]
 * ```
 *
 * @param args - Turbo arguments a root gate step is about to run with.
 * @returns The arguments with exactly one run-summary flag, the caller's own kept.
 * @category testing
 * @since 0.0.0
 */
export const withTurboSummaryForTesting = withTurboSummary;

const quarantineAttemptOf = (step: QualityTaskStep, captured: CapturedRun): QuarantineStepAttempt => {
  const bounded = boundedChunkReducer(flakeQuarantineOutputBound)(
    emptyBoundedOutput,
    new TextDecoder().decode(captured.output)
  );
  return {
    exitCode: captured.exitCode,
    output: bounded.text,
    truncated: bounded.truncated,
    label: step.label,
    command: commandText(step.command, step.args),
  };
};

const settleQuarantine = Effect.fn("QualityTasks.settleQuarantine")(function* (
  step: QualityTaskStep,
  captured: CapturedRun
) {
  const policy = step.flakeQuarantine;
  if (policy === undefined || isCiSync()) return captured.exitCode;
  yield* removeStaleFlakeQuarantineArtifact(step.cwd);
  if (captured.exitCode === 0) return 0;
  const incidents = yield* runFlakeQuarantineWaves(step, quarantineAttemptOf(step, captured), policy);
  yield* writeFlakeQuarantineArtifact(step.cwd, incidents);
  return A.isReadonlyArrayEmpty(incidents) ? captured.exitCode : 0;
});

/**
 * Settle a captured gate step's flake quarantine. Exposed for focused unit
 * tests.
 *
 * **Details**
 *
 * The attempt it judges is the bounded output the step captured. Every newly
 * flake-attributed package reruns standalone once, then the whole lane resumes
 * from cache so tasks Turbo skipped after the flake still run. Arbitration
 * continues while each failure has the strict signature and the cumulative task
 * cap holds; a repeated task or a non-matching failure stays hard. Incidents are
 * returned only after a complete lane rerun succeeds, and a quarantined lane
 * counts as green. A failed artifact write never turns a re-proven lane red; it
 * is reported and the run keeps console evidence only.
 *
 * **Example** (Settle a step without a policy)
 *
 * ```ts
 * import { CapturedRun } from "@beep/repo-cli/commands/Gate"
 * import { QualityTaskStep, settleQuarantineForTesting } from "@beep/repo-cli/commands/Quality/Tasks"
 * import * as Effect from "effect/Effect"
 *
 * const step = QualityTaskStep.make({ label: "check", command: "true", args: [], cwd: "/repo" })
 * console.log(Effect.isEffect(settleQuarantineForTesting(step, CapturedRun.make({ exitCode: 0, output: new Uint8Array() })))) // true
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const settleQuarantineForTesting = settleQuarantine;

const runRootGateStep = Effect.fn("QualityTasks.runRootGateStep")(function* (
  repoRoot: string,
  gate: ContractGate,
  step: QualityTaskStep,
  flags: AudienceFlagInput,
  ledger: TurboLaneLedgerGroup
) {
  const resolved = yield* withTurboSecretSession(step);
  const envOverrides = yield* turboEnvOverrides(resolved.command, resolved.args, Bun.env);
  const runtime = cacheRuntimeStep(resolved);
  const startedAt = yield* DateTime.now;
  const captured = yield* captureRun({
    command: runtime.command,
    args: runtime.args,
    cwd: resolved.cwd,
    env: { ...envOverrides, ...(resolved.env ?? {}) },
    extendEnv: turboEnvExtendsAmbient(resolved.command, resolved.args),
  });
  yield* ledger.declare({ step, startedAt: DateTime.formatIso(startedAt) });
  const exitCode = yield* settleQuarantine(step, captured);
  const settled = CapturedRun.make({ exitCode, output: captured.output });
  const report = yield* recordRootRun({ repoRoot, gate, startedAt, captured: settled, flags });
  return O.as(
    O.liftPredicate(exitCode, (code) => code !== 0),
    GateToolExit.make({ gate, subject: report.subject, exitCode })
  );
});

const runRootGateSteps = Effect.fn("QualityTasks.runRootGateSteps")(function* (
  repoRoot: string,
  gate: ContractGate,
  steps: ReadonlyArray<QualityTaskStep>,
  flags: AudienceFlagInput
) {
  if (A.isReadonlyArrayEmpty(steps)) return O.none<GateToolExit>();
  const ledger = yield* openTurboLaneLedgerGroup();
  const exits = yield* Effect.forEach(steps, (step) => runRootGateStep(repoRoot, gate, step, flags, ledger), {
    concurrency: 1,
  });
  yield* ledger.close;
  return A.head(A.getSomes(exits));
});

const failRootGateLanes = (
  label: string,
  gateExit: O.Option<GateToolExit>,
  streamedFailures: ReadonlyArray<QualityTaskFailed>
) =>
  A.isReadonlyArrayNonEmpty(streamedFailures)
    ? failQualityTaskFailures(label, streamedFailures)
    : O.match(gateExit, { onNone: constant(Effect.void), onSome: Effect.fail });

const runRootCheckTask = Effect.fn("QualityTasks.runRootCheckTask")(function* (
  repoRoot: string,
  args: ReadonlyArray<string>
) {
  yield* requirePinnedCompiler(repoRoot);
  const { flags, rest } = splitAudienceArgs(args);
  const plan = yield* qualityConcurrencyPlan;
  const [gateStep, ...others] = rootCheckSteps(repoRoot, rest, plan);
  const gateExit = yield* runRootGateSteps(
    repoRoot,
    "check",
    A.map(O.toArray(O.fromUndefinedOr(gateStep)), (step) =>
      QualityTaskStep.make({ ...step, args: withTurboSummary(step.args) })
    ),
    flags
  );
  const streamedFailures = yield* collectStreamingStepFailures("check", others);
  yield* failRootGateLanes("check", gateExit, streamedFailures);
});

// decision: integration-database-starts-with-the-lane
const collectRootIntegrationFailures = Effect.fn("QualityTasks.collectRootIntegrationFailures")(function* (
  repoRoot: string,
  args: ReadonlyArray<string>,
  plan: QualityConcurrencyPlan
) {
  const parallelArgs = yield* workspaceTaskArgs(repoRoot, "test:integration:parallel", args);
  const unsplitArgs = yield* unsplitIntegrationTaskArgs(repoRoot, args);
  const serialArgs = yield* workspaceTaskArgs(repoRoot, "test:integration:serial", args);
  const database = yield* Effect.forkScoped(acquireDefaultSqlIntegrationResource);
  const parallelFailures = yield* collectStreamingStepFailures("test:integration:parallel", [
    boundedRootTurboStep(repoRoot, "test:integration:parallel", ["test:integration:parallel"], parallelArgs, plan),
    ...optionalQualityTaskStep({
      enabled: A.isReadonlyArrayNonEmpty(unsplitArgs),
      step: () => boundedRootTurboStep(repoRoot, "test:integration", ["test:integration"], unsplitArgs, plan),
    }),
  ]);
  const resource = yield* Fiber.join(database);
  const serialFailures = yield* collectStreamingStepFailures("test:integration:serial", [
    sqlIntegrationStep(repoRoot, serialArgs, resource, undefined, plan),
  ]);
  return A.appendAll(parallelFailures, serialFailures);
}, Effect.scoped);

const runRootTestTask = Effect.fn("QualityTasks.runRootTestTask")(function* (
  repoRoot: string,
  args: ReadonlyArray<string>
) {
  const { flags, rest } = splitAudienceArgs(args);
  const lanes = parseTestLaneSelection(rest);
  const plan = yield* qualityConcurrencyPlan;
  const unitSteps = optionalQualityTaskStep({
    enabled: lanes.unit,
    step: () => boundedRootTurboStep(repoRoot, "test:unit", ["test"], withTurboSummary(lanes.args), plan),
  });
  const unitExit = yield* runRootGateSteps(repoRoot, "test", unitSteps, flags);
  const integrationFailures = lanes.integration
    ? yield* collectRootIntegrationFailures(repoRoot, lanes.args, plan)
    : A.empty<QualityTaskFailed>();

  yield* failRootGateLanes("test", unitExit, integrationFailures);
});

const dedicatedRootRunner = (repoRoot: string, invocation: QualityTaskInvocation) =>
  Match.type<QualityTaskName>().pipe(
    Match.when("test", () => O.some(runRootTestTask(repoRoot, invocationArgs(invocation)))),
    Match.when("check", () => O.some(runRootCheckTask(repoRoot, invocationArgs(invocation)))),
    Match.when("lint", () => O.some(runRootLintTask(repoRoot, invocationArgs(invocation), invocationFix(invocation)))),
    Match.when("coverage", () => O.some(runRootCoverageTask(repoRoot, invocationArgs(invocation)))),
    Match.orElse(() => O.none())
  )(invocation.task);

const runRootTask = Effect.fn("QualityTasks.runRootTask")(function* (
  repoRoot: string,
  invocation: QualityTaskInvocation
) {
  const dedicated = dedicatedRootRunner(repoRoot, invocation);
  if (O.isSome(dedicated)) {
    yield* dedicated.value;
    return;
  }

  if (invocation.task === "audit") {
    const selection = parseRootAuditSelection(invocationArgs(invocation));
    if (selection.mode === "packages") {
      yield* runRootAuditPackagesTask(repoRoot, selection.args);
      return;
    }
  }

  const qualityConcurrencyPlan10 = yield* qualityConcurrencyPlan;
  const steps = rootStepsFor(repoRoot, invocation, qualityConcurrencyPlan10);
  const step = A.head(steps);
  if (A.length(steps) === 1 && O.isSome(step) && step.value.flakeQuarantine === undefined) {
    yield* runStep(step.value);
    return;
  }

  yield* runStreamingStepGroup(invocation.task, steps);
});

type QualityTaskError =
  | CompilerIdentityMismatch
  | DomainError
  | NoSuchFileError
  | PackageGateError
  | QualityTaskConfigurationError
  | QualityTaskFailed
  | QualityTaskGroupFailed
  | CheckProbeReadError
  | UnbuiltReferenceOutputs
  | UnexpectedQualityTaskFailure;

/**
 * Parse a raw argv vector into a quality task invocation when the first token is
 * one of the canonical quality task names.
 *
 * **Details**
 *
 * `lint` followed by a bare word is `None`, whether or not the word names a
 * policy subcommand: the lint command group runs it or refuses it, so a
 * misspelled subcommand never starts the repo-wide sweep.
 *
 * **Example** (Run a quality task)
 *
 * ```ts
 * import { parseQualityTaskInvocation } from "@beep/repo-cli/commands/Quality/Tasks"
 * import * as O from "effect/Option"
 * const invocation = parseQualityTaskInvocation(["lint", "--fix"])
 * const handled = O.isSome(invocation)
 * ```
 *
 * @param argv - Raw command arguments after the binary name.
 * @returns Parsed invocation or `None` when another command group should handle it.
 * @category utilities
 * @since 0.0.0
 */
export const parseQualityTaskInvocation = (argv: ReadonlyArray<string>): O.Option<QualityTaskInvocation> => {
  const parseCommand = ([command, ...rawArgs]: A.NonEmptyReadonlyArray<string>): O.Option<QualityTaskInvocation> => {
    if (!isQualityTaskName(command) || hasQualityTaskBypassArg(argv)) {
      return O.none();
    }

    if (QualityTaskName.is.lint(command) && namesLintSubcommand(rawArgs)) {
      return O.none();
    }

    const parsed = parseFixArgs(rawArgs);
    return QualityTaskInvocation.makeOption({
      task: command,
      args: parsed.args,
      fix: QualityTaskName.is.lint(command) && parsed.fix,
    });
  };

  return A.match(argv, {
    onEmpty: O.none,
    onNonEmpty: parseCommand,
  });
};

const runQualityTaskInternal = Effect.fn("QualityTasks.runQualityTask")(function* (invocation: QualityTaskInvocation) {
  const path = yield* Path.Path;
  const cwd = path.resolve(process.cwd());
  const repoRoot = yield* findRepoRoot(cwd);
  const packageDir = yield* resolvePackageDir(repoRoot, cwd);

  yield* pipe(
    packageDir,
    O.map((dir) => runPackageTask(dir, invocation)),
    O.getOrElse(() => {
      const run = withCheckoutMoveReport(repoRoot, invocation.task, runRootTask(repoRoot, invocation));
      const focused =
        QualityTaskName.is.test(invocation.task) && isFocusedTestSelectionForTesting(invocationArgs(invocation));
      if (!focused) return provideQualityConcurrency(run);
      const light = Effect.flatMap(resolveLiveQualityConcurrencyPlan(undefined, false), QualityConcurrency.make);
      return Effect.scoped(Effect.provideServiceEffect(run, QualityConcurrency, light));
    })
  );
});

/**
 * Run a quality task, a repo-root one under one admission-aware concurrency plan.
 *
 * **Details**
 *
 * A root task resolves the plan once per invocation; the planners fall back to
 * the unscaled local plan wherever the service is not provided (tests). A
 * package-local task runs one package script and reads no plan, so it resolves
 * none and prints no admission note.
 *
 * Root build, check, test and lint graphs take their width from that plan;
 * coverage keeps fixed caps because its worker topology is the ratchet's
 * baseline shape. The bare `lint` adds the policy stages only to a repo-wide
 * run; a fix, or an `--affected`, `--filter` or `--since` run, is the aggregate
 * lane alone. The aggregate lint continues past the first red package unless
 * the caller passes its own `--continue`. When a step of a repo-wide lint loads
 * the local environment, the sweep probes the checkout `.env` health once as it
 * starts and prints its warning once when it ends, red or green; an interrupted
 * sweep prints none.
 *
 * When the checkout's `HEAD` moves while a root task runs, a warning after the
 * task's output names both commits; the exit code stays the task's own. An
 * interrupted run, or one where `HEAD` cannot be read, prints no such warning.
 *
 * Root `check` and unit `test` are gates: Turbo output goes to the root log and
 * one console is printed from the records of the packages that ran, with the run
 * summary naming them and the cache hits. The root `check` settles flake
 * quarantine on its captured output, and repo-wide steps such as the tsgo smoke
 * still stream. A package-scoped audit runs the package's build, check, test and
 * lint scripts in that order. Package `test` prints its console from the gate
 * record, and so does package `check` when its `check` script is the generated
 * gate command (an infra package keeps its own `tsrs -b` check); audience flags
 * select that gate console without reaching the tool.
 *
 * **Example** (Run a quality task)
 *
 * ```ts
 * import { runQualityTask } from "@beep/repo-cli/commands/Quality/Tasks"
 * import { QualityTaskInvocation } from "@beep/repo-cli/commands/Quality"
 * const program = runQualityTask(QualityTaskInvocation.make({ task: "check", args: [], fix: false }))
 * ```
 *
 * @param invocation - Parsed quality task invocation.
 * @returns The task run; a root task under the live concurrency plan.
 * @category use-cases
 * @since 0.0.0
 */
export const runQualityTask: (
  invocation: QualityTaskInvocation
) => Effect.Effect<void, QualityTaskError, QualityTaskEnvironment> = runQualityTaskInternal;

/**
 * Run a quality task directly from a raw argv vector.
 *
 * **Example** (Run a quality task)
 *
 * ```ts
 * import { runQualityTaskIfRequested } from "@beep/repo-cli/commands/Quality/Tasks"
 * const program = runQualityTaskIfRequested(["build", "--affected"])
 * ```
 *
 * @param argv - Raw command arguments after the binary name.
 * @returns `true` when the invocation was handled by the quality adapter.
 * @category use-cases
 * @since 0.0.0
 */
export const runQualityTaskIfRequested: (
  argv: ReadonlyArray<string>
) => Effect.Effect<boolean, QualityTaskError, QualityTaskEnvironment> = Effect.fn(
  "QualityTasks.runQualityTaskIfRequested"
)(function* (argv: ReadonlyArray<string>) {
  return yield* pipe(
    parseQualityTaskInvocation(argv),
    O.map((invocation) => runQualityTask(invocation).pipe(Effect.as(true))),
    O.getOrElse(() => Effect.succeed(false))
  );
});

/**
 * Run a subprocess and capture all output. Exposed for focused unit tests.
 *
 * **Example** (Run a quality task)
 *
 * ```ts
 * import { collectStepOutput, QualityTaskStep } from "@beep/repo-cli/commands/Quality/Tasks"
 * const output = collectStepOutput(
 *   QualityTaskStep.make({
 *     label: "version",
 *     command: "bun",
 *     args: ["--version"],
 *     cwd: "/repo"
 *   })
 * )
 * ```
 *
 * @param step - Step to run.
 * @returns Captured combined stdout/stderr and exit code.
 * @category utilities
 * @since 0.0.0
 */
export const collectStepOutput = (step: QualityTaskStep) =>
  collectStepOutputInternal(step).pipe(Effect.map(({ output, exitCode }) => ({ output, exitCode })));

/**
 * Run a bounded quality task group. Exposed for focused unit tests.
 *
 * **Example** (Run a quality task)
 *
 * ```ts
 * import { runQualityTaskStepGroup } from "@beep/repo-cli/commands/Quality"
 * import * as Effect from "effect/Effect";
 * console.log(Effect.isEffect(runQualityTaskStepGroup("lint", [], 1))) // true
 * ```
 *
 * @param label - Group label rendered in CLI output.
 * @param steps - Subprocess steps to execute.
 * @param concurrency - Maximum number of steps to run at once.
 * @category use-cases
 * @since 0.0.0
 */
export const runQualityTaskStepGroup = runStepGroup;

/**
 * Run independent quality task subprocess steps sequentially while streaming
 * output, then fail with all subprocess failures.
 *
 * **Example** (Run a quality task)
 *
 * ```ts
 * import { runQualityTaskStreamingStepGroup } from "@beep/repo-cli/commands/Quality"
 * import * as Effect from "effect/Effect";
 * console.log(Effect.isEffect(runQualityTaskStreamingStepGroup("lint", []))) // true
 * ```
 *
 * @param label - Group label rendered in CLI output.
 * @param steps - Subprocess steps to execute.
 * @category use-cases
 * @since 0.0.0
 */
export const runQualityTaskStreamingStepGroup = runStreamingStepGroup;

/**
 * Run quality task subprocess steps with their output buffered and replayed
 * whole as each step ends, then fail with all subprocess failures.
 *
 * **Details**
 *
 * Use this for steps that run beside other steps (two coverage producers on
 * one runner): streaming both would interleave their lines, so each step's
 * combined stdout and stderr is captured without teeing and printed in one
 * block, bounded by `repoRunOutputBound`, under a `[beep-cli] <step> output:`
 * line. `beep ci failures` reads that line to tell a red step's own output from
 * its neighbours', so a red step prints it even when it wrote nothing. Flake
 * quarantine does not apply to a buffered step.
 *
 * **Example** (Run a buffered group)
 *
 * ```ts
 * import { runQualityTaskBufferedStepGroup } from "@beep/repo-cli/commands/Quality"
 * import * as Effect from "effect/Effect";
 * console.log(Effect.isEffect(runQualityTaskBufferedStepGroup("test", []))) // true
 * ```
 *
 * @param label - Group label rendered in CLI output.
 * @param steps - Subprocess steps to execute.
 * @category use-cases
 * @since 0.1.0
 */
export const runQualityTaskBufferedStepGroup = Effect.fn("QualityTasks.runQualityTaskBufferedStepGroup")(function* (
  label: string,
  steps: ReadonlyArray<QualityTaskStep>
) {
  yield* runStreamingStepGroup(label, steps, 1, true);
});

/**
 * Execute GitHub-check waves without raising their collected subprocess
 * failures. Exposed for focused scheduling tests.
 *
 * **Example** (Inspect a report effect)
 *
 * ```ts
 * import { collectGithubCheckLaneWavesForTesting } from "@beep/repo-cli/test/Quality"
 * import * as Effect from "effect/Effect";
 * console.log(Effect.isEffect(collectGithubCheckLaneWavesForTesting("pre-push", [], "fail-fast"))) // true
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const collectGithubCheckLaneWavesForTesting = collectGithubCheckLaneWaves;

/**
 * Collect named wrapper-lane execution facts without raising collected failures.
 *
 * **Example** (Inspect a report effect)
 *
 * ```ts
 * import { collectQualityTaskLaneRunsForTesting } from "@beep/repo-cli/test/Quality"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(collectQualityTaskLaneRunsForTesting("ci:local", []))) // true
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const collectQualityTaskLaneRunsForTesting = collectQualityTaskLaneRuns;

/**
 * Run a bounded quality task group. Exposed for focused unit tests.
 *
 * **Example** (Run a quality task)
 *
 * ```ts
 * import { runQualityTaskStepGroupForTesting } from "@beep/repo-cli/commands/Quality"
 * import * as Effect from "effect/Effect";
 * console.log(Effect.isEffect(runQualityTaskStepGroupForTesting("lint", [], 1))) // true
 * ```
 *
 * @param label - Group label rendered in CLI output.
 * @param steps - Subprocess steps to execute.
 * @param concurrency - Maximum number of steps to run at once.
 * @category testing
 * @since 0.0.0
 */
export const runQualityTaskStepGroupForTesting = runQualityTaskStepGroup;

/**
 * Run independent quality task subprocess steps sequentially while streaming
 * output. Exposed for focused unit tests.
 *
 * **Example** (Run a quality task)
 *
 * ```ts
 * import { runQualityTaskStreamingStepGroupForTesting } from "@beep/repo-cli/commands/Quality"
 * import * as Effect from "effect/Effect";
 * console.log(Effect.isEffect(runQualityTaskStreamingStepGroupForTesting("lint", []))) // true
 * ```
 *
 * @param label - Group label rendered in CLI output.
 * @param steps - Subprocess steps to execute.
 * @category testing
 * @since 0.0.0
 */
export const runQualityTaskStreamingStepGroupForTesting = runQualityTaskStreamingStepGroup;

/**
 * Declare one direct Turbo step's digest to a wrapper lane ledger, passed or failed, exposed for
 * tests.
 *
 * **Details**
 *
 * A wrapper lane runs Turbo in a child that shares `.turbo/runs` with every
 * concurrent lane, so the child declares its digests to a ledger the parent
 * names through `TURBO_LANE_LEDGER_ENV`. A declaration is written after every
 * direct Turbo step, passed or failed, so a failed lane is recorded against the
 * key it would have reused.
 *
 * **Example** (Declare without a ledger)
 *
 * ```ts
 * import { recordTurboLaneLedgerRowForTesting } from "@beep/repo-cli/commands/Quality"
 * import { QualityTaskStep } from "@beep/repo-cli/commands/Quality"
 * import * as Effect from "effect/Effect";
 * import * as O from "effect/Option"
 *
 * const step = QualityTaskStep.make({ label: "lint", command: "bunx", args: ["turbo", "run", "lint"], cwd: "." })
 * const outcome = { durationMs: 1, startedAt: "", endedAt: "", failure: O.none(), step }
 * console.log(Effect.isEffect(recordTurboLaneLedgerRowForTesting(O.none(), outcome))) // true
 * ```
 *
 * @param ledger - The ledger path the parent named, if any.
 * @param outcome - The finished step.
 * @category testing
 * @since 0.0.0
 */
export const recordTurboLaneLedgerRowForTesting = recordTurboLaneLedgerRow;

/**
 * Resolve a lane's input digest and package scope from its declared value, its
 * ledger, or its own summaries, exposed for tests.
 *
 * **Details**
 *
 * The resolution carries both halves of ruling 68: the digest a later attempt
 * can be reused by, and the workspace packages the Turbo tasks that digest
 * folds belong to. Only a lane whose Turbo digest was actually read carries
 * package names — a declared digest, a wrapper lane with no ledger and a
 * direct step that named no Turbo task all resolve an empty scope, matching
 * the lanes whose input source is `undeclared`. A failed step resolves through
 * the same path as a passed one (ruling 72), so it carries the digest and scope
 * of the work it ran.
 *
 * The resolution also says whether Turbo caches every task it folds. A lane with
 * no Turbo digest is never cacheable, and a wrapper lane's ledger is removed once
 * read, pass or fail.
 *
 * **Example** (A declared digest wins and carries no package scope)
 *
 * ```ts
 * import { QualityTaskStep, resolveLaneInputDigestForTesting } from "@beep/repo-cli/commands/Quality"
 * import * as Effect from "effect/Effect";
 * import * as O from "effect/Option"
 *
 * const step = QualityTaskStep.make({ label: "lint", command: "bunx", args: ["turbo", "run", "lint"], cwd: "." })
 * const outcome = { durationMs: 1, startedAt: "", endedAt: "", failure: O.none(), step }
 * console.log(Effect.isEffect(resolveLaneInputDigestForTesting(outcome, O.some("abc")))) // true
 * ```
 *
 * @param outcome - The finished lane step.
 * @param declared - The digest the executor already declared, if any.
 * @category testing
 * @since 0.0.0
 */
export const resolveLaneInputDigestForTesting = resolveLaneInputDigest;

/**
 * Collect existing changed files for the root lint fix fast path.
 *
 * **Example** (Run a quality task)
 *
 * ```ts
 * import { collectLintFixChangedFilesForTesting } from "@beep/repo-cli/commands/Quality"
 *
 * const result = collectLintFixChangedFilesForTesting
 * console.log(result) // rendered command output
 * ```
 *
 * @param repoRoot - Repository root directory.
 * @category utilities
 * @since 0.0.0
 */
export const collectLintFixChangedFilesForTesting = collectExistingWorkingTreeChangedFiles;

/**
 * Collect committed and dirty changed paths using the same rename-safe scope as
 * affected coverage. Exposed for focused integration tests.
 *
 * @category testing
 * @since 0.0.0
 */
export const collectCoverageChangedFilesForTesting = collectChangedFiles;

/**
 * Build the root lint fix changed-file step. Exposed for focused unit tests.
 *
 * **Example** (Run a quality task)
 *
 * ```ts
 * import { lintFixChangedStepForTesting } from "@beep/repo-cli/commands/Quality"
 * console.log(lintFixChangedStepForTesting("/repo", ["src/example.ts"]))
 * ```
 *
 * @param repoRoot - Repository root directory.
 * @param files - Changed files to pass to Biome.
 * @category utilities
 * @since 0.0.0
 */
export const lintFixChangedStepForTesting: {
  (files: ReadonlyArray<string>): (repoRoot: string) => QualityTaskStep;
  (repoRoot: string, files: ReadonlyArray<string>): QualityTaskStep;
} = dual(2, lintFixChangedStep);
