/**
 * `beep ci partitions rebalance`: keep the hosted Test Unit partitions honest against measured timings.
 *
 * **Details**
 *
 * `--check` (the default) reads the saved `vitest.timings.json` files and the partition table
 * offline and fails when a shard's measured file time or a bin's serial weight exceeds its budget.
 * It divides the timed files as a shard job does ({@link divideTestFiles}). A test file without a
 * timing is not judged, so adding, moving or deleting a test never fails the check.
 * `--write --run <id>` reads the Test Unit job logs of green `main` runs, saves the file timings and
 * prints the bin repack the table should adopt. The table itself stays hand-curated: ids and the
 * `check.yml` matrix change together, so the command reports what to paste rather than editing
 * TypeScript.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { printLines } from "@beep/repo-cli-kit/cli/Printer";
import { workspaceManifests } from "@beep/repo-cli-kit/RepoWorkspaces";
import { findRepoRoot } from "@beep/repo-utils";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { CiCommandError } from "./Ci.errors.ts";
import { CI_LANE_PARTITIONS } from "./CiLanePartitions.ts";
import { divideTestFiles, lptAssign } from "./CiLptAssign.ts";
import {
  CI_SHARDED_PARTITION_SOURCES,
  CI_UNIT_BIN_SERIAL_BUDGET_SECONDS,
  CI_UNIT_BIN_START_FIRST_SECONDS,
  CiPartitionBudgetRow,
  CiPartitionRebalanceReport,
  CiPartitionRunTimings,
  VitestFileTimings,
} from "./CiPartitions.schemas.ts";
import { CiPartitionTimingSource, CiPartitionTimingSourceLive } from "./CiPartitions.service.ts";
import { withCiGithub } from "./WorkflowJobs.ts";
import type { CiLanePartition } from "./CiLanePartitions.ts";
import type { LptBin } from "./CiLptAssign.ts";
import type { CiPartitionFileTiming, CiShardedPartitionSource } from "./CiPartitions.schemas.ts";

/**
 * Keep each test file's largest measurement, ready to save as a package's `vitest.timings.json`.
 *
 * **Details**
 *
 * A file can be measured more than once: in a rerun, or in several runs folded by
 * {@link worstCaseRunTimings}. Files are listed in ascending path order, so a refresh diffs well.
 *
 * **Example** (Keep the slower of two measurements)
 *
 * ```ts import.meta.vitest name="Keep the slower of two measurements"
 * import { CiPartitionFileTiming, CiPartitionRunTimings, vitestFileTimings } from "@beep/repo-cli/commands/Ci"
 *
 * const timings = vitestFileTimings(
 *   CiPartitionRunTimings.make({
 *     runId: 42554761567,
 *     headSha: "b80e11050714191c6d0ff58e8371e9d4c3f17880",
 *     files: [
 *       CiPartitionFileTiming.make({ partitionId: "repo-cli-1", file: "test/a.test.ts", milliseconds: 1200 }),
 *       CiPartitionFileTiming.make({ partitionId: "repo-cli-2", file: "test/a.test.ts", milliseconds: 800 }),
 *     ],
 *     packages: [],
 *   })
 * )
 * timings.fileMilliseconds // => { "test/a.test.ts": 1200 }
 * ```
 *
 * @param run - The measurements of one package's test files and their provenance.
 * @returns The timings to save.
 * @category utilities
 * @since 0.0.0
 */
export const vitestFileTimings = ({ files, headSha, runId }: CiPartitionRunTimings): VitestFileTimings =>
  VitestFileTimings.make({
    sourceRun: runId,
    sourceCommit: headSha,
    fileMilliseconds: pipe(
      files,
      A.sort(
        Order.combine(
          Order.mapInput(Order.String, (timing: CiPartitionFileTiming) => timing.file),
          Order.mapInput(Order.Number, (timing: CiPartitionFileTiming) => timing.milliseconds)
        )
      ),
      A.map((timing) => [timing.file, timing.milliseconds] as const),
      R.fromEntries
    ),
  });

const decodeTimings = S.decodeUnknownEffect(S.fromJsonString(VitestFileTimings));
const encodeTimings = S.encodeEffect(S.fromJsonString(VitestFileTimings, { space: 2 }));

