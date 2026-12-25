/**
 * Local, bounded docgen planning and execution for edit-loop quality checks.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import {
  isCi,
  readTurboCacheEnvironment,
  resolveTurboCacheStep,
  turboEnvExtendsAmbient,
  turboEnvOverrides,
} from "@beep/repo-cli-kit/cli/EnvConfig";
import { failWithReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import { printLines } from "@beep/repo-cli-kit/cli/Printer";
import { resolveTurboCachePlan, turboCachePlanArgs } from "@beep/repo-cli-kit/cli/TurboCache";
import { QualityTaskStep, runCapturedStreams } from "@beep/repo-cli-kit/process/StepExec";
import { verifyDocgenProofManifest } from "@beep/repo-docgen/ProofManifest";
import { DomainError, findRepoRoot } from "@beep/repo-utils";
import { LiteralKit } from "@beep/schema";
import { A, Str } from "@beep/utils";
import * as Console from "effect/Console";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import { dual, flow, pipe } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as P from "effect/Predicate";
import * as ChildProcess from "effect/process/ChildProcess";
import * as Regex from "effect/RegExp";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import { collectChangedFiles } from "../../../internal/repo-run/ChangedFiles.ts";
import {
  aggregateGeneratedDocs,
  analyzePackageDocumentation,
  assertNoOrphanDocgenConfigPaths,
  assertUniqueDocsOutputPaths,
  discoverDocgenWorkspacePackages,
  loadDocgenConfigDocument,
  resolveDocgenWorkspacePackage,
} from "./Operations.ts";
import {
  describeDocgenShard,
  docgenShardPackages,
  docgenShardTurboArgs,
  renderDocgenShard,
  runsUnassignedDocgenPackages,
} from "./Shard.ts";
import type { Git } from "@beep/git/Git";
import type { CliReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import type { DocgenProofManifestVerification } from "@beep/repo-docgen/ProofManifest";
import type { FsUtils, NoSuchFileError } from "@beep/repo-utils";
import type * as Digest from "effect/crypto/Digest";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import type * as FileSystem from "effect/FileSystem";
import type * as Path from "effect/Path";
import type { ChildProcessSpawner } from "effect/process/ChildProcessSpawner";
import type { DocgenConfigDocument, DocgenPackageAnalysis, DocgenWorkspacePackage } from "./Operations.ts";
import type { DocgenShard } from "./Shard.ts";

const $I = $RepoCliId.create("commands/Docgen/internal/Local");

/**
 * Render the missing-tag and category diagnostics shared by docgen checks.
 *
 * @param missingTags - Required JSDoc tags absent from the subject.
 * @param categoryIssues - Invalid category diagnostics for the subject.
 * @returns A semicolon-separated diagnostic summary.
 * @category formatting
 * @since 0.0.0
 */
export const renderDocgenIssueText: {
  (categoryIssues: ReadonlyArray<string>): (missingTags: ReadonlyArray<string>) => string;
  (missingTags: ReadonlyArray<string>, categoryIssues: ReadonlyArray<string>): string;
} = dual(2, (missingTags: ReadonlyArray<string>, categoryIssues: ReadonlyArray<string>): string =>
  A.join(
    [
      ...(A.isReadonlyArrayEmpty(missingTags) ? A.empty() : [`missing ${A.join(missingTags, ", ")}`]),
      ...(A.isReadonlyArrayEmpty(categoryIssues) ? A.empty() : [`invalid category: ${A.join(categoryIssues, "; ")}`]),
    ],
    "; "
  )
);

const DEFAULT_LOCAL_PARALLEL = 1 as const;
const DOCGEN_FULL_COMMAND = "bun run docgen" as const;
const DOCGEN_FULL_AGGREGATE_ARGS = ["run", "docs:aggregate"] as const;
const DOCGEN_FULL_METADATA_CHECK_SCOPE = "every package with a canonical docgen.json outDir" as const;
const DOCGEN_LARGEST_PACKAGE = "@beep/repo-cli" as const;
const DOCGEN_STREAM_UI_ARG = "--ui=stream" as const;
const DOCGEN_LOCAL_PACKAGE_INPUT_EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".md", ".mdx"] as const;
const DOCGEN_LOCAL_PACKAGE_INPUT_PREFIXES = ["src/", "docs/"] as const;
const DOCGEN_LOCAL_PACKAGE_INPUT_FILES = [
  "docgen.json",
  "package.json",
  "README.md",
  "tsconfig.json",
  "tsconfig.build.json",
] as const;
const DOCGEN_LOCAL_FULL_INPUT_FILES = [
  ".bun-version",
  "bun.lock",
  "package.json",
  "turbo.json",
  "tsconfig.json",
  "tsconfig.base.json",
  "tsconfig.packages.json",
] as const;
const DOCGEN_LOCAL_FULL_INPUT_PREFIXES = [
  "packages/tooling/tool/docgen/",
  "packages/tooling/tool/cli/src/commands/Docgen/",
] as const;

class TurboDryRunTaskCache extends S.Opaque<TurboDryRunTaskCache, { readonly brand: unique symbol }>()(
  S.Struct({
    source: S.optionalKey(S.String),
    status: S.optionalKey(S.String),
  }).pipe(
    $I.annoteSchema("TurboDryRunTaskCache", {
      description: "Turbo dry-run cache metadata for one task.",
    })
  )
) {}

class TurboDryRunTask extends S.Opaque<TurboDryRunTask, { readonly brand: unique symbol }>()(
  S.Struct({
    cache: S.optionalKey(TurboDryRunTaskCache),
    package: S.optionalKey(S.String),
    task: S.optionalKey(S.String),
    taskId: S.optionalKey(S.String),
  }).pipe(
    $I.annoteSchema("TurboDryRunTask", {
      description: "Turbo dry-run task record decoded from JSON output.",
    })
  )
) {}

class TurboDryRunDocument extends S.Opaque<TurboDryRunDocument, { readonly brand: unique symbol }>()(
  S.Struct({
    tasks: S.Array(TurboDryRunTask),
  }).pipe(
    $I.annoteSchema("TurboDryRunDocument", {
      description: "Turbo dry-run JSON document.",
    })
  )
) {}

class DocgenProcessDiagnostic extends S.Opaque<DocgenProcessDiagnostic, { readonly brand: unique symbol }>()(
  S.Struct({
    pid: S.FiniteFromString.check(S.isInt(), S.isGreaterThan(0)),
    parentPid: S.FiniteFromString.check(S.isInt(), S.isGreaterThanOrEqualTo(0)),
    elapsedSeconds: S.FiniteFromString.check(S.isInt(), S.isGreaterThanOrEqualTo(0)),
    state: S.NonEmptyString,
    executable: S.NonEmptyString,
  }).pipe(
    $I.annoteSchema("DocgenProcessDiagnostic", {
      description: "Sanitized process identity and state for one member of a stalled docgen child tree.",
    })
  )
) {}

const decodeTurboDryRunDocument = S.decodeUnknownEffect(S.fromJsonString(TurboDryRunDocument));
const decodeDocgenProcessDiagnostic = S.decodeUnknownOption(DocgenProcessDiagnostic);
const encodeJson = S.encodeUnknownEffect(S.fromJsonString(S.Unknown));

type DocgenLocalEnvironment =
  | Digest.Digest
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | FsUtils
  | ChildProcessSpawner
  | Git;
type DocgenLocalOptions = {
  readonly allowFull: boolean;
  readonly base: string;
  readonly full: boolean;
  readonly head: string;
  readonly json: boolean;
  readonly packageSelector: O.Option<string>;
  readonly parallel: number;
  readonly plan: boolean;
  readonly shard?: DocgenShard;
};

