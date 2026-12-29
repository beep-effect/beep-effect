import {
  CI_LANE_PARTITIONS,
  CiLanePartition,
  CiLanePartitionShard,
  CiPartitionFileTiming,
  CiPartitionPackageTiming,
  CiPartitionRunTimings,
  CiPartitionTimingSource,
  CiPartitionTimingSourceLive,
  checkCiPartitions,
  lptAssign,
  parseHostedTestUnitLog,
  rebalanceCiPartitions,
  renderCiPartitionReport,
  testUnitJobPartition,
  VitestFileTimings,
  vitestFileTimings,
  worstCaseRunTimings,
} from "@beep/repo-cli/commands/Ci";
import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem";
import { NodePath } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { assertNone, assertSome, assertTrue, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as HashSet from "effect/HashSet";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { provideBuilt, restRoutes, routeTable } from "./support/RestRoutes.ts";

const esc = "\u001b";

describe("live timing source", () => {
  const unitJob = { id: 41, name: "Test Unit (unit-a)", conclusion: "success" };
  const shardRoutes = (logs: "served" | "missing", otherJobs: ReadonlyArray<typeof unitJob> = []) =>
    restRoutes(
      routeTable([
        [(url) => Str.endsWith("/actions/runs/9")(url.pathname), () => ({ json: { head_sha: "abc" } })],
        [
          (url) => Str.endsWith("/actions/runs/9/jobs")(url.pathname),
          () => ({
            json: { total_count: 1 + A.length(otherJobs), jobs: [unitJob, ...otherJobs] },
          }),
        ],
        [
          (url) => logs === "served" && Str.endsWith("/actions/jobs/41/logs")(url.pathname),
          () => ({ text: `2026-11-09T04:10:05.0000000Z  ${esc}[32m✓${esc}[39m test/plain.test.ts (3 tests) 120ms` }),
        ],
      ])
    );

  it.effect("reads a log with terminal escapes over REST, whatever the installed gh accepts", () => {
    const transport = shardRoutes("served");
    return Effect.gen(function* () {
      const source = yield* CiPartitionTimingSource;
      const timings = yield* source.collect(9);
      expect(timings.files).toEqual([
        CiPartitionFileTiming.make({ partitionId: "unit-a", file: "test/plain.test.ts", milliseconds: 120 }),
      ]);
    }).pipe(provideBuilt(CiPartitionTimingSourceLive.pipe(Layer.provide(transport.layer))));
  });

  it.effect("refuses a run with a shard the table no longer has and names its job", () => {
    const transport = shardRoutes("served", [
      { id: 42, name: "Test Unit (${{ matrix.partition }})", conclusion: "skipped" },
      { id: 43, name: "Test Unit (repo-cli-1+repo-cli-5)", conclusion: "success" },
      { id: 44, name: "Test Unit (retired-9)", conclusion: "success" },
    ]);
    return Effect.gen(function* () {
      const source = yield* CiPartitionTimingSource;
      const error = yield* Effect.flip(source.collect(9));
      strictEqual(
        error.message,
        "Run 9 has another shard layout: Test Unit (repo-cli-1+repo-cli-5), Test Unit (retired-9). Rebalance from a run of the current layout."
      );
    }).pipe(provideBuilt(CiPartitionTimingSourceLive.pipe(Layer.provide(transport.layer))));
  });

  it.effect("names the job whose log cannot be read", () => {
    const transport = shardRoutes("missing");
    return Effect.gen(function* () {
      const source = yield* CiPartitionTimingSource;
      const error = yield* Effect.flip(source.collect(9));
      strictEqual(error.message, "Cannot read the log of job 41 (unit-a).");
    }).pipe(provideBuilt(CiPartitionTimingSourceLive.pipe(Layer.provide(transport.layer))));
  });
});

describe("hosted Test Unit log parsing", () => {
  it("reads file and package timings from the raw REST log with ANSI colours", () => {
    const text = A.join(
      [
        `2026-11-09T04:10:04.2142655Z  ${esc}[32m✓${esc}[39m ${esc}[30m${esc}[42m shared ${esc}[49m${esc}[39m test/ci-runner-security.test.ts ${esc}[2m(${esc}[22m${esc}[2m57 tests${esc}[22m${esc}[2m)${esc}[22m${esc}[33m 46041${esc}[2mms${esc}[22m${esc}[39m`,
        `2026-11-09T04:10:04.3341000Z    ${esc}[32m✓${esc}[39m CI runner security ${esc}[2m(57)${esc}[22m`,
        `2026-11-09T04:10:05.0000000Z  ✓ test/plain.test.ts (3 tests | 1 skipped) 120ms`,
        `2026-11-09T04:10:06.0000000Z ${esc}[2m   Duration ${esc}[22m 252.72s${esc}[2m (tests 96%, transform 3%, import 1%)${esc}[22m`,
        `2026-11-09T04:10:06.1000000Z `,
        `2026-11-09T04:10:06.2000000Z JSON report written to /home/runner/work/beep-effect/beep-effect/packages/law-practice/domain/coverage/unit-results.json`,
      ],
      "\n"
    );
    const parsed = parseHostedTestUnitLog("repo-cli-4", text);
    expect(parsed.files).toEqual([
      CiPartitionFileTiming.make({
        partitionId: "repo-cli-4",
        file: "test/ci-runner-security.test.ts",
        milliseconds: 46041,
      }),
      CiPartitionFileTiming.make({ partitionId: "repo-cli-4", file: "test/plain.test.ts", milliseconds: 120 }),
    ]);
    expect(parsed.packages).toEqual([
      { partitionId: "repo-cli-4", packagePath: "packages/law-practice/domain", seconds: 252.72 },
    ]);
  });

  it("accepts the `gh run view --log` prefix and GitHub's literal escape renderings", () => {
    const text = A.join(
      [
        "Test Unit (unit-c)\tUNKNOWN STEP\t2026-11-09T04:08:48.1022797Z ^[[2m   Duration ^[[22m 89.76s^[[2m (tests 95%)^[[22m",
        "Test Unit (unit-c)\tUNKNOWN STEP\t2026-11-09T04:08:48.1023689Z JSON report written to /home/runner/work/beep-effect/beep-effect/packages/drivers/duckdb/coverage/invocation-1/unit-results.json",
        "Test Unit (unit-c)\tUNKNOWN STEP\t2026-11-09T04:08:49.0000000Z  ^[[32m✓^[[39m ^[[30m^[[42m replay ^[[49m^[[39m test/CitationExtractionLoop.test.ts ^[[2m(^[[22m^[[2m4 tests^[[22m^[[2m)^[[22m^[[33m 315700^[[2mms^[[22m^[[39m",
      ],
      "\n"
    );
    const parsed = parseHostedTestUnitLog("unit-c", text);
    expect(A.map(parsed.packages, (entry) => [entry.packagePath, entry.seconds])).toEqual([
      ["packages/drivers/duckdb", 89.76],
    ]);
    expect(A.map(parsed.files, (entry) => [entry.file, entry.milliseconds])).toEqual([
      ["test/CitationExtractionLoop.test.ts", 315700],
    ]);
  });

  it("maps shard job names onto table partitions and ignores other jobs", () => {
    assertSome(testUnitJobPartition("Test Unit (law-practice)"), "law-practice");
    assertNone(testUnitJobPartition("Test Unit"));
    assertNone(testUnitJobPartition("Lint (lint-a)"));
    assertNone(testUnitJobPartition("Test Unit (law-practice-13)"));
  });
});

describe("LPT packing", () => {
  it("assigns heaviest first to the lightest bin with stable tie-breaks", () => {
    const bins = lptAssign(
      [
        { key: "d", weight: 1, value: "d" },
        { key: "b", weight: 3, value: "b" },
        { key: "c", weight: 3, value: "c" },
        { key: "a", weight: 4, value: "a" },
      ],
      2
    );
    expect(bins).toEqual([
      { load: 5, items: ["a", "d"] },
      { load: 6, items: ["b", "c"] },
    ]);
    expect(lptAssign([], 3)).toEqual([
      { load: 0, items: [] },
      { load: 0, items: [] },
      { load: 0, items: [] },
    ]);
  });

  it("saves each file's largest measurement, listed by path", () => {
    const timing = (partitionId: "repo-cli-1" | "repo-cli-2", file: string, milliseconds: number) =>
      CiPartitionFileTiming.make({ partitionId, file, milliseconds });
    const timings = vitestFileTimings(
      CiPartitionRunTimings.make({
        runId: 42554761567,
        headSha: "b80e11050714191c6d0ff58e8371e9d4c3f17880",
        files: [
          timing("repo-cli-1", "test/z.test.ts", 900),
          timing("repo-cli-2", "test/z.test.ts", 1100),
          timing("repo-cli-1", "test/a.test.ts", 1000),
          timing("repo-cli-1", "test/a.test.ts", 700),
          timing("repo-cli-2", "test/m.test.ts", 100),
        ],
        packages: [],
      })
    );
    strictEqual(timings.sourceRun, 42554761567);
    strictEqual(timings.sourceCommit, "b80e11050714191c6d0ff58e8371e9d4c3f17880");
    deepStrictEqual(R.toEntries(timings.fileMilliseconds), [
      ["test/a.test.ts", 1000],
      ["test/m.test.ts", 100],
      ["test/z.test.ts", 1100],
    ]);
  });
});

const committedTimings = import.meta.glob<string>(["../vitest.timings.json"], {
  query: "?raw",
  import: "default",
  eager: true,
});
const checkedInTests = R.keys(import.meta.glob("./**/*.test.{ts,tsx}"));
const cliPackageRoot = "packages/tooling/tool/cli/";
const selfPath = Str.slice(O.getOrElse(Str.indexOf(cliPackageRoot)(import.meta.url), () => 0))(import.meta.url);
const checkoutPath = (key: string): string => `/repo/${cliPackageRoot}test/${Str.slice(2)(key)}`;
const CommittedCheckout = Layer.mergeAll(
  NodePath.layer,
  MemoryFileSystem.layerWith({
    ...R.fromEntries(A.map(checkedInTests, (key) => [checkoutPath(key), ""] as const)),
    [`/repo/${selfPath}`]: "",
    "/repo/packages/tooling/tool/cli/vitest.timings.json": committedTimings["../vitest.timings.json"] ?? "",
  })
);

it.layer(CommittedCheckout, { timeout: "30 seconds" })("committed timings and partition table", (it) => {
  it.effect("keep every Test Unit partition within budget", () =>
    Effect.gen(function* () {
      const report = yield* checkCiPartitions("/repo");
      const testUnit = A.filter(CI_LANE_PARTITIONS, (partition) => partition.lane === "test-unit");
      deepStrictEqual(
        A.map(report.rows, (row) => row.partitionId),
        A.map(testUnit, (partition) => partition.id)
      );
      deepStrictEqual(
        A.filter(report.rows, (row) => row.status !== "within"),
        []
      );
      expect(A.every(report.warnings, Str.includes("no longer in"))).toBe(true);
      expect(A.some(report.warnings, Str.includes("test/ci-partitions.test.ts"))).toBe(false);
      const rendered = renderCiPartitionReport(report);
      expect(rendered[0]).toContain("partition");
      strictEqual(A.length(rendered), 1 + A.length(report.rows) + A.length(report.warnings));
    })
  );
});

describe("partition table shape", () => {
  it("covers every sharded partition id of the table exactly once", () => {
    const sharded = A.filter(CI_LANE_PARTITIONS, (partition) => P.isNotUndefined(partition.shard));
    const ids = HashSet.fromIterable(A.map(sharded, (partition) => partition.id));
    expect(HashSet.size(ids)).toBe(A.length(sharded));
    const unit = A.filter(sharded, (partition) => partition.lane === "test-unit");
    expect(A.length(A.filter(unit, (partition) => A.contains(partition.packages, "@beep/repo-cli")))).toBe(14);
    expect(sharded).toEqual(unit);
    expect(A.length(unit)).toBe(14);
    assertSome(
      O.map(
        A.findFirst(CI_LANE_PARTITIONS, (partition) => partition.id === "unit-h"),
        (partition) => partition.id
      ),
      "unit-h"
    );
  });

  it("requires a weight where no shard divides the tests", () => {
    const bin = { id: "unit-a", lane: "test-unit", packages: ["@beep/glob"] };
    const decode = S.decodeUnknownOption(CiLanePartition);
    assertNone(decode(bin));
    assertTrue(O.isSome(decode({ ...bin, weightSeconds: 30 })));
    assertTrue(O.isSome(decode({ ...bin, id: "repo-cli-1", shard: { index: 1, total: 14 } })));
  });
});

const encodeJson = S.encodeEffect(S.fromJsonString(S.Unknown));
const decodeTimings = S.decodeUnknownEffect(S.fromJsonString(VitestFileTimings));

const fixturePackages: ReadonlyArray<readonly [string, string]> = [
  ["@beep/repo-cli", "packages/tooling/tool/cli"],
  ["@beep/glob", "packages/foundation/modeling/glob"],
  ["@beep/yaml", "packages/foundation/modeling/yaml"],
];

const shard = (id: "repo-cli-1" | "repo-cli-2", packageName: string, index: number) =>
  CiLanePartition.make({
    id,
    lane: "test-unit",
    packages: [packageName],
    shard: CiLanePartitionShard.make({ index, total: 2 }),
  });

const fixtureTable: ReadonlyArray<CiLanePartition> = [
  shard("repo-cli-1", "@beep/repo-cli", 1),
  shard("repo-cli-2", "@beep/repo-cli", 2),
  CiLanePartition.make({ id: "unit-a", lane: "test-unit", weightSeconds: 0, packages: ["@beep/glob"] }),
  CiLanePartition.make({ id: "unit-b", lane: "test-unit", weightSeconds: 0, packages: ["@beep/yaml"] }),
];

const file = (partitionId: "repo-cli-1" | "repo-cli-2", name: string, ms: number) =>
  CiPartitionFileTiming.make({ partitionId, file: name, milliseconds: ms });

const fixtureTimings = CiPartitionRunTimings.make({
  runId: 7,
  headSha: "b80e11050714191c6d0ff58e8371e9d4c3f17880",
  files: [
    file("repo-cli-1", "test/a.test.ts", 3000),
    file("repo-cli-2", "test/b.test.ts", 1000),
    file("repo-cli-1", "test/c.test.ts", 1000),
  ],
  packages: [
    CiPartitionPackageTiming.make({
      partitionId: "unit-a",
      packagePath: "packages/foundation/modeling/glob",
      seconds: 30,
    }),
    CiPartitionPackageTiming.make({
      partitionId: "unit-b",
      packagePath: "packages/foundation/modeling/yaml",
      seconds: 10,
    }),
  ],
});

describe("worst-case fold over runs", () => {
  it("keeps every measurement and the newest run's provenance", () => {
    const older = CiPartitionRunTimings.make({
      runId: 7,
      headSha: "older",
      files: [file("repo-cli-1", "test/a.test.ts", 3000)],
      packages: [],
    });
    const newer = CiPartitionRunTimings.make({
      runId: 9,
      headSha: "newer",
      files: [file("repo-cli-2", "test/a.test.ts", 1000), file("repo-cli-2", "test/b.test.ts", 500)],
      packages: [],
    });
    const folded = worstCaseRunTimings([newer, older]);
    strictEqual(folded.runId, 9);
    strictEqual(folded.headSha, "newer");
    deepStrictEqual(vitestFileTimings(folded).fileMilliseconds, { "test/a.test.ts": 3000, "test/b.test.ts": 500 });
  });
});

const timingSource = (timings: CiPartitionRunTimings) =>
  CiPartitionTimingSource.of({
    collect: Effect.fn("CiPartitionsTest.collect")(() => Effect.succeed(timings)),
  });

/** A bare workspace checkout: a root manifest naming the packages and one manifest per package. */
const fixtureRepo = Effect.fn("CiPartitionsTest.fixtureRepo")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "beep-ci-partitions-" });
  const rootManifest = yield* encodeJson({
    name: "fixture",
    private: true,
    workspaces: A.map(fixturePackages, ([, packagePath]) => packagePath),
  });
  yield* fs.writeFileString(path.join(root, "package.json"), rootManifest);
  yield* Effect.forEach(
    fixturePackages,
    ([name, packagePath]) =>
      Effect.gen(function* () {
        yield* fs.makeDirectory(path.join(root, packagePath), { recursive: true });
        const manifest = yield* encodeJson({ name, version: "0.0.0" });
        yield* fs.writeFileString(path.join(root, packagePath, "package.json"), manifest);
      }),
    { concurrency: 1 }
  );
  return root;
});