const readTimings = Effect.fn("CiPartitions.readTimings")(function* (
  repoRoot: string,
  source: CiShardedPartitionSource
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return yield* fs
    .readFileString(path.join(repoRoot, source.timingsPath))
    .pipe(Effect.flatMap(decodeTimings), CiCommandError.mapError(`Cannot read ${source.timingsPath}.`));
});

const writeTimings = Effect.fn("CiPartitions.writeTimings")(function* (
  repoRoot: string,
  source: CiShardedPartitionSource,
  timings: VitestFileTimings
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const text = yield* encodeTimings(timings).pipe(CiCommandError.mapError(`Cannot encode ${source.timingsPath}.`));
  yield* fs
    .writeFileString(path.join(repoRoot, source.timingsPath), `${text}\n`)
    .pipe(CiCommandError.mapError(`Cannot write ${source.timingsPath}.`));
});

const testUnitPartitions = (table: ReadonlyArray<CiLanePartition>) =>
  A.filter(table, (partition) => partition.lane === "test-unit");

const shardedPartitionsOf = (table: ReadonlyArray<CiLanePartition>, source: CiShardedPartitionSource) =>
  pipe(
    testUnitPartitions(table),
    A.filter((partition) => P.isNotUndefined(partition.shard) && A.contains(partition.packages, source.packageName)),
    A.sort(Order.mapInput(Order.Number, (partition: CiLanePartition) => partition.shard?.index ?? 0))
  );

type CiLaneBin = CiLanePartition & { readonly weightSeconds: number };

const isBin = (partition: CiLanePartition): partition is CiLaneBin =>
  P.isUndefined(partition.shard) && P.isNotUndefined(partition.weightSeconds);

const binPartitions = (table: ReadonlyArray<CiLanePartition>) => A.filter(testUnitPartitions(table), isBin);

const formatSeconds = (seconds: number) => (Math.round(seconds * 10) / 10).toFixed(1);

const budgetRow = (partitionId: CiLanePartition["id"], estimatedSeconds: number, budgetSeconds: number) =>
  CiPartitionBudgetRow.make({
    partitionId,
    estimatedSeconds,
    budgetSeconds,
    status: estimatedSeconds > budgetSeconds ? "over" : "within",
  });

const shardRows = (
  partitions: ReadonlyArray<CiLanePartition>,
  fileMilliseconds: VitestFileTimings["fileMilliseconds"],
  source: CiShardedPartitionSource
): ReadonlyArray<CiPartitionBudgetRow> =>
  A.zipWith(
    partitions,
    divideTestFiles({
      fileMilliseconds,
      files: A.map(R.keys(fileMilliseconds), (file) => ({ file, key: file, value: file })),
      shardCount: A.length(partitions),
    }),
    (partition, shard) => budgetRow(partition.id, shard.load / 1000, source.fileBudgetSeconds)
  );

const shardedSourceReport = Effect.fn("CiPartitions.shardedSourceReport")(function* (
  repoRoot: string,
  table: ReadonlyArray<CiLanePartition>,
  source: CiShardedPartitionSource
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { fileMilliseconds } = yield* readTimings(repoRoot, source);
  const missing = yield* Effect.filter(R.keys(fileMilliseconds), (file) =>
    fs.exists(path.join(repoRoot, source.packagePath, file)).pipe(
      Effect.map((exists) => !exists),
      Effect.orElseSucceed(() => true)
    )
  );
  return {
    rows: shardRows(
      shardedPartitionsOf(table, source),
      R.filter(fileMilliseconds, (_, file) => !A.contains(missing, file)),
      source
    ),
    warnings: A.isReadonlyArrayNonEmpty(missing)
      ? [
          `${source.timingsPath} times ${A.length(missing)} file(s) no longer in ${source.packagePath}: ${A.join(missing, ", ")} (ignored; the next refresh drops them).`,
        ]
      : [],
  };
});

/**
 * Judge the saved timings and the partition table against their budgets, offline.
 *
 * **Example** (Check the committed table)
 *
 * ```ts
 * import { checkCiPartitions } from "@beep/repo-cli/commands/Ci"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(checkCiPartitions("/repo")))
 * ```
 *
 * @param repoRoot - The checkout holding the timing files.
 * @param table - The partition table to judge (the committed one by default).
 * @returns One row per Test Unit partition plus advisory warnings about timings of deleted files.
 * @category use-cases
 * @since 0.0.0
 */