const byPackagePathAscending: Order.Order<DocgenWorkspacePackage> = Order.mapInput(
  Order.String,
  (pkg: DocgenWorkspacePackage) => pkg.relativePath
);
const bySelectedPackagePathAscending: Order.Order<DocgenLocalSelectedPackage> = Order.mapInput(
  Order.String,
  (pkg: DocgenLocalSelectedPackage) => pkg.path
);
const normalizeSlashes = (value: string): string => Str.replace(/\\/g, "/")(value);
const normalizedFilePath = flow(Str.trim, normalizeSlashes);
const packagePrefix = (pkg: DocgenWorkspacePackage): string => `${pkg.relativePath}/`;
const localParallel = (parallel: number): number => Math.max(DEFAULT_LOCAL_PARALLEL, parallel);
const turboFilterForPackage = (pkg: DocgenLocalSelectedPackage): string => `--filter=...${pkg.name}`;
const hasPrefix = (prefixes: ReadonlyArray<string>, filePath: string): boolean =>
  A.some(prefixes, (prefix) => Str.startsWith(prefix)(filePath));
const hasExtension = (extensions: ReadonlyArray<string>, filePath: string): boolean =>
  A.some(extensions, (extension) => Str.endsWith(extension)(filePath));
const isExactFile = (files: ReadonlyArray<string>, filePath: string): boolean => A.contains(files, filePath);
const collectOptions = <T>(options: ReadonlyArray<O.Option<T>>): ReadonlyArray<T> => {
  const values = A.empty<T>();
  for (const option of options) {
    if (O.isSome(option)) {
      A.appendInPlace(values, option.value);
    }
  }
  return values;
};

