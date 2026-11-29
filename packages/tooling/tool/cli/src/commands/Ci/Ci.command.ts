/**
 * CI helper command group.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { formatDurationSeconds, makeTaggedLogger, printLines } from "@beep/repo-cli-kit/cli/Printer";
import { findRepoRoot } from "@beep/repo-utils";
import { A, Str, thunkFalse } from "@beep/utils";
import * as Argument from "effect/cli/Argument";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import { ciCertaintyCommand } from "./Certainty.ts";
import { CiCommandError, reportCiCommandError } from "./Ci.errors.ts";
import { ciAdmissionCommand } from "./CiAdmission.ts";
import { ciBinaryClosureCommand } from "./CiBinaryClosure.ts";
import { ciBinaryPinCommand } from "./CiBinaryPin.ts";
import { ciBinaryPinSyncCommand } from "./CiBinaryPinSync.ts";
import { ciBootstrapCommands } from "./CiBootstrap.command.ts";
import { writeCacheLocalSummary } from "./CiCacheLocalSummary.ts";
import { runCachePilotInputs } from "./CiCachePilotInputs.ts";
import { ciCompileBinaryCommand } from "./CiCompileBinary.ts";
import { ciFailuresCommand } from "./CiFailures.ts";
import { ciAppendGateReportsCommand } from "./CiGateProjection.ts";
import { ciGovernanceCommands } from "./CiGovernance.ts";
import { ciLaneCommand, ciLocalCommand } from "./CiLane.ts";
import { ciPartitionsCommand } from "./CiPartitions.command.ts";
import { ciRerunRunnerLossCommand } from "./CiRerunRunnerLoss.ts";
import { appendStepSummary, CiRunnerOutputsLive } from "./CiRunnerOutputs.ts";
import { ciShardOverflowPreflightCommand } from "./CiShardOverflowPreflight.ts";
import { ciTaskOutcomesCommand } from "./CiTaskOutcomes.ts";
import { ciUnitTimingsCommand } from "./CiUnitTimings.ts";
import { ciLedgerCommand } from "./CostLedger.ts";
import { ciDependencyReviewCommand } from "./DependencyReviewCommand.ts";
import { ciFleetMissedEventCheckCommand } from "./FleetMissedEvent.command.ts";
import { ciLaneTimingsCommand } from "./LaneTimings.ts";
import { ciMainReplayCommand } from "./MainReplay.command.ts";
import { ciRouteCommand } from "./Route.command.ts";
import type { ActionOutputs } from "@beep/github-actions/ActionOutputs";

const $I = $RepoCliId.create("commands/Ci/Ci.command");

class TurboSummaryExecution extends S.Opaque<TurboSummaryExecution, { readonly brand: unique symbol }>()(
  S.Struct({
    command: S.optionalKey(S.String),
    attempted: S.optionalKey(S.Finite),
    success: S.optionalKey(S.Finite),
    startTime: S.optionalKey(S.Finite),
    endTime: S.optionalKey(S.Finite),
  }).pipe(
    $I.annoteSchema("TurboSummaryExecution", {
      description: "Execution metadata emitted by a Turbo run summary.",
    })
  )
) {}

class TurboSummaryTaskExecution extends S.Opaque<TurboSummaryTaskExecution, { readonly brand: unique symbol }>()(
  S.Struct({
    startTime: S.optionalKey(S.Finite),
    endTime: S.optionalKey(S.Finite),
  }).pipe(
    $I.annoteSchema("TurboSummaryTaskExecution", {
      description: "Task execution timing metadata emitted by Turbo.",
    })
  )
) {}

class TurboSummaryTaskCache extends S.Opaque<TurboSummaryTaskCache, { readonly brand: unique symbol }>()(
  S.Struct({
    status: S.optionalKey(S.String),
    local: S.optionalKey(S.Boolean),
    remote: S.optionalKey(S.Boolean),
  }).pipe(
    $I.annoteSchema("TurboSummaryTaskCache", {
      description: "Task cache metadata emitted by Turbo.",
    })
  )
) {}

class TurboSummaryTaskDefinition extends S.Opaque<TurboSummaryTaskDefinition, { readonly brand: unique symbol }>()(
  S.Struct({
    cache: S.optionalKey(S.Boolean),
  }).pipe(
    $I.annoteSchema("TurboSummaryTaskDefinition", {
      description: "Resolved task definition metadata emitted by Turbo.",
    })
  )
) {}

class TurboSummaryTask extends S.Opaque<TurboSummaryTask, { readonly brand: unique symbol }>()(
  S.Struct({
    taskId: S.optionalKey(S.String),
    execution: S.optionalKey(TurboSummaryTaskExecution),
    cache: S.optionalKey(TurboSummaryTaskCache),
    resolvedTaskDefinition: S.optionalKey(TurboSummaryTaskDefinition),
  }).pipe(
    $I.annoteSchema("TurboSummaryTask", {
      description: "Task entry emitted by a Turbo run summary.",
    })
  )
) {}

const TurboSummaryTasks = S.Union([S.Array(TurboSummaryTask), S.Record(S.String, TurboSummaryTask)]);

class TurboSummary extends S.Opaque<TurboSummary, { readonly brand: unique symbol }>()(
  S.Struct({
    execution: S.optionalKey(TurboSummaryExecution),
    tasks: S.optionalKey(TurboSummaryTasks),
  }).pipe(
    $I.annoteSchema("TurboSummary", {
      description: "Turbo run summary document consumed by CI summary rendering.",
    })
  )
) {}

const decodeTurboSummary = S.decodeUnknownEffect(S.fromJsonString(TurboSummary));

class SummaryCandidate extends S.Opaque<SummaryCandidate, { readonly brand: unique symbol }>()(
  S.Struct({
    path: S.String,
    mtimeMillis: S.Finite,
  }).pipe(
    $I.annoteSchema("SummaryCandidate", {
      description: "Candidate file for Turbo summary parsing.",
    })
  )
) {}

class LongestTask extends S.Opaque<LongestTask, { readonly brand: unique symbol }>()(
  S.Struct({
    taskId: S.String,
    durationMs: S.Finite,
    cacheStatus: S.String,
  }).pipe(
    $I.annoteSchema("LongestTask", {
      description: "Task with the longest duration in a Turbo summary.",
    })
  )
) {}

const formatDuration = (durationMs: number): string => formatDurationSeconds(durationMs, 2);

const logTurboSummary = makeTaggedLogger("turbo-summary");

const optionNumber = (value: number | undefined): number => value ?? 0;

const taskDuration = (task: TurboSummaryTask): number =>
  optionNumber(task.execution?.endTime) - optionNumber(task.execution?.startTime);

const taskCacheStatus = (task: TurboSummaryTask): string => task.cache?.status ?? "UNKNOWN";

const turboSummaryTasks = (tasks: TurboSummary["tasks"]): ReadonlyArray<TurboSummaryTask> => {
  if (A.isArray(tasks)) {
    return tasks as ReadonlyArray<TurboSummaryTask>;
  }
  return R.values((tasks ?? {}) as Readonly<Record<string, TurboSummaryTask>>);
};

const resolveSummaryPaths = Effect.fn("Ci.resolveSummaryPaths")(function* (
  repoRoot: string,
  explicitPath: O.Option<string>,
  includeAll: boolean
): Effect.fn.Return<ReadonlyArray<string>, CiCommandError, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  if (O.isSome(explicitPath)) {
    return [path.resolve(repoRoot, explicitPath.value)];
  }

  const runDirectory = path.join(repoRoot, ".turbo", "runs");
  const exists = yield* fs.exists(runDirectory).pipe(Effect.orElseSucceed(thunkFalse));
  if (!exists) {
    return A.empty<string>();
  }

  const entries = yield* fs
    .readDirectory(runDirectory)
    .pipe(CiCommandError.mapError(`Failed to read ${runDirectory}.`));
  const candidates = yield* Effect.forEach(
    pipe(entries, A.filter(Str.endsWith(".json"))),
    Effect.fn(function* (entry) {
      const candidatePath = path.join(runDirectory, entry);
      const stat = yield* fs.stat(candidatePath).pipe(CiCommandError.mapError(`Failed to stat ${candidatePath}.`));
      return SummaryCandidate.makeOption({
        path: candidatePath,
        mtimeMillis: pipe(
          stat.mtime,
          O.map((mtime) => mtime.getTime()),
          O.getOrElse(() => 0)
        ),
      });
    }),
    { concurrency: 4 }
  ).pipe(Effect.map(A.getSomes));

  const sortedPaths = pipe(
    candidates,
    A.sort(Order.mapInput(Order.Number, (candidate: SummaryCandidate) => -candidate.mtimeMillis)),
    A.map((candidate) => candidate.path)
  );
  return includeAll ? A.reverse(sortedPaths) : A.take(sortedPaths, 1);
});

const renderTurboSummary = (repoRoot: string, summaryPath: string, run: TurboSummary, path: Path.Path): string => {
  const tasks = turboSummaryTasks(run.tasks);
  const longestTasks = pipe(
    tasks,
    A.map(
      (task): LongestTask =>
        LongestTask.make({
          taskId: task.taskId ?? "unknown",
          durationMs: taskDuration(task),
          cacheStatus: taskCacheStatus(task),
        })
    ),
    A.filter((task) => task.durationMs > 0),
    A.sort(Order.mapInput(Order.Number, (task: LongestTask) => -task.durationMs)),
    A.take(5)
  );
  const cacheHits = A.filter(tasks, (task) => task.cache?.status === "HIT");
  const localHits = A.filter(cacheHits, (task) => task.cache?.local === true);
  const remoteHits = A.filter(cacheHits, (task) => task.cache?.remote === true);
  const cacheMisses = A.filter(tasks, (task) => task.cache?.status === "MISS");
  const cacheBypassed = A.filter(tasks, (task) => task.resolvedTaskDefinition?.cache === false);
  const runDurationMs = optionNumber(run.execution?.endTime) - optionNumber(run.execution?.startTime);
  const lines = [
    "## Turbo Summary",
    "",
    `- Command: \`${run.execution?.command ?? "unknown"}\``,
    `- Attempted tasks: ${run.execution?.attempted ?? A.length(tasks)}`,
    `- Successful tasks: ${run.execution?.success ?? 0}`,
    `- Cached tasks: ${A.length(cacheHits)} (${A.length(localHits)} local, ${A.length(remoteHits)} remote)`,
    `- Cache misses: ${A.length(cacheMisses)}`,
    `- Cache-disabled tasks: ${A.length(cacheBypassed)}`,
    `- Run duration: ${formatDuration(runDurationMs)}`,
    `- Summary file: \`${path.relative(repoRoot, summaryPath)}\``,
  ];

  if (A.isReadonlyArrayNonEmpty(longestTasks)) {
    A.appendAllInPlace(lines, ["", "| Task | Duration | Cache |", "| --- | ---: | --- |"]);

    for (const task of longestTasks) {
      A.appendInPlace(lines, `| \`${task.taskId}\` | ${formatDuration(task.durationMs)} | ${task.cacheStatus} |`);
    }
  }

  return `${A.join(lines, "\n")}\n`;
};

/**
 * Append the latest Turbo run summary to GitHub step summary or stdout.
 *
 * **Example** (Append Turbo summary program)
 *
 * ```ts
 * import { appendTurboSummary, CiRunnerOutputsLive } from "@beep/repo-cli/commands/Ci"
 * import { NodeServices } from "@effect/platform-node"
 * import * as Effect from "effect/Effect";
 * import * as Layer from "effect/Layer";
 * import * as O from "effect/Option"
 *
 * const program = appendTurboSummary(O.some(".turbo/runs/latest.json")).pipe(
 *   Effect.provide(CiRunnerOutputsLive.pipe(Layer.provideMerge(NodeServices.layer)))
 * )
 * Effect.runPromise(program).then(() => console.log("summary appended"))
 * ```
 *
 * @param explicitPath - Optional explicit Turbo summary path.
 * @param includeAll - Whether to append every summary in `.turbo/runs` instead of only the newest.
 * @returns Effect that renders the summary.
 * @effects Locates the repository root, reads Turbo summary JSON, reads `GITHUB_STEP_SUMMARY`, then appends Markdown to that file through `ActionOutputs.summary` or logs it to stdout.
 * @category use-cases
 * @since 0.0.0
 */
