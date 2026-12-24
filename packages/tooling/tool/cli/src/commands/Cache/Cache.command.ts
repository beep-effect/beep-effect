/**
 * Turbo cache recovery, restoration probes, and evidence dashboard.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { Git } from "@beep/git/Git";
import { GitCommand } from "@beep/git/GitCommand";
import { failWithReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import { readContainedFileBytesNoFollow, writeContainedFileString } from "@beep/repo-cli-kit/cli/FsGuards";
import { TurboCacheEnvName } from "@beep/repo-cli-kit/cli/TurboCache";
import { nearestRank } from "@beep/repo-cli-kit/stats/NearestRank";
import { A, Str, thunk0 } from "@beep/utils";
import * as Clock from "effect/Clock";
import * as Config from "effect/Config";
import * as Console from "effect/Console";
import * as Argument from "effect/cli/Argument";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { dual } from "effect/Function";
import * as MutableHashMap from "effect/MutableHashMap";
import * as MutableHashSet from "effect/MutableHashSet";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import { adaptGitKitError } from "../../internal/repo-run/GitExec.ts";
import { CacheCommandError } from "./Cache.errors.ts";
import { verifyCacheIdentityLintProfile, writeCacheIdentityLintProfile } from "./Cache.profile.ts";
import { cacheR2Command } from "./Cache.r2.command.ts";
import { runCacheRuntimeTasks } from "./Cache.runtime.ts";
import {
  CacheDashboardReport,
  CacheDashboardReportJson,
  CacheLambdaSummary,
  CacheRemoteReadsRequest,
  CacheRunMode,
  CacheWallTime,
  CacheWarmLane,
  CacheWarmReceipt,
  CacheWarmReceiptJson,
} from "./Cache.schemas.ts";
import type { GitCommandErrorAdapter } from "../../internal/repo-run/GitExec.ts";

const TurboTaskCache = S.Struct({
  status: S.String,
  source: S.optionalKey(S.String),
});

const TurboTaskExecution = S.Struct({
  startTime: S.Finite,
  endTime: S.Finite,
});

const TurboTaskSummary = S.Struct({
  taskId: S.String,
  hash: S.String,
  directory: S.optionalKey(S.String),
  cache: S.optionalKey(TurboTaskCache),
  execution: S.optionalKey(TurboTaskExecution),
});

const TurboExecutionSummary = S.Struct({
  command: S.String,
  startTime: S.Finite,
  endTime: S.Finite,
});

const TurboScmSummary = S.Struct({ sha: S.optionalKey(S.String) });

const TurboRunSummary = S.Struct({
  execution: TurboExecutionSummary,
  tasks: S.Array(TurboTaskSummary),
  scm: S.optionalKey(TurboScmSummary),
  globalCacheInputs: S.optionalKey(S.Unknown),
});

type TurboRunSummary = typeof TurboRunSummary.Type;
const decodeUnknownTurboRunSummary = S.decodeUnknownEffect(TurboRunSummary);
const decodeRuntimeArguments = S.decodeUnknownEffect(S.Array(S.String));

const runText = (command: ReadonlyArray<string>, cwd: string): Effect.Effect<string, CacheCommandError> =>
  Effect.try({
    try: () => Bun.spawnSync({ cmd: [...command], cwd, stdout: "pipe", stderr: "pipe", env: Bun.env }),
    catch: (cause) => CacheCommandError.new(`Unable to run ${A.join(command, " ")}.`, cause),
  }).pipe(
    Effect.flatMap((result) =>
      result.success
        ? Effect.succeed(Str.trim(result.stdout.toString()))
        : Effect.fail(
            CacheCommandError.new(
              `${A.join(command, " ")} exited ${result.exitCode}: ${Str.trim(result.stderr.toString())}`
            )
          )
    )
  );

const runInherited = (command: ReadonlyArray<string>, cwd: string): Effect.Effect<CacheWarmLane, CacheCommandError> =>
  Effect.gen(function* () {
    const started = yield* Clock.currentTimeMillis;
    const exitCode = yield* Effect.tryPromise({
      try: () => Bun.spawn([...command], { cwd, stdout: "inherit", stderr: "inherit", env: Bun.env }).exited,
      catch: (cause) => CacheCommandError.new(`Unable to run ${A.join(command, " ")}.`, cause),
    });
    const ended = yield* Clock.currentTimeMillis;
    return CacheWarmLane.make({ command, durationMs: S.Natural.make(ended - started), exitCode });
  }).pipe(
    Effect.filterOrFail(
      (lane) => lane.exitCode === 0,
      (lane) => CacheCommandError.new(`${A.join(command, " ")} exited ${lane.exitCode}.`)
    )
  );

type CacheWarmRunner = (command: ReadonlyArray<string>, cwd: string) => Effect.Effect<CacheWarmLane, CacheCommandError>;

const writeEncoded = Effect.fn("Cache.writeEncoded")(function* <A>(
  value: A,
  codec: { readonly encode: (value: A) => Effect.Effect<string, S.SchemaError> },
  output: O.Option<string>,
  print = true,
  maxBytes: O.Option<number> = O.none(),
  privateOutput: O.Option<FileSystem.FileSystem> = O.none()
) {
  const encoded = yield* codec.encode(value).pipe(CacheCommandError.mapError("Failed to encode cache report."));
  if (O.exists(maxBytes, (limit) => new TextEncoder().encode(encoded).byteLength + 1 > limit))
    return yield* CacheCommandError.new("Cache report exceeds its configured byte bound.");
  if (O.isSome(output)) {
    if (O.isSome(privateOutput)) {
      yield* privateOutput.value
        .writeFileString(output.value, `${encoded}\n`, { flag: "wx", mode: 0o600 })
        .pipe(CacheCommandError.mapError(`Failed to write new private report ${output.value}.`));
    } else
      yield* Effect.tryPromise({
        try: () => Bun.write(output.value, `${encoded}\n`),
        catch: (cause) => CacheCommandError.new(`Failed to write ${output.value}.`, cause),
      });
  }
  if (print) yield* Console.log(encoded);
});

const requiredWarmEnvironment = ["TURBO_API", "TURBO_TOKEN", "TURBO_TEAM"] as const;

const assertWarmEnvironment = Effect.fn("Cache.assertWarmEnvironment")(function* () {
  for (const name of requiredWarmEnvironment) {
    if (Str.isEmpty(Str.trim(Bun.env[name] ?? ""))) {
      return yield* CacheCommandError.new(`cache warm requires ephemeral ${name} injection.`);
    }
  }
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: Declared in turbo.json global.passThroughEnv, which Biome cannot read. Owner: @beep/repo-cli. Exit: Biome reads turbo global.* declarations, or the name joins allowedEnvVars (#1855).
  if (Str.startsWith("op://")(Bun.env.TURBO_TOKEN ?? "")) {
    return yield* CacheCommandError.new(
      "Resolve the write token through `op run`; cache warm never stores references."
    );
  }
});

const cacheGitErrors: GitCommandErrorAdapter<CacheCommandError> = {
  onSpawnFailure: (commandLine) => (cause) => CacheCommandError.new(`Unable to run ${commandLine}.`, cause),
  onNonZeroExit: ({ commandLine, exitCode, output }) =>
    CacheCommandError.new(`${commandLine} exited ${exitCode}: ${Str.trim(output)}`),
  onTruncated: O.none(),
};

const readWarmGitIdentity = Effect.fn("Cache.readWarmGitIdentity")(function* (repoRoot: string) {
  const git = yield* Git;
  const tracked = { untrackedFiles: "normal" } as const;
  const revision = (ref: string) =>
    git.revParse(repoRoot, ref).pipe(Effect.mapError(adaptGitKitError(GitCommand.revParse(ref), cacheGitErrors)));
  const [status, head, base, tree] = yield* Effect.all(
    [
      git.status(repoRoot, tracked).pipe(Effect.mapError(adaptGitKitError(GitCommand.status(tracked), cacheGitErrors))),
      revision("HEAD"),
      revision("origin/main"),
      revision("HEAD^{tree}"),
    ],
    { concurrency: 1 }
  );
  return { clean: A.isReadonlyArrayEmpty(status), head, base, tree };
});

const assertWarmPreconditions = Effect.fn("Cache.assertWarmPreconditions")(function* (repoRoot: string) {
  const [identity, actualBun, pinnedBun] = yield* Effect.all(
    [
      readWarmGitIdentity(repoRoot),
      runText(["bun", "--version"], repoRoot),
      Effect.tryPromise({
        try: () => Bun.file(`${repoRoot}/.bun-version`).text().then(Str.trim),
        catch: (cause) => CacheCommandError.new("Failed to read .bun-version.", cause),
      }),
    ],
    { concurrency: 1 }
  );
  if (!identity.clean) return yield* CacheCommandError.new("cache warm requires a clean checkout.");
  if (identity.head !== identity.base) {
    return yield* CacheCommandError.new("cache warm requires HEAD to equal origin/main exactly.");
  }
  if (actualBun !== pinnedBun) {
    return yield* CacheCommandError.new(`cache warm requires Bun ${pinnedBun}; found ${actualBun}.`);
  }
  yield* assertWarmEnvironment();
  return { ...identity, actualBun };
});

const assertWarmIdentityUnchanged = Effect.fn("Cache.assertWarmIdentityUnchanged")(function* (
  repoRoot: string,
  expected: { readonly head: string; readonly base: string; readonly tree: string }
) {
  const actual = yield* readWarmGitIdentity(repoRoot);
  if (
    !actual.clean ||
    actual.head !== expected.head ||
    actual.base !== expected.base ||
    actual.tree !== expected.tree ||
    actual.head !== actual.base
  ) {
    return yield* CacheCommandError.new("cache warm checkout changed during execution; refusing receipt.");
  }
});

const turboCacheFlagPrefix = "--cache=";
const turboForceEquivalentCacheFlag = `${turboCacheFlagPrefix}local:w,remote:w`;

// decision: cache-warm-two-pass
const turboWarmStaticTasks = ["build", "check", "lint"] as const;
// decision: cache-warm-two-pass
const turboWarmTestTasks = ["test"] as const;
const turboWarmTestConcurrencyArg = "--concurrency=4";

const turboWarmCommand = (
  tasks: ReadonlyArray<string>,
  extraArgs: ReadonlyArray<string> = A.empty()
): ReadonlyArray<string> => [
  "bun",
  "x",
  "turbo",
  "run",
  ...tasks,
  turboForceEquivalentCacheFlag,
  ...extraArgs,
  "--summarize",
];

const runCacheWarmWith = Effect.fn("Cache.runCacheWarmWith")(function* (
  repoRoot: string,
  output: O.Option<string>,
  runWarmLane: CacheWarmRunner
) {
  const preconditions = yield* assertWarmPreconditions(repoRoot);
  const staticLane = yield* runWarmLane(turboWarmCommand(turboWarmStaticTasks), repoRoot);
  const testLane = yield* runWarmLane(turboWarmCommand(turboWarmTestTasks, [turboWarmTestConcurrencyArg]), repoRoot);
  yield* assertWarmIdentityUnchanged(repoRoot, preconditions);
  const now1 = yield* DateTime.now;
  const receipt = CacheWarmReceipt.make({
    generatedAt: DateTime.formatIso(now1),
    revision: preconditions.head,
    bunVersion: preconditions.actualBun,
    lanes: [staticLane, testLane],
  });
  yield* writeEncoded(receipt, CacheWarmReceiptJson, output);
  return receipt;
});

/**
 * Run exact-main Turbo warming and emit a versioned receipt.
 *
 * **Details**
 *
 * The warm runs two write-only Turbo passes: `build check lint` at Turbo's default concurrency,
 * then `test` at a bounded concurrency so timing-sensitive suites are not starved by static work.
 * The receipt records one lane per pass, in that order; a failing pass stops the warm before any
 * receipt is written.
 *
 * **Example** (Build the warm program)
 *
 * ```ts
 * import { CacheCommandError, CacheWarmReceipt, runCacheWarm } from "@beep/repo-cli/commands/Cache"
 * import type { Git } from "@beep/git/Git"
 * import * as Effect from "effect/Effect";
 * import * as Option from "effect/Option";
 * const warm: Effect.Effect<CacheWarmReceipt, CacheCommandError, Git> = runCacheWarm(".", Option.none())
 * console.log(Effect.isEffect(warm)) // true
 * ```
 *
 * @category use-cases
 * @since 0.0.0
 */