/**
 * **Example** (Plan local docgen work)
 *
 * ```ts
 * import { DocgenLocalMode } from "@beep/repo-cli/commands/Docgen/internal/Local"
 *
 * console.log(DocgenLocalMode.is.scoped("scoped"))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const DocgenLocalMode = LiteralKit(["scoped", "full", "full-required", "noop"]).pipe(
  $I.annoteSchema("DocgenLocalMode", {
    description: "Local docgen execution mode selected by the planner.",
  })
);

/**
 * **Example** (Plan local docgen work)
 *
 * ```ts
 * import type { DocgenLocalMode } from "@beep/repo-cli/commands/Docgen/internal/Local"
 *
 * const mode: DocgenLocalMode = "scoped"
 * console.log(mode) // example value
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type DocgenLocalMode = typeof DocgenLocalMode.Type;

/**
 * **Example** (Plan local docgen work)
 *
 * ```ts
 * import { DocgenLocalSelectedPackage } from "@beep/repo-cli/commands/Docgen/internal/Local"
 *
 * const selected = DocgenLocalSelectedPackage.make({
 *   name: "@beep/schema",
 *   path: "packages/foundation/modeling/schema",
 *   reasons: ["packages/foundation/modeling/schema/src/index.ts"]
 * })
 * console.log(selected.name)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class DocgenLocalSelectedPackage extends S.Opaque<
  DocgenLocalSelectedPackage,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    name: S.String,
    path: S.String,
    reasons: S.Array(S.String),
  }).pipe(
    $I.annoteSchema("DocgenLocalSelectedPackage", {
      description: "Package selected for a local docgen run.",
    })
  )
) {}

/**
 * **Example** (Plan local docgen work)
 *
 * ```ts
 * import { DocgenLocalFullReason } from "@beep/repo-cli/commands/Docgen/internal/Local"
 *
 * const reason = DocgenLocalFullReason.make({
 *   filePath: "turbo.json",
 *   message: "Global docgen input changed"
 * })
 * console.log(reason.message)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class DocgenLocalFullReason extends S.Opaque<DocgenLocalFullReason, { readonly brand: unique symbol }>()(
  S.Struct({
    filePath: S.String,
    message: S.String,
  }).pipe(
    $I.annoteSchema("DocgenLocalFullReason", {
      description: "Reason local docgen must escalate to the full proof.",
    })
  )
) {}

/**
 * **Example** (Plan local docgen work)
 *
 * ```ts
 * import { DocgenLocalPlan } from "@beep/repo-cli/commands/Docgen/internal/Local"
 *
 * const plan = DocgenLocalPlan.make({
 *   base: "origin/main",
 *   changedFiles: [],
 *   fallbackCommand: "bun run docgen",
 *   fullReasons: [],
 *   head: "HEAD",
 *   mode: "noop",
 *   parallel: 1,
 *   selectedPackages: [],
 *   turboArgs: []
 * })
 * console.log(plan.mode)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class DocgenLocalPlan extends S.Opaque<DocgenLocalPlan, { readonly brand: unique symbol }>()(
  S.Struct({
    base: S.String,
    changedFiles: S.Array(S.String),
    fallbackCommand: S.String,
    fullReasons: S.Array(DocgenLocalFullReason),
    head: S.String,
    mode: DocgenLocalMode,
    parallel: S.Finite,
    selectedPackages: S.Array(DocgenLocalSelectedPackage),
    turboArgs: S.Array(S.String),
  }).pipe(
    $I.annoteSchema("DocgenLocalPlan", {
      description: "Planned local docgen proof.",
    })
  )
) {}

/**
 * **Example** (Plan local docgen work)
 *
 * ```ts
 * import { DocgenLocalTurboTask } from "@beep/repo-cli/commands/Docgen/internal/Local"
 *
 * const task = DocgenLocalTurboTask.make({
 *   cacheSource: "LOCAL",
 *   cacheStatus: "HIT",
 *   packageName: "@beep/schema",
 *   taskId: "@beep/schema#docgen"
 * })
 * console.log(task.packageName)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class DocgenLocalTurboTask extends S.Opaque<DocgenLocalTurboTask, { readonly brand: unique symbol }>()(
  S.Struct({
    cacheSource: S.optionalKey(S.String),
    cacheStatus: S.optionalKey(S.String),
    packageName: S.String,
    taskId: S.String,
  }).pipe(
    $I.annoteSchema("DocgenLocalTurboTask", {
      description: "Turbo dry-run package summary used by local docgen.",
    })
  )
) {}

const packageRelativeInput = (pkg: DocgenWorkspacePackage, filePath: string): O.Option<string> =>
  pipe(
    O.some(filePath),
    O.filter(Str.startsWith(packagePrefix(pkg))),
    O.map(Str.replace(new RegExp(`^${Regex.escape(packagePrefix(pkg))}`), ""))
  );

const isPackageLocalDocgenInput = (relativePath: string): boolean =>
  isExactFile(DOCGEN_LOCAL_PACKAGE_INPUT_FILES, relativePath) ||
  (hasPrefix(DOCGEN_LOCAL_PACKAGE_INPUT_PREFIXES, relativePath) &&
    hasExtension(DOCGEN_LOCAL_PACKAGE_INPUT_EXTENSIONS, relativePath));

const fullReasonForFile = (filePath: string): O.Option<DocgenLocalFullReason> => {
  if (isExactFile(DOCGEN_LOCAL_FULL_INPUT_FILES, filePath)) {
    // biome-ignore lint/plugin/prefer-schema-make-option: Fail closed: None reads as a pass here, so a refused input must throw
    return O.some(
      DocgenLocalFullReason.make({
        filePath,
        message: "Global docgen or Turbo input changed.",
      })
    );
  }

  if (hasPrefix(DOCGEN_LOCAL_FULL_INPUT_PREFIXES, filePath)) {
    // biome-ignore lint/plugin/prefer-schema-make-option: Fail closed: None reads as a pass here, so a refused input must throw
    return O.some(
      DocgenLocalFullReason.make({
        filePath,
        message: "Docgen tooling changed.",
      })
    );
  }

  return O.none();
};

const selectPackage = (
  pkg: DocgenWorkspacePackage,
  changedFiles: ReadonlyArray<string>
): O.Option<DocgenLocalSelectedPackage> => {
  const reasons = pipe(
    changedFiles,
    A.map((filePath) =>
      pipe(
        packageRelativeInput(pkg, filePath),
        O.filter(isPackageLocalDocgenInput),
        O.map(() => filePath)
      )
    ),
    collectOptions,
    A.dedupe,
    A.sort(Order.String)
  );

  if (A.isReadonlyArrayEmpty(reasons)) {
    return O.none();
  }

  return DocgenLocalSelectedPackage.makeOption({
    name: pkg.name,
    path: pkg.relativePath,
    reasons,
  });
};

const selectedPackageFromWorkspacePackage = (
  pkg: DocgenWorkspacePackage,
  reasons: ReadonlyArray<string>
): DocgenLocalSelectedPackage =>
  DocgenLocalSelectedPackage.make({
    name: pkg.name,
    path: pkg.relativePath,
    reasons,
  });

const localTurboCacheArgs = (args: ReadonlyArray<string>, ci: boolean): ReadonlyArray<string> =>
  turboCachePlanArgs(resolveTurboCachePlan(readTurboCacheEnvironment(Bun.env), { args, ci }));

// decision: docgen-runs-turbo-with-no-resident-helper
const turboArgsForSelectedPackages = (
  selectedPackages: ReadonlyArray<DocgenLocalSelectedPackage>,
  parallel: number,
  ci: boolean
): ReadonlyArray<string> => {
  const args = [
    ...A.map(selectedPackages, turboFilterForPackage),
    `--concurrency=${localParallel(parallel)}`,
    ...(ci ? ["--summarize"] : []),
    DOCGEN_STREAM_UI_ARG,
    "--no-daemon",
  ];
  return ["turbo", "run", "docgen", ...localTurboCacheArgs(args, ci), ...args];
};

const fullTurboArgs = (parallel: number, ci: boolean): ReadonlyArray<string> => {
  const args = [`--concurrency=${localParallel(parallel)}`, ...(ci ? ["--summarize"] : [])];
  return ["run", "docgen", ...localTurboCacheArgs(args, ci), ...args];
};

type DocgenTurboRun = {
  readonly args: ReadonlyArray<string>;
  readonly label: string;
};

const isTurboSelectionOrWidthArg = (arg: string): boolean => hasPrefix(["--filter=", "--concurrency="], arg);

// decision: docgen-starts-the-largest-package-first
const turboRunsForPackages = (
  run: DocgenTurboRun,
  packages: ReadonlyArray<DocgenWorkspacePackage>,
  parallel: number
): ReadonlyArray<DocgenTurboRun> =>
  localParallel(parallel) > 1 &&
  A.length(packages) > 1 &&
  A.some(packages, (pkg) => pkg.name === DOCGEN_LARGEST_PACKAGE)
    ? [
        {
          label: `${run.label} (${DOCGEN_LARGEST_PACKAGE})`,
          args: A.dedupe([
            ...A.filter(run.args, P.not(isTurboSelectionOrWidthArg)),
            `--filter=${DOCGEN_LARGEST_PACKAGE}`,
            "--concurrency=1",
            DOCGEN_STREAM_UI_ARG,
          ]),
        },
        {
          label: `${run.label} (every other package)`,
          args: A.dedupe([...run.args, `--filter=!${DOCGEN_LARGEST_PACKAGE}`, DOCGEN_STREAM_UI_ARG]),
        },
      ]
    : [run];

const discoverConfiguredPackages = Effect.fn("DocgenLocal.discoverConfiguredPackages")(function* () {
  yield* assertNoOrphanDocgenConfigPaths();
  return yield* discoverDocgenWorkspacePackages().pipe(
    Effect.map(
      flow(
        A.filter((pkg) => pkg.hasDocgenConfig),
        A.sort(byPackagePathAscending)
      )
    )
  );
});

const buildPlanFromChangedFiles = Effect.fn("DocgenLocal.buildPlanFromChangedFiles")(function* (
  options: DocgenLocalOptions,
  repoRoot: string
) {
  const changedFiles = yield* collectChangedFiles(repoRoot, options.base, options.head);
  const packages = yield* discoverConfiguredPackages();
  const selectedPackages = pipe(
    packages,
    A.map((pkg) => selectPackage(pkg, changedFiles)),
    collectOptions
  );
  const fullReasons = pipe(changedFiles, A.map(fullReasonForFile), collectOptions);
  const sortedSelectedPackages = A.sort(selectedPackages, bySelectedPackagePathAscending);
  const mode: DocgenLocalMode = pipe(
    [
      pipe(options.full, O.liftPredicate(P.isTruthy), O.as("full" as const)),
      pipe(fullReasons, O.liftPredicate(A.isReadonlyArrayNonEmpty), O.as("full-required" as const)),
      pipe(sortedSelectedPackages, O.liftPredicate(A.isReadonlyArrayEmpty), O.as("noop" as const)),
    ] satisfies ReadonlyArray<O.Option<DocgenLocalMode>>,
    O.firstSomeOf,
    O.getOrElse(() => "scoped" as const)
  );

  const argument1 = localParallel(options.parallel);
  return DocgenLocalPlan.make({
    base: options.base,
    changedFiles,
    fallbackCommand: DOCGEN_FULL_COMMAND,
    fullReasons,
    head: options.head,
    mode,
    parallel: argument1,
    selectedPackages: sortedSelectedPackages,
    turboArgs:
      mode === "scoped"
        ? [
            ...(yield* Effect.map(isCi, (value) =>
              turboArgsForSelectedPackages(sortedSelectedPackages, options.parallel, value)
            )),
          ]
        : [],
  });
});

const buildFullPlan = (options: DocgenLocalOptions): DocgenLocalPlan =>
  DocgenLocalPlan.make({
    base: options.base,
    changedFiles: A.empty(),
    fallbackCommand: DOCGEN_FULL_COMMAND,
    fullReasons: A.empty(),
    head: options.head,
    mode: "full",
    parallel: localParallel(options.parallel),
    selectedPackages: A.empty(),
    turboArgs: A.empty(),
  });

const buildPlanFromPackage = Effect.fn("DocgenLocal.buildPlanFromPackage")(function* (options: DocgenLocalOptions) {
  const packageSelector = O.getOrUndefined(options.packageSelector);
  if (P.isUndefined(packageSelector)) {
    return yield* DomainError.make({ message: "Expected a package selector." });
  }

  const target = yield* resolveDocgenWorkspacePackage(packageSelector);
  if (!target.hasDocgenConfig) {
    return yield* DomainError.make({
      message: `${target.relativePath} is missing docgen.json. Run "bun run beep docgen init -p ${target.relativePath}" first.`,
    });
  }

  const selectedPackages = [selectedPackageFromWorkspacePackage(target, [`--package ${packageSelector}`])] as const;
  const mode: DocgenLocalMode = options.full ? "full" : "scoped";

  const argument2 = A.empty();
  const argument3 = A.empty();
  const argument4 = localParallel(options.parallel);
  return DocgenLocalPlan.make({
    base: options.base,
    changedFiles: argument2,
    fallbackCommand: DOCGEN_FULL_COMMAND,
    fullReasons: argument3,
    head: options.head,
    mode,
    parallel: argument4,
    selectedPackages,
    turboArgs:
      mode === "scoped"
        ? [
            ...(yield* Effect.map(isCi, (value) =>
              turboArgsForSelectedPackages(selectedPackages, options.parallel, value)
            )),
          ]
        : [],
  });
});

const commandText = (command: string, args: ReadonlyArray<string>): string => A.join([command, ...args], " ");

const DOCGEN_PROCESS_DIAGNOSTIC_LIMIT = 40;
const DOCGEN_PROCESS_DIAGNOSTIC_LINE = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.+?)\s*$/u;
const byDocgenProcessPidAscending: Order.Order<DocgenProcessDiagnostic> = Order.mapInput(
  Order.Number,
  (diagnostic: DocgenProcessDiagnostic) => diagnostic.pid
);

const parseDocgenProcessDiagnostics = (output: string): ReadonlyArray<DocgenProcessDiagnostic> =>
  pipe(
    A.fromIterable(Str.linesIterator(output)),
    A.map(
      flow(
        Str.match(DOCGEN_PROCESS_DIAGNOSTIC_LINE),
        O.flatMap((match) =>
          pipe(
            O.all({
              pid: O.fromUndefinedOr(match[1]),
              parentPid: O.fromUndefinedOr(match[2]),
              elapsedSeconds: O.fromUndefinedOr(match[3]),
              state: O.fromUndefinedOr(match[4]),
              executable: O.fromUndefinedOr(match[5]),
            }),
            O.flatMap(decodeDocgenProcessDiagnostic)
          )
        )
      )
    ),
    A.getSomes,
    A.sort(byDocgenProcessPidAscending)
  );

const PS_COLUMNS_WITHOUT_ARGV = "pid=,ppid=,etimes=,stat=,comm=";

const queryDocgenProcesses = Effect.fn("DocgenLocal.queryDocgenProcesses")(function* (
  repoRoot: string,
  processIds: ReadonlyArray<number>,
  selectChildren: boolean
) {
  if (A.isReadonlyArrayEmpty(processIds)) {
    return O.some(A.empty<DocgenProcessDiagnostic>());
  }

  const result = yield* runCapturedStreams({
    command: "ps",
    args: [
      "-ww",
      "-o",
      PS_COLUMNS_WITHOUT_ARGV,
      selectChildren ? "--ppid" : "-p",
      A.join(
        A.map(processIds, (processId) => `${processId}`),
        ","
      ),
    ],
    cwd: repoRoot,
  }).pipe(Effect.option);

  return pipe(
    result,
    O.map((captured) =>
      captured.exitCode === 0 ? parseDocgenProcessDiagnostics(captured.stdout) : A.empty<DocgenProcessDiagnostic>()
    )
  );
});

const collectDocgenProcessTree = Effect.fn("DocgenLocal.collectDocgenProcessTree")(function* (
  repoRoot: string,
  rootProcessId: number
) {
  const root = yield* queryDocgenProcesses(repoRoot, [rootProcessId], false);
  if (O.isNone(root)) {
    return O.none<ReadonlyArray<DocgenProcessDiagnostic>>();
  }

  let diagnostics = A.take(root.value, DOCGEN_PROCESS_DIAGNOSTIC_LIMIT);
  let frontier = A.map(diagnostics, (diagnostic) => diagnostic.pid);
  let seenProcessIds = HashSet.fromIterable(frontier);

  while (A.isReadonlyArrayNonEmpty(frontier) && A.length(diagnostics) < DOCGEN_PROCESS_DIAGNOSTIC_LIMIT) {
    const children = yield* queryDocgenProcesses(repoRoot, frontier, true);
    if (O.isNone(children)) {
      return O.none<ReadonlyArray<DocgenProcessDiagnostic>>();
    }

    const remaining = DOCGEN_PROCESS_DIAGNOSTIC_LIMIT - A.length(diagnostics);
    const discovered = pipe(
      children.value,
      A.filter((diagnostic) => !HashSet.has(seenProcessIds, diagnostic.pid)),
      A.take(remaining)
    );
    diagnostics = A.appendAll(diagnostics, discovered);
    seenProcessIds = A.reduce(discovered, seenProcessIds, (seen, diagnostic) => HashSet.add(seen, diagnostic.pid));
    frontier = A.map(discovered, (diagnostic) => diagnostic.pid);
  }

  return O.some(A.sort(diagnostics, byDocgenProcessPidAscending));
});

const renderDocgenProcessTree = (diagnostics: ReadonlyArray<DocgenProcessDiagnostic>): string =>
  A.isReadonlyArrayEmpty(diagnostics)
    ? "(none)"
    : A.join(
        A.map(
          diagnostics,
          (diagnostic) =>
            `pid=${diagnostic.pid} ppid=${diagnostic.parentPid} executable=${diagnostic.executable} state=${diagnostic.state} elapsed=${diagnostic.elapsedSeconds}s`
        ),
        "\n"
      );

const logDocgenProcessTree = Effect.fn("DocgenLocal.logDocgenProcessTree")(function* (
  reason: string,
  repoRoot: string,
  rootProcessId: number
) {
  const diagnostics = yield* collectDocgenProcessTree(repoRoot, rootProcessId);
  yield* pipe(
    diagnostics,
    O.match({
      onNone: () => Console.log(`docgen:local: ${reason}: child process-tree diagnostics unavailable`),
      onSome: (rows) => Console.log(`docgen:local: ${reason}: child process tree:\n${renderDocgenProcessTree(rows)}`),
    })
  );
});

const prepareDocgenStep = Effect.fn("DocgenLocal.prepareDocgenStep")(function* (
  label: string,
  command: string,
  args: ReadonlyArray<string>,
  cwd: string
) {
  const step = QualityTaskStep.make({ label, command, args, cwd });
  if (command !== turboBinaryPath(cwd)) return step;
  return yield* resolveTurboCacheStep(step);
});

const runStep = Effect.fn("DocgenLocal.runStep")(function* (
  label: string,
  command: string,
  args: ReadonlyArray<string>,
  cwd: string,
  options: {
    readonly forceKillAfter: Duration.Duration;
    readonly timeout: Duration.Duration;
    readonly timeoutReason: string;
  }
) {
  const step = yield* prepareDocgenStep(label, command, args, cwd);
  const env = yield* turboEnvOverrides(step.command, step.args, Bun.env);
  const cmdTxt = commandText(step.command, step.args);
  return yield* Effect.scoped(
    Effect.gen(function* () {
      yield* Console.log(`[docgen:local] ${label}: started: ${cmdTxt}`);
      const handle = yield* ChildProcess.make(step.command, step.args, {
        cwd,
        env: { ...env, ...(step.env ?? {}) },
        extendEnv: turboEnvExtendsAmbient(step.command, step.args),
        stdin: "inherit",
        stdout: "inherit",
        stderr: "inherit",
        forceKillAfter: options.forceKillAfter,
      }).pipe(Effect.mapError(DomainError.newCause(`Failed to spawn ${cmdTxt}.`)));
      const outcome = yield* Effect.timeoutOption(
        Effect.timed(handle.exitCode).pipe(Effect.mapError(DomainError.newCause(`Failed to await ${cmdTxt}.`))),
        options.timeout
      );
      if (O.isNone(outcome)) {
        yield* logDocgenProcessTree(options.timeoutReason, cwd, handle.pid);
        return false;
      }

      const [elapsed, exitCode] = outcome.value;
      yield* Console.log(`[docgen:local] ${label}: exited ${exitCode} after ${Duration.format(elapsed)}`);
      if (exitCode !== 0) {
        return yield* DomainError.make({
          message: `${label} failed with exit code ${exitCode}.`,
        });
      }
      return true;
    })
  );
});

const collectStepOutput = Effect.fn("DocgenLocal.collectStepOutput")(function* (
  label: string,
  command: string,
  args: ReadonlyArray<string>,
  cwd: string
) {
  const step = yield* prepareDocgenStep(label, command, args, cwd);
  const env = yield* turboEnvOverrides(step.command, step.args, Bun.env);
  yield* Console.log(`[docgen:local] ${label}: ${commandText(step.command, step.args)}`);
  const result = yield* runCapturedStreams({
    command: step.command,
    args: step.args,
    cwd,
    env: { ...env, ...(step.env ?? {}) },
    extendEnv: turboEnvExtendsAmbient(step.command, step.args),
  }).pipe(Effect.mapError(DomainError.newCause(`Failed to collect ${label} output.`)));
  if (result.exitCode !== 0) {
    const details = pipe([Str.trim(result.stdout), Str.trim(result.stderr)], A.filter(Str.isNonEmpty), A.join("\n"));
    return yield* DomainError.make({
      message:
        details.length > 0
          ? `${label} failed with exit code ${result.exitCode}: ${details}`
          : `${label} failed with exit code ${result.exitCode}.`,
    });
  }
  return result.stdout;
});

const decodeTurboDryRun = Effect.fn("DocgenLocal.decodeTurboDryRun")(function* (output: string) {
  return yield* decodeTurboDryRunDocument(output).pipe(
    Effect.mapError(DomainError.newCauseMessage("Failed to decode Turbo docgen dry-run JSON"))
  );
});

const summarizeTurboTasks = (output: TurboDryRunDocument): ReadonlyArray<DocgenLocalTurboTask> =>
  pipe(
    output.tasks,
    A.map((task) => {
      if (task.task !== "docgen" || P.isUndefined(task.package)) {
        return O.none();
      }

      return DocgenLocalTurboTask.makeOption({
        packageName: task.package,
        taskId: task.taskId ?? `${task.package}#docgen`,
        ...(P.isUndefined(task.cache?.source) ? {} : { cacheSource: task.cache.source }),
        ...(P.isUndefined(task.cache?.status) ? {} : { cacheStatus: task.cache.status }),
      });
    }),
    collectOptions,
    A.dedupeWith((left, right) => left.packageName === right.packageName && left.taskId === right.taskId),
    A.sort(Order.mapInput(Order.String, (task: DocgenLocalTurboTask) => task.packageName))
  );

const packageNamesOf = A.map((pkg: DocgenWorkspacePackage) => pkg.name);

type DocgenScopedWork = {
  readonly packages: ReadonlyArray<DocgenWorkspacePackage>;
  readonly turboArgs: ReadonlyArray<string>;
  readonly unassigned: ReadonlyArray<string>;
};

// decision: docgen-splits-into-three-shards
const scopedWorkOf = (
  configured: ReadonlyArray<DocgenWorkspacePackage>,
  selected: ReadonlyArray<DocgenWorkspacePackage>,
  tasks: ReadonlyArray<DocgenLocalTurboTask>,
  turboArgs: ReadonlyArray<string>,
  shard: DocgenShard
): DocgenScopedWork => {
  const assigned = packageNamesOf(configured);
  const assignedNames = HashSet.fromIterable(assigned);
  const ownedNames = HashSet.fromIterable(docgenShardPackages(assigned, shard));
  const packages = A.filter(selected, (pkg) => HashSet.has(ownedNames, pkg.name));
  return {
    packages,
    turboArgs: docgenShardTurboArgs(turboArgs, { assigned, selected: packageNamesOf(packages), shard }),
    unassigned: runsUnassignedDocgenPackages(shard)
      ? pipe(
          tasks,
          A.map((task) => task.packageName),
          A.filter((name) => !HashSet.has(assignedNames, name))
        )
      : A.empty(),
  };
};

const renderPackageList = (packages: ReadonlyArray<DocgenLocalSelectedPackage>): string =>
  A.isReadonlyArrayEmpty(packages)
    ? "(none)"
    : A.join(
        A.map(packages, (pkg) => `${pkg.name} (${pkg.path})`),
        ", "
      );

const renderTurboTaskList = (tasks: ReadonlyArray<DocgenLocalTurboTask>): string =>
  A.isReadonlyArrayEmpty(tasks)
    ? "(none)"
    : A.join(
        A.map(
          tasks,
          (task) =>
            `${task.packageName}${P.isUndefined(task.cacheStatus) ? "" : ` [${task.cacheStatus}${P.isUndefined(task.cacheSource) ? "" : `:${task.cacheSource}`}]`}`
        ),
        ", "
      );

const renderProofStatusList = (statuses: ReadonlyArray<DocgenProofManifestVerification>): string =>
  A.isReadonlyArrayEmpty(statuses)
    ? "(none)"
    : A.join(
        A.map(
          statuses,
          (status) =>
            `${status.packageName} [${status.status}${P.isUndefined(status.reason) ? "" : `: ${status.reason}`}]`
        ),
        ", "
      );

const renderFullReasons = (reasons: ReadonlyArray<DocgenLocalFullReason>): string =>
  A.join(
    A.map(reasons, (reason) => `- ${reason.filePath}: ${reason.message}`),
    "\n"
  );

const renderPlan = Effect.fn("DocgenLocal.renderPlan")(function* (plan: DocgenLocalPlan, shard: O.Option<DocgenShard>) {
  yield* printLines([
    "docgen:local plan",
    `- mode: ${plan.mode}`,
    `- base: ${plan.base}`,
    `- head: ${plan.head}`,
    `- package concurrency: ${plan.parallel}`,
    `- shard: ${describeDocgenShard(shard)}`,
    `- selected packages: ${renderPackageList(plan.selectedPackages)}`,
  ]);
  if (A.isReadonlyArrayNonEmpty(plan.turboArgs)) {
    yield* Console.log(`- turbo command: bunx ${A.join(plan.turboArgs, " ")}`);
  }
  yield* Console.log(`- full proof: ${plan.fallbackCommand}`);
  if (plan.mode === "full") {
    const ci = yield* isCi;
    const turboArgs = fullTurboArgs(plan.parallel, ci);
    yield* Console.log(`- full turbo command: node_modules/.bin/turbo ${A.join(turboArgs, " ")}`);
    if (plan.parallel > 1) {
      yield* Console.log(
        `- full turbo order: ${DOCGEN_LARGEST_PACKAGE} starts first in its own Turbo run, beside every other package`
      );
    }
    yield* Console.log(`- full aggregate command: bun ${A.join(DOCGEN_FULL_AGGREGATE_ARGS, " ")}`);
    yield* Console.log(`- full JSDoc metadata check: ${DOCGEN_FULL_METADATA_CHECK_SCOPE}`);
  }
  if (A.isReadonlyArrayNonEmpty(plan.fullReasons)) {
    yield* Console.log(`- full proof required:\n${renderFullReasons(plan.fullReasons)}`);
  }
});

const renderPlanJson = Effect.fn("DocgenLocal.renderPlanJson")(function* (plan: DocgenLocalPlan) {
  const json = yield* encodeJson(plan).pipe(
    Effect.mapError(DomainError.newCauseMessage("Failed to encode docgen:local plan JSON"))
  );
  yield* Console.log(`${json}\n`);
});

const logDocumentationFailure = Effect.fn("DocgenLocal.logDocumentationFailure")(function* (
  analysis: DocgenPackageAnalysis
) {
  yield* Console.error(
    `docgen:local: ${analysis.packagePath} has ${analysis.summary.missingDocumentation} export(s) missing docgen metadata`
  );
  yield* Effect.forEach(
    analysis.exports,
    Effect.fnUntraced(function* (issue) {
      const issueText = renderDocgenIssueText(issue.missingTags, issue.categoryIssues);
      if (Str.isNonEmpty(issueText)) {
        yield* Console.error(`  ${issue.filePath}:${issue.line} ${issue.name} ${issueText}`);
      }
    }),
    { concurrency: 1, discard: true }
  );
});

const checkPackageDocumentation = Effect.fn("DocgenLocal.checkPackageDocumentation")(function* (
  packages: ReadonlyArray<DocgenWorkspacePackage>,
  parallel: number
) {
  const analyses = yield* Effect.forEach(packages, analyzePackageDocumentation, {
    concurrency: localParallel(parallel),
  });
  const failures = A.filter(analyses, (analysis) => analysis.summary.missingDocumentation > 0);

  yield* Effect.forEach(failures, logDocumentationFailure, { concurrency: 1, discard: true });

  if (A.isReadonlyArrayNonEmpty(failures)) {
    return yield* DomainError.make({
      message: `docgen:local JSDoc check failed for ${A.length(failures)} package(s).`,
    });
  }
});

/**
 * Decide whether a Docgen configuration emits the canonical aggregate input.
 *
 * **Example** (Exclude a focused quality-analysis output)
 *
 * ```ts
 * import { DocgenConfigDocument, isCanonicalDocgenAggregateConfigForTesting } from "@beep/repo-cli/test/Docgen"
 *
 * const config = DocgenConfigDocument.make({
 *   srcDir: ".",
 *   outDir: ".jsdoc-loop/generated-docs"
 * })
 * console.log(isCanonicalDocgenAggregateConfigForTesting(config)) // false
 * ```
 *
 * @param config - Parsed package-local Docgen configuration.
 * @returns Whether the configured output is the canonical `docs/modules` tree.
 * @category testing
 * @since 0.0.0
 */