export const appendTurboSummary = Effect.fn("Ci.appendTurboSummary")(function* (
  explicitPath: O.Option<string>,
  includeAll = false
): Effect.fn.Return<void, CiCommandError, FileSystem.FileSystem | Path.Path | ActionOutputs> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const repoRoot = yield* findRepoRoot().pipe(CiCommandError.mapError("Failed to locate repository root."));
  const summaryPaths = yield* resolveSummaryPaths(repoRoot, explicitPath, includeAll);

  if (A.isReadonlyArrayEmpty(summaryPaths)) {
    yield* logTurboSummary("No run summary file found.");
    return;
  }

  const rendered = yield* Effect.forEach(
    summaryPaths,
    Effect.fnUntraced(function* (summaryPath) {
      const exists = yield* fs.exists(summaryPath).pipe(Effect.orElseSucceed(thunkFalse));
      if (!exists) {
        return O.none<string>();
      }

      const content = yield* fs
        .readFileString(summaryPath)
        .pipe(CiCommandError.mapError(`Failed to read ${summaryPath}.`));
      const run = yield* decodeTurboSummary(content).pipe(CiCommandError.mapError(`Failed to parse ${summaryPath}.`));
      return O.some(renderTurboSummary(repoRoot, summaryPath, run, path));
    }),
    { concurrency: 1 }
  ).pipe(Effect.map(A.getSomes));

  if (A.isReadonlyArrayEmpty(rendered)) {
    yield* logTurboSummary("No run summary file found.");
    return;
  }

  yield* appendStepSummary(
    A.join(rendered, "\n"),
    (summaryPath) => `Failed to append Turbo summary to ${summaryPath}.`
  );
});