export const runCacheWarm = Effect.fn("Cache.runCacheWarm")(function* (repoRoot: string, output: O.Option<string>) {
  return yield* runCacheWarmWith(repoRoot, output, runInherited);
});

/**
 * Run cache warming with an injected lane runner for focused failure tests.
 *
 * **Example** (Build a cache-warm test effect)
 *
 * ```ts
 * import { CacheCommandError, CacheWarmLane, CacheWarmReceipt } from "@beep/repo-cli/commands/Cache"
 * import { runCacheWarmForTesting } from "@beep/repo-cli/test/Cache"
 * import * as Effect from "effect/Effect";
 * import * as O from "effect/Option"
 *
 * const runner = () =>
 *   Effect.succeed(CacheWarmLane.make({ command: [], durationMs: 0, exitCode: 0 }))
 * const warm: Effect.Effect<CacheWarmReceipt, CacheCommandError> =
 *   runCacheWarmForTesting("/repo", O.none(), runner)
 *
 * console.log(Effect.isEffect(warm)) // true
 * ```
 *
 * @internal
 * @category testing
 * @since 0.0.0
 */
export const runCacheWarmForTesting = runCacheWarmWith;

/**
 * Run one inherited cache-warm command for focused exit-code tests.
 *
 * **Example** (Exercise a failing cache-warm lane)
 *
 * ```ts
 * import { runCacheWarmLaneForTesting } from "@beep/repo-cli/test/Cache"
 * import * as Effect from "effect/Effect"
 *
 * const exit = Effect.runSync(
 *   Effect.exit(runCacheWarmLaneForTesting(".")(["bun", "-e", "process.exit(7)"]))
 * )
 *
 * console.log(exit._tag) // "Failure"
 * ```
 *
 * @internal
 * @category testing
 * @since 0.0.0
 */