export const isCanonicalDocgenAggregateConfigForTesting = (config: DocgenConfigDocument): boolean =>
  P.isUndefined(config.outDir) || config.outDir === "docs";

/**
 * Aggregate canonical Docgen outputs while ignoring focused auxiliary outputs.
 *
 * **Example** (Build the aggregate effect)
 *
 * ```ts
 * import { aggregateDocgenPackagesForTesting } from "@beep/repo-cli/test/Docgen"
 *
 * const aggregate = aggregateDocgenPackagesForTesting([])
 * console.log(aggregate)
 * ```
 *
 * Exposed through the test kit so the canonical and non-canonical configuration
 * branches can be exercised without spawning Turbo.
 *
 * @param packages - Resolved workspace packages emitted by the scoped Turbo plan.
 * @returns An effect yielding the number of packages that produced aggregate output.
 * @category testing
 * @since 0.0.0
 */
export const aggregateDocgenPackagesForTesting = Effect.fn("DocgenLocal.aggregatePackages")(function* (
  packages: ReadonlyArray<DocgenWorkspacePackage>
) {
  let aggregateCount = 0;
  for (const pkg of packages) {
    const config = yield* loadDocgenConfigDocument(pkg.absolutePath);
    if (!isCanonicalDocgenAggregateConfigForTesting(config)) {
      yield* Console.log(`docgen:local: skipped aggregation for ${pkg.name} (non-canonical outDir: ${config.outDir})`);
      continue;
    }

    const results = yield* aggregateGeneratedDocs({ package: pkg.relativePath });
    aggregateCount += A.length(results);
    for (const result of results) {
      yield* Console.log(`docgen:local: aggregated ${result.packagePath} -> docs/generated/${result.docsOutputPath}`);
    }
  }
  return aggregateCount;
});