const appendTurboSummaryCommand = Command.make(
  "append-turbo-summary",
  {
    all: Flag.Boolean("all").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Append every Turbo run summary from the current job")
    ),
    summaryPath: Argument.String("summary-path").pipe(Argument.optional),
  },
  ({ all, summaryPath }) =>
    pipe(appendTurboSummary(summaryPath, all), Effect.catchTag("CiCommandError", reportCiCommandError))
).pipe(
  Command.withDescription("Append a Turbo run summary to GitHub step summary or stdout"),
  Command.provide(CiRunnerOutputsLive)
);

const positionalOr = (value: O.Option<string>, fallback: string) =>
  O.getOrElse(O.filter(value, Str.isNonEmpty), () => fallback);

const cachePilotInputsCommand = Command.make(
  "cache-pilot-inputs",
  {
    mode: Argument.String("mode").pipe(Argument.optional),
    computation: Argument.String("computation").pipe(Argument.optional),
  },
  ({ mode, computation }) =>
    runCachePilotInputs(positionalOr(mode, "signed"), positionalOr(computation, "@beep/identity#lint"))
).pipe(Command.withDescription("Prepare the fixed full-pilot inputs of a hosted cache pilot job, without credentials"));

const cacheLocalSummaryCommand = Command.make(
  "cache-local-summary",
  {
    report: Flag.String("report").pipe(Flag.withDescription("Private local observation receipt")),
    request: Flag.String("request").pipe(Flag.withDescription("Local pilot request the receipt answers")),
    output: Flag.String("output").pipe(Flag.withDescription("Public summary to create (refuses an existing file)")),
    revision: Flag.String("revision").pipe(Flag.withDescription("Observed source commit")),
    channel: Flag.String("channel").pipe(Flag.withDescription("Native client channel")),
    computation: Flag.String("computation").pipe(Flag.withDescription("Observed lint computation")),
  },
  writeCacheLocalSummary
).pipe(Command.withDescription("Project a private local cache observation onto bounded public digests and counts"));