export const runCacheWarmLaneForTesting: {
  (cwd: string): (command: ReadonlyArray<string>) => Effect.Effect<CacheWarmLane, CacheCommandError>;
  (command: ReadonlyArray<string>, cwd: string): Effect.Effect<CacheWarmLane, CacheCommandError>;
} = dual(2, runInherited);

const unknownStrings = (value: unknown): ReadonlyArray<string> => {
  if (P.isString(value)) return [value];
  if (A.isArray(value)) return A.flatMap(value, unknownStrings);
  if (P.isObject(value)) {
    return A.flatMap(R.values(value as Readonly<Record<string, unknown>>), unknownStrings);
  }
  return A.empty();
};

const isForceEquivalentCacheSpec = (spec: string): boolean =>
  A.every(Str.split(spec, ","), (entry) => O.exists(A.get(Str.split(entry, ":"), 1), (mode) => mode === "w"));

const isForceEquivalentCacheCommand = (command: string): boolean =>
  A.findFirst(Str.split(command, " "), Str.startsWith(turboCacheFlagPrefix)).pipe(
    O.map(Str.slice(turboCacheFlagPrefix.length)),
    O.exists(isForceEquivalentCacheSpec)
  );

const classifyRun = (run: TurboRunSummary): CacheRunMode => {
  const strings = unknownStrings(run.globalCacheInputs);
  if (
    Str.includes("--force")(run.execution.command) ||
    isForceEquivalentCacheCommand(run.execution.command) ||
    A.some(strings, Str.includes("TURBO_FORCE=true"))
  ) {
    return CacheRunMode.Enum.forced;
  }
  if (A.every(run.tasks, (task) => task.cache === undefined)) return CacheRunMode.Enum.disabled;
  return A.some(strings, Str.startsWith("TURBO_TOKEN=")) && A.some(strings, Str.startsWith("TURBO_TEAM="))
    ? CacheRunMode.Enum["remote-eligible"]
    : CacheRunMode.Enum["local-only"];
};