const verifyPackageProofManifest = (pkg: DocgenWorkspacePackage) =>
  verifyDocgenProofManifest(pkg.absolutePath, pkg.name).pipe(
    Effect.mapError((cause) =>
      DomainError.make({
        message: `Failed to verify docgen proof manifest for ${pkg.name}.`,
        cause,
      })
    )
  );

type DocgenConfiguredPackage = readonly [pkg: DocgenWorkspacePackage, config: DocgenConfigDocument];

const loadConfiguredPackage = (pkg: DocgenWorkspacePackage) =>
  loadDocgenConfigDocument(pkg.absolutePath).pipe(Effect.map((config): DocgenConfiguredPackage => [pkg, config]));

const canonicalConfigResult = ([pkg, config]: DocgenConfiguredPackage): Result.Result<
  DocgenWorkspacePackage,
  DocgenConfiguredPackage
> => (isCanonicalDocgenAggregateConfigForTesting(config) ? Result.succeed(pkg) : Result.fail([pkg, config]));

const logSkippedMetadataCheck = ([pkg, config]: DocgenConfiguredPackage) =>
  Console.log(`docgen:local: skipped JSDoc metadata check for ${pkg.name} (non-canonical outDir: ${config.outDir})`);

/**
 * Filter metadata-check candidates to packages with a canonical docgen outDir,
 * logging each skipped package for both scoped and full proofs.
 *
 * **Example** (Filter discovered metadata candidates)
 *
 * ```ts
 * import { filterDocgenMetadataCheckPackagesForTesting } from "@beep/repo-cli/test/Docgen"
 * import * as Effect from "effect/Effect"
 *
 * const checkable = filterDocgenMetadataCheckPackagesForTesting([], 2)
 * console.log(Effect.isEffect(checkable)) // true
 * ```
 *
 * @param packages - Candidate packages: every configured package (full) or the planner's direct selections (scoped).
 * @param parallel - Maximum concurrent docgen.json reads.
 * @returns An effect yielding the packages whose metadata the proof checks.
 * @category testing
 * @since 0.0.0
 */