export const checkCiPartitions = Effect.fn("CiPartitions.check")(function* (
  repoRoot: string,
  table: ReadonlyArray<CiLanePartition> = CI_LANE_PARTITIONS
) {
  const sharded = yield* Effect.forEach(
    CI_SHARDED_PARTITION_SOURCES,
    (source) => shardedSourceReport(repoRoot, table, source),
    { concurrency: 1 }
  );
  return CiPartitionRebalanceReport.make({
    rows: A.appendAll(
      A.flatMap(sharded, (entry) => entry.rows),
      A.map(binPartitions(table), (bin) => budgetRow(bin.id, bin.weightSeconds, CI_UNIT_BIN_SERIAL_BUDGET_SECONDS))
    ),
    warnings: A.flatMap(sharded, (entry) => entry.warnings),
  });
});

/**
 * Render a rebalance report as aligned text lines.
 *
 * **Example** (Render an empty report)
 *
 * ```ts
 * import { CiPartitionRebalanceReport, renderCiPartitionReport } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(renderCiPartitionReport(CiPartitionRebalanceReport.make({ rows: [], warnings: [] }))[0])
 * ```
 *
 * @param report - The report to render.
 * @returns Header, one line per row, then warnings.
 * @category utilities
 * @since 0.0.0
 */
export const renderCiPartitionReport = (report: CiPartitionRebalanceReport): ReadonlyArray<string> => [
  "partition          estimate_s  budget_s  status",
  ...A.map(
    report.rows,
    (row) =>
      `${Str.padEnd(18)(row.partitionId)} ${Str.padStart(10)(formatSeconds(row.estimatedSeconds))}  ${Str.padStart(8)(
        String(row.budgetSeconds)
      )}  ${row.status}`
  ),
  ...A.map(report.warnings, (warning) => `warning: ${warning}`),
];

const familyFiles = (timings: CiPartitionRunTimings, source: CiShardedPartitionSource) =>
  A.filter(timings.files, (timing) => Str.startsWith(`${source.family}-`)(timing.partitionId));

const saveFamilyTimings = Effect.fn("CiPartitions.saveFamilyTimings")(function* (
  repoRoot: string,
  table: ReadonlyArray<CiLanePartition>,
  run: CiPartitionRunTimings,
  source: CiShardedPartitionSource
) {
  const files = familyFiles(run, source);
  if (A.isReadonlyArrayEmpty(files)) {
    return yield* CiCommandError.make({
      message: `Run ${run.runId} has no ${source.family} file timings; is it a green run of the current layout?`,
    });
  }
  const timings = vitestFileTimings(CiPartitionRunTimings.make({ ...run, files }));
  yield* writeTimings(repoRoot, source, timings);
  return [
    `${source.timingsPath}: ${R.size(timings.fileMilliseconds)} files from run ${run.runId} (${run.headSha})`,
    ...A.map(
      shardRows(shardedPartitionsOf(table, source), timings.fileMilliseconds, source),
      (row) => `  ${row.partitionId}: ${formatSeconds(row.estimatedSeconds)} s of ${row.budgetSeconds} s`
    ),
  ];
});

const workspaceNamesByPath = Effect.fn("CiPartitions.workspaceNamesByPath")(function* (repoRoot: string) {
  const path = yield* Path.Path;
  const workspaces = yield* workspaceManifests(repoRoot).pipe(
    CiCommandError.mapError("Cannot read the workspace inventory for the bin proposal.")
  );
  return pipe(
    workspaces,
    HashMap.entries,
    A.fromIterable,
    A.reduce(HashMap.empty<string, string>(), (acc, [name, entry]) =>
      HashMap.set(acc, Str.replaceAll("\\", "/")(path.relative(repoRoot, entry.dir)), name)
    )
  );
});

const measuredBinPackages = (
  timings: CiPartitionRunTimings,
  bins: ReadonlyArray<CiLanePartition>,
  nameByPath: HashMap.HashMap<string, string>
): ReadonlyArray<readonly [string, number]> =>
  pipe(
    timings.packages,
    A.filter((timing) => A.some(bins, (bin) => bin.id === timing.partitionId)),
    A.reduce(HashMap.empty<string, number>(), (acc, timing) =>
      O.match(HashMap.get(nameByPath, timing.packagePath), {
        onNone: () => acc,
        onSome: (name) =>
          HashMap.set(
            acc,
            name,
            Math.max(
              timing.seconds,
              O.getOrElse(HashMap.get(acc, name), () => 0)
            )
          ),
      })
    ),
    HashMap.entries,
    A.fromIterable
  );