const percentile = (values: ReadonlyArray<number>, fraction: number): number =>
  O.getOrElse(O.map(nearestRank(values, fraction), Math.round), thunk0);

const readRunFiles = Effect.fn("Cache.readRunFiles")(function* (runsDir: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const paths = yield* fs.glob("*.json", { root: runsDir }).pipe(
    Effect.mapBoth({
      onSuccess: A.map((name) => path.join(runsDir, name)),
      onFailure: (cause) => CacheCommandError.new(`Failed to list ${runsDir}.`, cause),
    })
  );
  return yield* Effect.forEach(
    paths,
    (filePath): Effect.Effect<TurboRunSummary, CacheCommandError> =>
      Effect.tryPromise({
        try: () => Bun.file(filePath).json(),
        catch: (cause) => CacheCommandError.new(`Failed to read ${filePath}.`, cause),
      }).pipe(
        Effect.flatMap(decodeUnknownTurboRunSummary),
        Effect.mapError((cause) => CacheCommandError.new(`Invalid Turbo summary ${filePath}.`, cause))
      ),
    { concurrency: 1 }
  );
});

const parseLambdaLogs = Effect.fn("Cache.parseLambdaLogs")(function* (path: O.Option<string>) {
  if (O.isNone(path)) {
    return CacheLambdaSummary.make({
      rows: S.Natural.make(0),
      reads: S.Natural.make(0),
      hits: S.Natural.make(0),
      puts: S.Natural.make(0),
    });
  }
  const text = yield* Effect.tryPromise({
    try: () => Bun.file(path.value).text(),
    catch: (cause) => CacheCommandError.new(`Failed to read ${path.value}.`, cause),
  });
  const lines = A.filter(A.map(Str.split(/\r?\n/)(text), Str.trim), (line) => !Str.isEmpty(line));
  const normalized = A.map(lines, Str.toUpperCase);
  return CacheLambdaSummary.make({
    rows: S.Natural.make(lines.length),
    reads: S.Natural.make(
      A.filter(normalized, (line) => Str.includes("GET")(line) || Str.includes("READ")(line)).length
    ),
    hits: S.Natural.make(A.filter(normalized, Str.includes("HIT")).length),
    puts: S.Natural.make(
      A.filter(normalized, (line) => Str.includes("PUT")(line) || Str.includes("WRITE")(line)).length
    ),
  });
});