export const filterDocgenMetadataCheckPackagesForTesting = Effect.fn("DocgenLocal.filterMetadataCheckPackages")(
  function* (packages: ReadonlyArray<DocgenWorkspacePackage>, parallel: number) {
    const configured = yield* Effect.forEach(packages, loadConfiguredPackage, { concurrency: localParallel(parallel) });
    const [checked, skipped] = A.partition(configured, canonicalConfigResult);
    yield* Effect.forEach(skipped, logSkippedMetadataCheck, { concurrency: 1, discard: true });
    return checked;
  }
);

type DocgenFullWork = {
  readonly packages: ReadonlyArray<DocgenWorkspacePackage>;
  readonly turboArgs: ReadonlyArray<string>;
};

// decision: docgen-splits-into-three-shards
const fullShardWorkOf = Effect.fn("DocgenLocal.fullShardWorkOf")(function* (
  configured: ReadonlyArray<DocgenWorkspacePackage>,
  turboArgs: ReadonlyArray<string>,
  shard: DocgenShard
): Effect.fn.Return<DocgenFullWork, DomainError | NoSuchFileError, FileSystem.FileSystem | Path.Path | FsUtils> {
  yield* Effect.flatMap(discoverDocgenWorkspacePackages(), assertUniqueDocsOutputPaths);
  const packages = docgenShardPackages(configured, shard);
  yield* Console.log(
    `docgen:local: shard ${renderDocgenShard(shard)} owns ${A.length(packages)} of ${A.length(configured)} package(s)`
  );
  return {
    packages,
    turboArgs: docgenShardTurboArgs(turboArgs, {
      assigned: packageNamesOf(configured),
      selected: packageNamesOf(packages),
      shard,
    }),
  };
});

// decision: docgen-proofs-check-metadata-before-generating
// decision: docgen-runs-turbo-with-no-resident-helper
// decision: docgen-steps-retry-under-a-stall-watchdog
const runFullDocgen = Effect.fn("DocgenLocal.runFullDocgen")(function* (
  repoRoot: string,
  parallel: number,
  shard: O.Option<DocgenShard>
) {
  const configured = yield* discoverConfiguredPackages();
  const ci = yield* isCi;
  const turboArgs = fullTurboArgs(parallel, ci);
  const work = yield* O.match(shard, {
    onNone: () => Effect.succeed<DocgenFullWork>({ packages: configured, turboArgs }),
    onSome: (selected) => fullShardWorkOf(configured, turboArgs, selected),
  });
  if (A.isReadonlyArrayEmpty(work.packages) && O.exists(shard, P.not(runsUnassignedDocgenPackages))) {
    yield* Console.log("docgen:local: this shard owns no package");
    return;
  }
  const packages = yield* filterDocgenMetadataCheckPackagesForTesting(work.packages, parallel);
  yield* Console.log(`docgen:local: checking JSDoc metadata for ${A.length(packages)} package(s)`);
  yield* checkPackageDocumentation(packages, parallel);
  const budget = docgenStepBudgetOf(shard, fullDocgenStepBudget);
  yield* runTurboDocgen(
    turboRunsForPackages({ label: "full turbo docgen", args: work.turboArgs }, packages, parallel),
    repoRoot,
    budget
  );
  yield* runStepWithStallWatchdog(
    "full docs aggregate",
    "bun",
    DOCGEN_FULL_AGGREGATE_ARGS,
    repoRoot,
    O.isSome(shard) ? shardedDocgenAggregateBudget : fullDocgenStepBudget
  );
});

// decision: docgen-runs-turbo-with-no-resident-helper
const turboBinaryPath = (repoRoot: string): string => `${repoRoot}/node_modules/.bin/turbo`;

const directTurboArgs = (turboArgs: ReadonlyArray<string>): ReadonlyArray<string> => A.drop(turboArgs, 1);

// decision: docgen-steps-retry-under-a-stall-watchdog
type DocgenStepBudget = {
  readonly first: Duration.Duration;
  readonly retry: Duration.Duration;
};

// decision: docgen-steps-retry-under-a-stall-watchdog
const scopedDocgenStepBudget: DocgenStepBudget = {
  first: Duration.minutes(15),
  retry: Duration.minutes(10),
};

// decision: docgen-steps-retry-under-a-stall-watchdog
const fullDocgenStepBudget: DocgenStepBudget = {
  first: Duration.minutes(45),
  retry: Duration.minutes(30),
};

// decision: docgen-steps-retry-under-a-stall-watchdog
const shardedDocgenStepBudget: DocgenStepBudget = {
  first: Duration.seconds(200),
  retry: Duration.seconds(60),
};

// decision: docgen-steps-retry-under-a-stall-watchdog
const shardedDocgenAggregateBudget: DocgenStepBudget = {
  first: Duration.seconds(15),
  retry: Duration.seconds(15),
};

const docgenStepBudgetOf = (shard: O.Option<DocgenShard>, unsharded: DocgenStepBudget): DocgenStepBudget =>
  O.isSome(shard) ? shardedDocgenStepBudget : unsharded;

// decision: docgen-steps-retry-under-a-stall-watchdog
const docgenStepForceKillAfter = Duration.seconds(20);