const binProposalLines = Effect.fn("CiPartitions.binProposalLines")(function* (
  repoRoot: string,
  table: ReadonlyArray<CiLanePartition>,
  timings: CiPartitionRunTimings
) {
  const bins = binPartitions(table);
  const nameByPath = yield* workspaceNamesByPath(repoRoot);
  const measured = measuredBinPackages(timings, bins, nameByPath);
  const measuredNames = A.map(measured, ([name]) => name);
  const unmeasured = A.filter(
    A.flatMap(bins, (bin) => bin.packages),
    (name) => !A.contains(measuredNames, name)
  );
  const proposal: ReadonlyArray<LptBin<string>> = lptAssign(
    A.map(measured, ([name, seconds]) => ({ key: name, weight: seconds, value: name })),
    A.length(bins)
  );
  const secondsByName = HashMap.fromIterable(measured);
  const secondsOf = (name: string) => O.getOrElse(HashMap.get(secondsByName, name), () => 0);
  return [
    `bin proposal: ${A.length(measured)} measured packages over ${A.length(bins)} bins (serial sums; budget ${CI_UNIT_BIN_SERIAL_BUDGET_SECONDS} s)`,
    ...A.flatMap(A.zip(bins, proposal), ([bin, packed]) => [
      `  ${bin.id}: weightSeconds ${Math.round(packed.load)} (table ${bin.weightSeconds})`,
      // Items arrive heaviest first, which is the start order.
      `    startFirst: [${A.join(
        A.map(
          A.filter(packed.items, (name: string) => secondsOf(name) >= CI_UNIT_BIN_START_FIRST_SECONDS),
          (name: string) => `"${name}" /* ${Math.round(secondsOf(name))} s */`
        ),
        ", "
      )}],`,
      ...A.map(A.sort(packed.items, Order.String), (name) => `    "${name}",`),
    ]),
    ...(A.isReadonlyArrayNonEmpty(unmeasured)
      ? [
          `  table packages without a measurement in run ${timings.runId}: ${A.join(A.sort(unmeasured, Order.String), ", ")}`,
        ]
      : []),
  ];
});

/**
 * Fold several runs' measurements into one worst-case collection.
 *
 * **Details**
 *
 * The saved timings and the bin proposal already keep the largest measurement per file and per
 * package, so the fold is a concatenation; the provenance (`runId`, `headSha`) is the newest run's.
 * Hosted test durations swing between runs, some suites by 1.6x to 2.2x, so timings
 * saved from one run under-weigh whichever file happened to run fast that day.
 *
 * **Example** (Fold two runs)
 *
 * ```ts
 * import { CiPartitionRunTimings, worstCaseRunTimings } from "@beep/repo-cli/commands/Ci"
 *
 * const older = CiPartitionRunTimings.make({ runId: 1, headSha: "a", files: [], packages: [] })
 * const newer = CiPartitionRunTimings.make({ runId: 2, headSha: "b", files: [], packages: [] })
 * console.log(worstCaseRunTimings([older, newer]).headSha) // "b"
 * ```
 *
 * @param runs - The collections to fold, in any order.
 * @returns One collection carrying every measurement and the newest run's provenance.
 * @category utilities
 * @since 0.0.0
 */
export const worstCaseRunTimings = (runs: A.NonEmptyReadonlyArray<CiPartitionRunTimings>): CiPartitionRunTimings => {
  const newest = A.max(
    runs,
    Order.mapInput(Order.Number, (run: CiPartitionRunTimings) => run.runId)
  );
  return CiPartitionRunTimings.make({
    runId: newest.runId,
    headSha: newest.headSha,
    files: A.flatMap(runs, (run) => run.files),
    packages: A.flatMap(runs, (run) => run.packages),
  });
};