type CacheDashboardAggregation = {
  readonly firstTouches: MutableHashMap.MutableHashMap<string, { readonly source: string; readonly taskId: string }>;
  readonly correctnessViolations: MutableHashSet.MutableHashSet<string>;
  readonly durations: MutableHashMap.MutableHashMap<CacheRunMode, Array<number>>;
  excludedForcedOrDisabled: number;
};

const taskMatchesChangedPath = (task: typeof TurboTaskSummary.Type, changedFiles: ReadonlyArray<string>): boolean =>
  task.directory !== undefined &&
  A.some(changedFiles, (changed) => changed === task.directory || Str.startsWith(`${task.directory}/`)(changed));

const observeRemoteEligibleTask = (
  aggregation: CacheDashboardAggregation,
  run: TurboRunSummary,
  task: typeof TurboTaskSummary.Type,
  changedFiles: ReadonlyArray<string>
): void => {
  if (task.cache === undefined) return;
  const key = `${run.scm?.sha ?? "unknown"}\0${task.taskId}\0${task.hash}`;
  if (O.isNone(MutableHashMap.get(aggregation.firstTouches, key))) {
    MutableHashMap.set(aggregation.firstTouches, key, {
      source: task.cache.source ?? "MISS",
      taskId: task.taskId,
    });
  }
  if (task.cache.status === "HIT" && taskMatchesChangedPath(task, changedFiles)) {
    MutableHashSet.add(aggregation.correctnessViolations, task.taskId);
  }
};

const observeCacheRun = (
  aggregation: CacheDashboardAggregation,
  run: TurboRunSummary,
  changedFiles: ReadonlyArray<string>
): void => {
  const mode = classifyRun(run);
  const runDurations = O.getOrElse(MutableHashMap.get(aggregation.durations, mode), A.empty<number>);
  runDurations.push(Math.max(0, run.execution.endTime - run.execution.startTime));
  MutableHashMap.set(aggregation.durations, mode, runDurations);
  if (mode === "forced" || mode === "disabled") {
    aggregation.excludedForcedOrDisabled += 1;
    return;
  }
  if (mode === "remote-eligible") {
    for (const task of run.tasks) observeRemoteEligibleTask(aggregation, run, task, changedFiles);
  }
};

/**
 * Build the locked first-touch cache dashboard from Turbo summaries and optional Lambda logs.
 *
 * **Example** (Build a dashboard program)
 *
 * ```ts
 * import { buildCacheDashboard } from "@beep/repo-cli/commands/Cache"
 * import * as Effect from "effect/Effect";
 * import * as Option from "effect/Option";
 * console.log(Effect.isEffect(buildCacheDashboard(".turbo/runs", Option.none(), []))) // true
 * ```
 *
 * @category use-cases
 * @since 0.0.0
 */
export const buildCacheDashboard = Effect.fn("Cache.buildCacheDashboard")(function* (
  runsDir: string,
  lambdaLogs: O.Option<string>,
  changedFiles: ReadonlyArray<string>
) {
  const readRunFiles2 = yield* readRunFiles(runsDir);
  const runs = A.sort(
    readRunFiles2,
    Order.mapInput(Order.Number, (run: TurboRunSummary) => run.execution.startTime)
  );
  const aggregation: CacheDashboardAggregation = {
    firstTouches: MutableHashMap.empty(),
    correctnessViolations: MutableHashSet.empty(),
    durations: MutableHashMap.empty(),
    excludedForcedOrDisabled: 0,
  };
  for (const run of runs) observeCacheRun(aggregation, run, changedFiles);

  const observations = aggregation.firstTouches.pipe(MutableHashMap.values, A.fromIterable);
  const remoteHits = A.filter(observations, (row) => row.source === "REMOTE").length;
  const lambda = yield* parseLambdaLogs(lambdaLogs);
  const now3 = yield* DateTime.now;
  return CacheDashboardReport.make({
    generatedAt: DateTime.formatIso(now3),
    runFiles: S.Natural.make(runs.length),
    eligibleFirstTouches: S.Natural.make(observations.length),
    remoteHits: S.Natural.make(remoteHits),
    eligibleRemoteHitRate: observations.length === 0 ? 0 : remoteHits / observations.length,
    excludedForcedOrDisabled: S.Natural.make(aggregation.excludedForcedOrDisabled),
    correctnessViolations: A.sort(A.fromIterable(aggregation.correctnessViolations), Order.String),
    wallTimes: A.map(A.fromIterable(aggregation.durations), ([mode, values]) =>
      CacheWallTime.make({
        mode,
        runs: S.Natural.make(values.length),
        p50Ms: S.Natural.make(percentile(values, 0.5)),
        p95Ms: S.Natural.make(percentile(values, 0.95)),
      })
    ),
    lambda,
  });
});