// decision: docgen-steps-retry-under-a-stall-watchdog
const runStepWithStallWatchdog = Effect.fn("DocgenLocal.runStepWithStallWatchdog")(function* (
  label: string,
  command: string,
  args: ReadonlyArray<string>,
  repoRoot: string,
  budget: DocgenStepBudget
) {
  const attempt = (attemptLabel: string, timeout: Duration.Duration, timeoutReason: string) =>
    runStep(attemptLabel, command, args, repoRoot, {
      forceKillAfter: docgenStepForceKillAfter,
      timeout,
      timeoutReason,
    });

  const firstSucceeded = yield* attempt(label, budget.first, `after abandoning ${label}`);
  if (firstSucceeded) {
    return;
  }

  yield* Console.log(
    `docgen:local: ${label} never returned within ${Duration.format(budget.first)}; abandoning it and retrying once against the warm cache.`
  );

  const retrySucceeded = yield* attempt(`${label} (retry)`, budget.retry, `after the ${label} retry also stalled`);
  if (!retrySucceeded) {
    return yield* DomainError.make({
      message: `${label} never returned within ${Duration.format(budget.retry)} on retry; see the child process-tree diagnostics above.`,
    });
  }

  yield* Console.log(`docgen:local: ${label} retry succeeded after the first attempt stalled.`);
});

// decision: docgen-starts-the-largest-package-first
const runTurboDocgen = Effect.fn("DocgenLocal.runTurboDocgen")(function* (
  runs: ReadonlyArray<DocgenTurboRun>,
  repoRoot: string,
  budget: DocgenStepBudget
) {
  yield* Effect.forEach(
    runs,
    (run) => runStepWithStallWatchdog(run.label, turboBinaryPath(repoRoot), run.args, repoRoot, budget),
    { concurrency: "unbounded", discard: true }
  );
});

/**
 * Run one docgen child under the stall watchdog.
 *
 * **Details**
 *
 * Exposed so the stall path can be exercised directly. It only triggers against
 * a child that outlives its budget, which no production call reproduces on
 * demand, and the budgets the real callers use are measured in minutes.
 *
 * **Example** (Bound a child that exits normally)
 *
 * ```ts
 * import { runDocgenStepWithStallWatchdogForTesting } from "@beep/repo-cli/test/Docgen"
 * import * as Duration from "effect/Duration";
 * const step = runDocgenStepWithStallWatchdogForTesting("probe", "true", [], "/repo", {
 *   first: Duration.seconds(5),
 *   retry: Duration.seconds(5)
 * })
 * console.log(step)
 * ```
 *
 * @param label - Operator-facing step label.
 * @param command - Executable to spawn.
 * @param args - Arguments passed to the executable.
 * @param repoRoot - Working directory for the child.
 * @param budget - First-attempt and retry ceilings.
 * @returns An effect completing when the step exits, failing if both attempts stall.
 * @category testing
 * @since 0.0.0
 */
export const runDocgenStepWithStallWatchdogForTesting = runStepWithStallWatchdog;

/**
 * Select the directly changed packages whose documentation metadata must be
 * checked during a scoped run. Turbo may expand the execution set to include
 * dependents, but the metadata ratchet applies only to the planner's direct
 * selections.
 *
 * @param packages - Packages in Turbo's expanded docgen task graph.
 * @param selectedPackages - Packages directly selected from changed files.
 * @returns Expanded packages that were directly selected by the planner.
 * @category testing
 * @since 0.0.0
 */
export const selectDirectDocgenPackagesForTesting: {
  (
    selectedPackages: ReadonlyArray<DocgenLocalSelectedPackage>
  ): (packages: ReadonlyArray<DocgenWorkspacePackage>) => ReadonlyArray<DocgenWorkspacePackage>;
  (
    packages: ReadonlyArray<DocgenWorkspacePackage>,
    selectedPackages: ReadonlyArray<DocgenLocalSelectedPackage>
  ): ReadonlyArray<DocgenWorkspacePackage>;
} = dual(
  2,
  (
    packages: ReadonlyArray<DocgenWorkspacePackage>,
    selectedPackages: ReadonlyArray<DocgenLocalSelectedPackage>
  ): ReadonlyArray<DocgenWorkspacePackage> => {
    const selectedNames = HashSet.fromIterable(A.map(selectedPackages, (selected) => selected.name));
    return A.filter(packages, (pkg) => HashSet.has(selectedNames, pkg.name));
  }
);

const runScopedDocgen = Effect.fn("DocgenLocal.runScopedDocgen")(function* (
  plan: DocgenLocalPlan,
  repoRoot: string,
  shard: O.Option<DocgenShard>
) {
  const dryRunOutput = yield* collectStepOutput(
    "turbo dry-run",
    turboBinaryPath(repoRoot),
    [...directTurboArgs(plan.turboArgs), "--dry-run=json"],
    repoRoot
  );
  const dryRun = yield* decodeTurboDryRun(dryRunOutput);
  const turboTasks = summarizeTurboTasks(dryRun);
  yield* Console.log(`docgen:local: expanded Turbo packages: ${renderTurboTaskList(turboTasks)}`);

  const configured = yield* discoverConfiguredPackages();
  const taskNames = HashSet.fromIterable(A.map(turboTasks, (task) => task.packageName));
  const selected = A.filter(configured, (pkg) => HashSet.has(taskNames, pkg.name));
  if (A.isReadonlyArrayEmpty(selected)) {
    yield* Console.log("docgen:local: no Turbo docgen tasks selected");
    return;
  }

  const wholeTurboArgs = directTurboArgs(plan.turboArgs);
  const { packages, turboArgs, unassigned } = O.match(shard, {
    onNone: (): DocgenScopedWork => ({ packages: selected, turboArgs: wholeTurboArgs, unassigned: A.empty() }),
    onSome: (value) => scopedWorkOf(configured, selected, turboTasks, wholeTurboArgs, value),
  });
  if (A.isReadonlyArrayEmpty(packages) && A.isReadonlyArrayEmpty(unassigned)) {
    yield* Console.log("docgen:local: this shard owns no selected package");
    return;
  }

  const [proofElapsed, proofStatuses] = yield* Effect.timed(
    Effect.forEach(packages, verifyPackageProofManifest, {
      concurrency: localParallel(plan.parallel),
    })
  );
  yield* Console.log(`docgen:local: proof manifests: ${renderProofStatusList(proofStatuses)}`);
  yield* Console.log(
    `docgen:local: verified ${A.length(proofStatuses)} proof manifest(s) in ${Duration.format(proofElapsed)}`
  );

  if (A.isReadonlyArrayEmpty(unassigned) && A.every(proofStatuses, (status) => status.status === "current")) {
    yield* Console.log(`docgen:local: reused ${A.length(proofStatuses)} current package proof manifest(s)`);
  } else {
    const selectedPackages = selectDirectDocgenPackagesForTesting(packages, plan.selectedPackages);
    const metadataCheckPackages = yield* filterDocgenMetadataCheckPackagesForTesting(selectedPackages, plan.parallel);
    yield* checkPackageDocumentation(metadataCheckPackages, plan.parallel);
    yield* runTurboDocgen(
      turboRunsForPackages({ label: "turbo docgen", args: turboArgs }, packages, plan.parallel),
      repoRoot,
      docgenStepBudgetOf(shard, scopedDocgenStepBudget)
    );
  }

  yield* Console.log(`docgen:local: aggregating ${A.length(packages)} package(s) into docs/generated`);
  const [aggregateElapsed, aggregateCount] = yield* Effect.timed(aggregateDocgenPackagesForTesting(packages));
  yield* Console.log(
    `docgen:local: aggregated ${aggregateCount} of ${A.length(packages)} package(s) in ${Duration.format(aggregateElapsed)}`
  );
});

/**
 * Select package-local docgen targets for changed files.
 *
 * **Example** (Plan local docgen work)
 *
 * ```ts
 * import { selectDocgenLocalPackagesForTesting } from "@beep/repo-cli/commands/Docgen/internal/Local"
 *
 * const selected = selectDocgenLocalPackagesForTesting([], [
 *   "packages/foundation/modeling/schema/src/index.ts"
 * ])
 * console.log(selected.length)
 * ```
 *
 * @param packages - Workspace packages eligible for docgen selection.
 * @param changedFiles - Repo-relative changed file paths to classify.
 * @returns Packages selected for a scoped local docgen run.
 * @category testing
 * @since 0.0.0
 */