/**
 * Save every sharded family's file timings from green runs and propose the bin repack.
 *
 * **Details**
 *
 * With several runs every file and package keeps its largest measurement across them
 * (see `worstCaseRunTimings`), so a shard's wall holds when a volatile suite has a slow day.
 *
 * **Example** (Inspect the rebalance effect)
 *
 * ```ts
 * import { rebalanceCiPartitions } from "@beep/repo-cli/commands/Ci"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(rebalanceCiPartitions("/repo", [42554761567])))
 * ```
 *
 * @param repoRoot - The checkout to save timings into.
 * @param runIds - The green runs to measure; several keep each file's worst measurement.
 * @param table - The partition table whose shard and bin counts are the targets.
 * @returns Lines describing the saved timings, the shards they give and the proposed bin table.
 * @category use-cases
 * @since 0.0.0
 */
export const rebalanceCiPartitions = Effect.fn("CiPartitions.rebalance")(function* (
  repoRoot: string,
  runIds: A.NonEmptyReadonlyArray<number>,
  table: ReadonlyArray<CiLanePartition> = CI_LANE_PARTITIONS
) {
  const source = yield* CiPartitionTimingSource;
  const collected = yield* Effect.forEach(runIds, source.collect, { concurrency: 1 });
  const timings = worstCaseRunTimings(collected);
  const provenance =
    A.length(runIds) > 1
      ? [`worst measurement per file and package over runs ${A.join(A.map(runIds, String), ", ")}`]
      : [];
  const timingLines = yield* Effect.forEach(
    CI_SHARDED_PARTITION_SOURCES,
    (shardSource) => saveFamilyTimings(repoRoot, table, timings, shardSource),
    { concurrency: 1 }
  );
  const binLines = yield* binProposalLines(repoRoot, table, timings);
  return A.appendAll(provenance, A.appendAll(A.flatten(timingLines), binLines));
});

const saveCiPartitionTimings = Effect.fn("CiPartitions.saveCiPartitionTimings")(function* (
  repoRoot: string,
  run: ReadonlyArray<number>
) {
  if (!A.isReadonlyArrayNonEmpty(run)) {
    return yield* CiCommandError.make({ message: "--write needs --run <id> naming at least one green run." });
  }
  return yield* Layer.build(CiPartitionTimingSourceLive).pipe(
    Effect.flatMap((context) => Effect.provideContext(rebalanceCiPartitions(repoRoot, run), context)),
    Effect.scoped,
    withCiGithub(repoRoot)
  );
});

const rebalanceCommand = Command.make(
  "rebalance",
  {
    check: Flag.Boolean("check").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Judge the saved timings and table weights against their budgets (default)")
    ),
    write: Flag.Boolean("write").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Rewrite every vitest.timings.json from the --run timings and print the bin proposal")
    ),
    run: Flag.Int("run").pipe(
      Flag.withDescription(
        "Green run id whose Test Unit logs to measure; repeat it to keep each file's worst measurement"
      ),
      Flag.atLeast(0)
    ),
  },
  Effect.fnUntraced(function* ({ check, run, write }) {
    const repoRoot = yield* findRepoRoot().pipe(Effect.orElseSucceed(() => process.cwd()));
    if (write) {
      const lines = yield* saveCiPartitionTimings(repoRoot, run);
      yield* printLines(lines);
    }
    if (check || !write) {
      const report = yield* checkCiPartitions(repoRoot);
      yield* printLines(renderCiPartitionReport(report));
      const failing = A.filter(report.rows, (row) => row.status !== "within");
      if (A.isReadonlyArrayNonEmpty(failing)) {
        return yield* CiCommandError.make({
          message: `${A.length(failing)} Test Unit partition(s) are over budget: ${A.join(
            A.map(failing, (row) => row.partitionId),
            ", "
          )}.`,
        });
      }
      yield* Console.log("[ci] every Test Unit partition is within budget.");
    }
  })
).pipe(Command.withDescription("Save Test Unit file timings from green runs and propose the bins, or check them"));

/**
 * `beep ci partitions` command group.
 *
 * **Example** (Inspect the command)
 *
 * ```ts
 * import { ciPartitionsCommand } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(typeof ciPartitionsCommand) // object
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const ciPartitionsCommand = Command.make("partitions", {}, () =>
  printLines([
    "Test Unit partition commands:",
    "- bun run beep ci partitions rebalance [--check] (offline budget check of the saved timings and the table)",
    "- bun run beep ci partitions rebalance --write --run <id> [--run <id>...] (save each file's worst measurement over green runs and propose the bins)",
  ])
).pipe(
  Command.withDescription("Hosted Test Unit partition timings and budgets"),
  Command.withSubcommands([rebalanceCommand])
);