/**
 * Execute a cold remote-read pass followed by a local restoration pass.
 *
 * **Example** (Build a restoration probe)
 *
 * ```ts
 * import { runCacheRestorationProbe } from "@beep/repo-cli/commands/Cache"
 * import * as Effect from "effect/Effect";
 * console.log(Effect.isEffect(runCacheRestorationProbe(".", ".beep/cache/probe"))) // true
 * ```
 *
 * @category use-cases
 * @since 0.0.0
 */
export const runCacheRestorationProbe = Effect.fn("Cache.runCacheRestorationProbe")(function* (
  repoRoot: string,
  cacheDir: string
) {
  const common = ["bun", "x", "turbo", "run", "lint", "--filter=@beep/chalk", `--cache-dir=${cacheDir}`, "--summarize"];
  const cold = yield* runInherited([...common, "--cache=local:rw,remote:r"], repoRoot);
  const warm = yield* runInherited([...common, "--cache=local:rw"], repoRoot);
  return { cold, warm } as const;
});

const outputFlag = Flag.Path("output", { pathType: "file" }).pipe(
  Flag.optional,
  Flag.withDescription("Write the schema-encoded report to this path")
);

const renderCacheFailure = <A, R>(effect: Effect.Effect<A, CacheCommandError, R>) =>
  effect.pipe(
    Effect.catchTag("CacheCommandError", (error) =>
      Console.error(error.message).pipe(Effect.andThen(failWithReportedExit(error.message)))
    )
  );

const cacheWarmCommand = Command.make("warm", { output: outputFlag }, ({ output }) =>
  renderCacheFailure(runCacheWarm(process.cwd(), output))
).pipe(Command.withDescription("Warm remote Turbo artifacts from a clean exact origin/main checkout"));

const cacheProbeCommand = Command.make(
  "probe",
  {
    cacheDir: Flag.Path("cache-dir", { pathType: "directory" }).pipe(
      Flag.withDefault(".beep/cache/restoration-probe"),
      Flag.withDescription("Isolated local cache directory for the cold/warm restoration probe")
    ),
  },
  ({ cacheDir }) => renderCacheFailure(runCacheRestorationProbe(process.cwd(), cacheDir).pipe(Effect.asVoid))
).pipe(Command.withDescription("Prove a cold cache fill can restore from the local cache on the next pass"));

type CacheDashboardOptions = {
  readonly lambdaLogs: O.Option<string>;
  readonly output: O.Option<string>;
  readonly runsDir: string;
};

const cacheDashboardCommand = Command.make(
  "dashboard",
  {
    runsDir: Flag.Path("runs-dir", { pathType: "directory" }).pipe(
      Flag.withDefault(".turbo/runs"),
      Flag.withDescription("Directory containing Turbo --summarize JSON files")
    ),
    lambdaLogs: Flag.Path("lambda-logs", { pathType: "file" }).pipe(
      Flag.optional,
      Flag.withDescription("Optional sanitized Lambda log export (NDJSON or text)")
    ),
    output: outputFlag,
  },
  ({ lambdaLogs, output, runsDir }: CacheDashboardOptions) =>
    Effect.gen(function* () {
      const git = yield* Git;
      const changed = yield* git
        .changedFiles(process.cwd(), { base: "origin/main", head: "HEAD" })
        .pipe(Effect.mapError(adaptGitKitError(GitCommand.changedFiles("origin/main", "HEAD"), cacheGitErrors)));
      const report = yield* buildCacheDashboard(runsDir, lambdaLogs, changed);
      yield* writeEncoded(report, CacheDashboardReportJson, output);
    }).pipe(renderCacheFailure)
).pipe(Command.withDescription("Report first-touch remote hits, wall times, and changed-source tripwires"));