export const selectDocgenLocalPackagesForTesting: {
  (
    changedFiles: ReadonlyArray<string>
  ): (packages: ReadonlyArray<DocgenWorkspacePackage>) => ReadonlyArray<DocgenLocalSelectedPackage>;
  (
    packages: ReadonlyArray<DocgenWorkspacePackage>,
    changedFiles: ReadonlyArray<string>
  ): ReadonlyArray<DocgenLocalSelectedPackage>;
} = dual(2, (packages: ReadonlyArray<DocgenWorkspacePackage>, changedFiles: ReadonlyArray<string>) =>
  pipe(
    packages,
    A.map((pkg) => selectPackage(pkg, A.map(changedFiles, normalizedFilePath))),
    collectOptions,
    A.sort(bySelectedPackagePathAscending)
  )
);

/**
 * Build Turbo argv for local docgen targets.
 *
 * **Details**
 *
 * `--summarize` is passed only under CI, where the hosted lane reads the run
 * summary back. `CI` is read through the ambient `ConfigProvider`, so a test
 * pins it by providing one.
 *
 * **Example** (Plan local docgen work outside CI)
 *
 * ```ts
 * import { docgenLocalTurboArgsForTesting } from "@beep/repo-cli/commands/Docgen/internal/Local"
 * import * as ConfigProvider from "effect/ConfigProvider";
 * import * as Effect from "effect/Effect";
 * const args = docgenLocalTurboArgsForTesting([
 *   { name: "@beep/schema", path: "packages/foundation/modeling/schema", reasons: [] }
 * ], 1).pipe(Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({}))))
 * console.log(Effect.isEffect(args)) // true
 * ```
 *
 * @param selectedPackages - Packages selected for local docgen execution.
 * @param parallel - Maximum package concurrency requested by the caller.
 * @returns An effect yielding the Turbo command arguments for the scoped local docgen run.
 * @category testing
 * @since 0.0.0
 */
export const docgenLocalTurboArgsForTesting: {
  (
    parallel: number
  ): (selectedPackages: ReadonlyArray<DocgenLocalSelectedPackage>) => Effect.Effect<ReadonlyArray<string>>;
  (selectedPackages: ReadonlyArray<DocgenLocalSelectedPackage>, parallel: number): Effect.Effect<ReadonlyArray<string>>;
} = dual(2, (selectedPackages: ReadonlyArray<DocgenLocalSelectedPackage>, parallel: number) =>
  Effect.map(isCi, (ci) => turboArgsForSelectedPackages(selectedPackages, parallel, ci))
);

/**
 * Resolve changed files that require the full docgen proof.
 *
 * **Example** (Plan local docgen work)
 *
 * ```ts
 * import { docgenLocalFullReasonsForTesting } from "@beep/repo-cli/commands/Docgen/internal/Local"
 *
 * const reasons = docgenLocalFullReasonsForTesting(["turbo.json"])
 * console.log(reasons[0]?.filePath)
 * ```
 *
 * @param changedFiles - Repo-relative changed file paths to classify.
 * @returns Reasons the changed file set requires the full docgen proof.
 * @category testing
 * @since 0.0.0
 */
export const docgenLocalFullReasonsForTesting = (
  changedFiles: ReadonlyArray<string>
): ReadonlyArray<DocgenLocalFullReason> =>
  flow(A.map(normalizedFilePath), A.map(fullReasonForFile), collectOptions)(changedFiles);

const buildDocgenLocalPlanWithRepoRoot = Effect.fn("DocgenLocal.buildDocgenLocalPlanWithRepoRoot")(function* (
  options: DocgenLocalOptions,
  repoRoot: string
) {
  if (options.full) {
    return buildFullPlan(options);
  }
  return yield* O.isSome(options.packageSelector)
    ? buildPlanFromPackage(options)
    : buildPlanFromChangedFiles(options, repoRoot);
});

/**
 * Build a local docgen plan from repository state and command options.
 *
 * **Example** (Plan local docgen work)
 *
 * ```ts
 * import { buildDocgenLocalPlan } from "@beep/repo-cli/commands/Docgen/internal/Local"
 * import * as Effect from "effect/Effect";
 * import * as O from "effect/Option"
 *
 * const program = buildDocgenLocalPlan({
 *   allowFull: false,
 *   base: "origin/main",
 *   full: false,
 *   head: "HEAD",
 *   json: false,
 *   packageSelector: O.none(),
 *   parallel: 1,
 *   plan: true
 * })
 * console.log(Effect.isEffect(program))
 * ```
 *
 * @category workflows
 * @since 0.0.0
 */
export const buildDocgenLocalPlan: (
  options: DocgenLocalOptions
) => Effect.Effect<
  DocgenLocalPlan,
  DomainError | NoSuchFileError,
  SecureRandom.SecureRandom | FileSystem.FileSystem | Path.Path | FsUtils | ChildProcessSpawner | Git
> = Effect.fn("DocgenLocal.buildDocgenLocalPlan")(function* (options) {
  const repoRoot = yield* findRepoRoot();
  return yield* buildDocgenLocalPlanWithRepoRoot(options, repoRoot);
});

const executeDocgenLocalPlan = Effect.fn("DocgenLocal.executeDocgenLocalPlan")(function* (
  options: DocgenLocalOptions,
  plan: DocgenLocalPlan,
  repoRoot: string
): Effect.fn.Return<DocgenLocalPlan, CliReportedExit | DomainError | NoSuchFileError, DocgenLocalEnvironment> {
  const shard = O.fromUndefinedOr(options.shard);
  if (options.plan) {
    return yield* plan.mode === "full-required"
      ? failWithReportedExit("docgen:local: full docgen proof required.")
      : Effect.succeed(plan);
  }
  if (plan.mode === "full-required") {
    if (!options.allowFull) {
      yield* Console.error('docgen:local: full docgen proof required; re-run with "--full" to execute it.');
      return yield* failWithReportedExit("docgen:local: full docgen proof required.");
    }
    yield* Console.log("docgen:local: full docgen proof required; executing it (--allow-full).");
    yield* runFullDocgen(repoRoot, plan.parallel, shard);
    return plan;
  }
  if (plan.mode === "noop") {
    yield* Console.log("docgen:local: no package-local docgen inputs changed");
    return plan;
  }
  if (plan.mode === "full") {
    yield* runFullDocgen(repoRoot, plan.parallel, shard);
    return plan;
  }
  yield* runScopedDocgen(plan, repoRoot, shard);
  return plan;
});

/**
 * Run the bounded local docgen proof.
 *
 * **Example** (Plan local docgen work)
 *
 * ```ts
 * import { runDocgenLocal } from "@beep/repo-cli/commands/Docgen/internal/Local"
 * import * as Effect from "effect/Effect";
 * import * as O from "effect/Option"
 *
 * const program = runDocgenLocal({
 *   base: "origin/main",
 *   full: false,
 *   head: "HEAD",
 *   json: false,
 *   packageSelector: O.none(),
 *   parallel: 1,
 *   plan: true
 * })
 * console.log(Effect.isEffect(program))
 * ```
 *
 * @category workflows
 * @since 0.0.0
 */
export const runDocgenLocal: (
  options: DocgenLocalOptions
) => Effect.Effect<DocgenLocalPlan, CliReportedExit | DomainError | NoSuchFileError, DocgenLocalEnvironment> =
  Effect.fn("DocgenLocal.runDocgenLocal")(function* (options) {
    if (options.json && !options.plan) {
      return yield* DomainError.make({
        message: "--json requires --plan for docgen:local so stdout remains machine-readable.",
      });
    }

    const repoRoot = yield* findRepoRoot();
    const plan = yield* buildDocgenLocalPlanWithRepoRoot(options, repoRoot);

    if (options.json) {
      yield* renderPlanJson(plan);
    } else {
      yield* renderPlan(plan, O.fromUndefinedOr(options.shard));
    }

    return yield* executeDocgenLocalPlan(options, plan, repoRoot);
  });