const FixtureCheckout = Layer.mergeAll(MemoryFileSystem.layer, NodePath.layer);

it.layer(FixtureCheckout, { timeout: "30 seconds" })("rebalance from a measured run", (it) => {
  it.effect("saves the repo-cli file timings, reports the shards they give and proposes the bins", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fixtureRepo();
      const lines = yield* rebalanceCiPartitions(root, [7], fixtureTable).pipe(
        Effect.provideService(CiPartitionTimingSource, timingSource(fixtureTimings))
      );
      const saved = yield* fs
        .readFileString(path.join(root, "packages/tooling/tool/cli/vitest.timings.json"))
        .pipe(Effect.flatMap(decodeTimings));
      strictEqual(saved.sourceRun, 7);
      deepStrictEqual(saved.fileMilliseconds, {
        "test/a.test.ts": 3000,
        "test/b.test.ts": 1000,
        "test/c.test.ts": 1000,
      });
      deepStrictEqual(A.take(lines, 3), [
        "packages/tooling/tool/cli/vitest.timings.json: 3 files from run 7 (b80e11050714191c6d0ff58e8371e9d4c3f17880)",
        "  repo-cli-1: 3.0 s of 130 s",
        "  repo-cli-2: 2.0 s of 130 s",
      ]);
      assertTrue(A.some(lines, Str.includes("bin proposal: 2 measured packages over 2 bins")));
      // LPT puts the heavier package (@beep/glob, 30 s) in the first bin and the lighter one in the second.
      const proposal = A.dropWhile(lines, (line) => !Str.startsWith("bin proposal")(line));
      deepStrictEqual(
        A.filter(proposal, (line) => Str.startsWith("  unit-")(line) || Str.startsWith("    ")(line)),
        [
          "  unit-a: weightSeconds 30 (table 0)",
          '    startFirst: ["@beep/glob" /* 30 s */],',
          '    "@beep/glob",',
          "  unit-b: weightSeconds 10 (table 0)",
          "    startFirst: [],",
          '    "@beep/yaml",',
        ]
      );
    })
  );

  it.effect("refuses a run that carries no timings for a sharded family", () =>
    Effect.gen(function* () {
      const root = yield* fixtureRepo();
      const timings = CiPartitionRunTimings.make({
        ...fixtureTimings,
        files: [],
      });
      const error = yield* rebalanceCiPartitions(root, [7], fixtureTable).pipe(
        Effect.provideService(CiPartitionTimingSource, timingSource(timings)),
        Effect.flip
      );
      assertTrue(Str.includes("has no repo-cli file timings")(error.message));
    })
  );
});