const cacheProfileCommand = Command.make(
  "profile",
  { write: Flag.Boolean("write").pipe(Flag.withDefault(false)) },
  ({ write }) =>
    Effect.gen(function* () {
      if (write) yield* writeCacheIdentityLintProfile(process.cwd());
      else yield* verifyCacheIdentityLintProfile(process.cwd());
      yield* Console.log(
        write ? "Identity lint candidate profile written." : "Identity lint candidate profile is current."
      );
    }).pipe(renderCacheFailure)
).pipe(Command.withDescription("Check generated identity lint profile freshness, or regenerate with --write"));

const cacheExecuteCommand = Command.make(
  "execute",
  { args: Argument.String("args").pipe(Argument.variadic) },
  ({ args }) =>
    decodeRuntimeArguments(args).pipe(
      CacheCommandError.mapError("Runtime execution arguments must be strings."),
      Effect.flatMap((values) => runCacheRuntimeTasks(process.cwd(), values)),
      renderCacheFailure,
      Effect.flatMap((exitCode) =>
        exitCode === 0 ? Effect.void : failWithReportedExit("Native Turbo execution failed.", exitCode)
      )
    )
).pipe(Command.withDescription("Execute native Turbo inside the resolved environment with a governed runtime key"));

const decodeUtf8 = (bytes: Uint8Array) =>
  Effect.try({
    try: () => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes),
    catch: (cause) => CacheCommandError.new("Environment text is not valid UTF-8.", cause),
  });
const readOptionalBytes = (root: string, target: string) =>
  readContainedFileBytesNoFollow(root, target, S.Natural.make(8 * 1024 * 1024)).pipe(
    Effect.map((read) => read.contents),
    CacheCommandError.mapError("Cannot read bounded dotenv file.")
  );
const readOptional = Effect.fn("Cache.readOptional")(function* (root: string, target: string) {
  const contents = yield* readOptionalBytes(root, target);
  return yield* O.match(contents, {
    onNone: () => Effect.succeedNone,
    onSome: (bytes) => decodeUtf8(bytes).pipe(Effect.asSome),
  });
}, CacheCommandError.mapError("Cannot read contained dotenv file."));

/**
 * Back up the checkout environment before configuring read-only access with a token reference.
 *
 * **Example** (Identify the setup operation)
 *
 * ```ts
 * import { configureCacheRemoteReads } from "@beep/repo-cli/commands/Cache"
 * console.assert(typeof configureCacheRemoteReads === "function")
 * ```
 *
 * @category commands
 * @since 0.0.0
 */