/**
 * CI helper command group.
 *
 * **Details**
 *
 * `cache-pilot-inputs` treats an absent or empty positional like shell `${1:-default}`: it takes
 * the adapter's default (`signed`, `@beep/identity#lint`).
 *
 * **Example** (Register CI command group)
 *
 * ```ts
 * import { ciCommand } from "@beep/repo-cli/commands/Ci"
 *
 * const commandGroups = { ci: ciCommand }
 * console.log(Object.keys(commandGroups)) // ["ci"]
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const ciCommand = Command.make("ci", {}, () =>
  printLines([
    "CI commands:",
    "- bun run beep ci admission [--event-name n] [--event-path p] [--base b] [--no-json] [--github-output]",
    "- bun run beep ci append-gate-reports --artifact <name> [--annotations-used n]",
    "- bun run beep ci append-turbo-summary",
    "- bun run beep ci change-profile [base] [head] (BEEP_CI_PR_BASE_SHA/BEEP_CI_PR_HEAD_SHA win)",
    "- bun run beep ci binary-closure [--out <path>] [--list]",
    "- bun run beep ci binary-pin --tag <beep-ci-...> --sha256 <hex> [--check|--write] [--file <path>]",
    "- bun run beep ci binary-pin-sync --cwd <checkout> --tag <beep-ci-...> --sha256 <hex> --releases <json> [--base <ref>] [--output <file>]",
    "- bun run beep ci compile-binary --outfile <path> [--target bun-linux-x64]",
    "- bun run beep ci dependency-review --base <sha> --head <sha>",
    "- bun run beep ci failures --run <id> | --pr <number>",
    "- bun run beep ci ruleset [--capture|--check]",
    "- bun run beep ci settings [--check]",
    "- bun run beep ci fleet-missed-event-check [--repository owner/name] [--workflow-file file]",
    "- bun run beep ci held-group",
    "- bun run beep ci job-env",
    "- bun run beep ci partitions rebalance [--check] [--write --run <id> [--run <id>...]] [--prune]",
    "- bun run beep ci patterns [--write]",
    "- bun run beep ci pr-size <number>",
    "- bun run beep ci prune-apt [sources-dir]",
    "- bun run beep ci runner-resources <lane> <command> [args...]",
    "- bun run beep ci shard-overflow --partitions <json> --callee local|pinned",
    "- bun run beep ci shard-overflow-preflight --webhook-url <url>",
    "- bun run beep ci workflow-lint",
    "- bun run beep ci lane <id> [flags] (or --list)",
    "- bun run beep ci lane-timings [--runs n] [--tsv] or --window --since ISO --until ISO [--preview] [filters]",
    "- bun run beep ci ledger --run <id> [--run <id>...] [--write-capture <file>] or --capture <file> [--json]",
    "- bun run beep ci local [--lanes ids] [--fast] [--affected]",
    "- bun run beep ci rerun-runner-loss --run-id <id> [--attempt n] [--max-attempt n] [--dry-run]",
    "- bun run beep ci route plan|capture|census|replay [flags]",
    "- bun run beep ci task-outcomes --job-name <name> --out <file>",
    "- bun run beep ci unit-timings --partition <id> --coverage-output <dir> --out <file>",
  ])
).pipe(
  Command.withDescription("Continuous integration helper commands"),
  Command.withSubcommands([
    ...ciBootstrapCommands,
    cacheLocalSummaryCommand,
    cachePilotInputsCommand,
    ciBinaryClosureCommand,
    ciBinaryPinCommand,
    ciBinaryPinSyncCommand,
    ciCompileBinaryCommand,
    ...ciGovernanceCommands,
    ciAdmissionCommand,
    appendTurboSummaryCommand,
    ciAppendGateReportsCommand,
    ciDependencyReviewCommand,
    ciFailuresCommand,
    ciFleetMissedEventCheckCommand,
    ciLaneCommand,
    ciLaneTimingsCommand,
    ciCertaintyCommand,
    ciLedgerCommand,
    ciLocalCommand,
    ciMainReplayCommand,
    ciPartitionsCommand,
    ciRerunRunnerLossCommand,
    ciRouteCommand,
    ciShardOverflowPreflightCommand,
    ciTaskOutcomesCommand,
    ciUnitTimingsCommand,
  ])
);