it.layer(FixtureCheckout, { timeout: "30 seconds" })("check of the saved timings", (it) => {
  const checkout = Effect.fn("CiPartitionsTest.checkout")(function* (
    checkedIn: ReadonlyArray<string>,
    fileMilliseconds: Readonly<Record<string, number>>
  ) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fixtureRepo();
    const cli = path.join(root, "packages/tooling/tool/cli");
    yield* fs.makeDirectory(path.join(cli, "test"));
    yield* Effect.forEach(checkedIn, (name) => fs.writeFileString(path.join(cli, name), ""), { concurrency: 1 });
    const timings = yield* encodeJson({ sourceRun: 11, sourceCommit: "abc", fileMilliseconds });
    yield* fs.writeFileString(path.join(cli, "vitest.timings.json"), timings);
    return root;
  });

  it.effect("stays green when a change adds, moves or deletes test files", () =>
    Effect.gen(function* () {
      const root = yield* checkout(["test/a.test.ts", "test/b.test.ts", "test/moved.test.ts", "test/new.test.ts"], {
        "test/a.test.ts": 1000,
        "test/b.test.ts": 3000,
        "test/deleted.test.ts": 200_000,
      });
      const report = yield* checkCiPartitions(root, fixtureTable);
      deepStrictEqual(
        A.map(A.take(report.rows, 2), (row) => [row.partitionId, row.estimatedSeconds, row.status]),
        [
          ["repo-cli-1", 3, "within"],
          ["repo-cli-2", 1, "within"],
        ]
      );
      deepStrictEqual(report.warnings, [
        "packages/tooling/tool/cli/vitest.timings.json times 1 file(s) no longer in packages/tooling/tool/cli: test/deleted.test.ts (ignored; the next refresh drops them).",
      ]);
    })
  );

  it.effect("marks a shard over budget when the measured files no longer fit", () =>
    Effect.gen(function* () {
      const root = yield* checkout(["test/a.test.ts", "test/b.test.ts"], {
        "test/a.test.ts": 131_000,
        "test/b.test.ts": 3000,
      });
      const report = yield* checkCiPartitions(root, fixtureTable);
      deepStrictEqual(
        A.map(A.take(report.rows, 2), (row) => row.status),
        ["over", "within"]
      );
    })
  );

  it.effect("names the timing file it cannot read", () =>
    Effect.gen(function* () {
      const root = yield* fixtureRepo();
      const error = yield* Effect.flip(checkCiPartitions(root, fixtureTable));
      strictEqual(error.message, "Cannot read packages/tooling/tool/cli/vitest.timings.json.");
    })
  );
});