export const configureCacheRemoteReads = Effect.fn("Cache.remoteReads")(
  function* (checkout: string, request: CacheRemoteReadsRequest) {
    const path = yield* Path.Path;
    const root = path.resolve(checkout);
    const fs = yield* FileSystem.FileSystem;
    const input = yield* S.decodeEffect(CacheRemoteReadsRequest)(request).pipe(
      Effect.mapError(() =>
        CacheCommandError.new(
          "Expected https TURBO_API, a single-line TURBO_TEAM, and an op://vault/item/[section/]field reference."
        )
      )
    );
    if (!(yield* fs.exists(path.join(root, "turbo.json"))))
      return yield* CacheCommandError.new("Not a beep checkout: turbo.json is missing.");
    const envFile = path.join(root, ".env");
    const readOptional5 = yield* readOptional(root, envFile);
    const original = O.getOrElse(readOptional5, () => "");
    let lines = Str.split(original, "\n");
    let reports: ReadonlyArray<string> = A.empty();
    const values: Readonly<Record<TurboCacheEnvName, string>> = {
      TURBO_API: input.api,
      TURBO_TOKEN: input.tokenRef,
      TURBO_TEAM: input.team,
      TURBO_CACHE: "local:rw,remote:r",
    };
    yield* Effect.forEach(
      TurboCacheEnvName.literals,
      Effect.fnUntraced(function* (name) {
        const pattern = new RegExp(`^[ \t]*(?:export[ \t]+)?${name}[ \t]*=[ \t]*(.*)$`, "u");
        if (A.length(A.filter(lines, (line) => Str.match(pattern)(line).pipe(O.isSome))) > 1)
          return yield* CacheCommandError.new(`duplicate ${name} assignments in .env; refusing to modify it`);
      }),
      { concurrency: 1 }
    );
    yield* Effect.forEach(
      TurboCacheEnvName.literals,
      (name) =>
        Effect.sync(() => {
          const pattern = new RegExp(`^[ \t]*(?:export[ \t]+)?${name}[ \t]*=[ \t]*(.*)$`, "u");
          const index = A.findFirstIndex(lines, (line) => Str.match(pattern)(line).pipe(O.isSome));
          const current = O.flatMap(index, (i) => A.get(lines, i)).pipe(
            O.flatMap(Str.match(pattern)),
            O.flatMap((match) => A.get(match, 1)),
            O.map(Str.trim),
            O.map(Str.replace(/^(["'])(.*)\1$/u, "$2")),
            O.map(Str.trim),
            O.getOrElse(() => "")
          );
          const replace = name === "TURBO_TOKEN" && input.replaceToken && current !== input.tokenRef;
          if (Str.isNonEmpty(current) && !replace) {
            reports = A.append(reports, `${name} already present in .env — leaving it unchanged`);
            return;
          }
          const assignment = `${name}=${values[name]}`;
          lines = O.match(index, {
            onNone: () => [...lines, assignment],
            onSome: (i) => A.map(lines, (line, at) => (at === i ? assignment : line)),
          });
          reports = A.append(
            reports,
            `${replace ? "replaced" : O.isSome(index) ? "repaired blank" : "wrote"} ${name}${name === "TURBO_TEAM" ? `=${input.team}` : ""}`
          );
        }),
      { concurrency: 1 }
    );
    const next = `${Str.replace(/\n*$/u, "")(A.join(lines, "\n"))}\n`;
    if (next !== original) {
      if (yield* fs.exists(envFile)) {
        const backup = yield* fs.makeTempFile({ directory: root, prefix: ".env.backup-" });
        yield* fs.chmod(backup, 0o600);
        yield* fs.writeFileString(backup, original);
        reports = A.append(reports, `backup: ${path.relative(root, backup)}`);
      }
      yield* writeContainedFileString(root, envFile, next);
      yield* fs.chmod(envFile, 0o600);
    }
    return [...reports, "Verify: bun run check --filter=@beep/types --dry=json"];
  },
  Effect.mapError((cause) =>
    S.is(CacheCommandError)(cause)
      ? cause
      : CacheCommandError.new("Cannot configure remote reads; no secret values are rendered.")
  )
);
const cacheRemoteReadsCommand = Command.make(
  "remote-reads",
  { checkout: Flag.String("checkout").pipe(Flag.withDefault(".")) },
  Effect.fn("Cache.remoteReadsCommand")(function* ({ checkout }) {
    const config = yield* Config.all({
      api: Config.String("TURBO_API"),
      team: Config.String("TURBO_TEAM"),
      tokenRef: Config.String("TURBO_TOKEN_REF"),
      replace: Config.String("TURBO_TOKEN_REPLACE").pipe(Config.withDefault("0")),
    }).pipe(
      Effect.mapError(() =>
        CacheCommandError.new("Set TURBO_API, TURBO_TEAM, and TURBO_TOKEN_REF without resolving the reference.")
      )
    );
    if (config.replace !== "0" && config.replace !== "1")
      return yield* CacheCommandError.new("TURBO_TOKEN_REPLACE must be 0 or 1");
    const input = yield* S.decodeEffect(CacheRemoteReadsRequest)({
      ...config,
      replaceToken: config.replace === "1",
    }).pipe(
      Effect.mapError(() =>
        CacheCommandError.new(
          "Expected https TURBO_API, a single-line TURBO_TEAM, and an op://vault/item/[section/]field reference."
        )
      )
    );
    const remoteReads10 = yield* configureCacheRemoteReads(checkout, input);
    yield* Console.log(A.join(remoteReads10, "\n"));
  }, renderCacheFailure)
).pipe(Command.withDescription("Back up and configure the reference-only workstation remote-read dotenv quad"));

const cacheCommandDefinition = Command.make("cache", {}, () =>
  Console.log("cache commands: remote-reads, execute, profile, warm, probe, dashboard, r2")
).pipe(
  Command.withDescription("Turbo cache recovery and evidence operations"),
  Command.withSubcommands([
    cacheRemoteReadsCommand,
    cacheExecuteCommand,
    cacheProfileCommand,
    cacheWarmCommand,
    cacheProbeCommand,
    cacheDashboardCommand,
    cacheR2Command,
  ])
);

/**
 * Turbo cache command group.
 *
 * **Example** (Reference the cache command)
 *
 * ```ts
 * import { cacheCommand } from "@beep/repo-cli/commands/Cache"
 *
 * console.log(cacheCommand)
 * ```
 *
 * @category commands
 * @since 0.0.0
 */
export const cacheCommand = cacheCommandDefinition;
