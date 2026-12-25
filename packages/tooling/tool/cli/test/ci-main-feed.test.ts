import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { GateReport } from "@beep/gate-report/GateReport";
import { HistoryConfig } from "@beep/gate-report/History";
import { Git } from "@beep/git/Git";
import {
  downloadFeedArtifact,
  FEED_ARTIFACT_BYTES_MAX,
  FeedArtifactRef,
  FeedJobKey,
  lookupMainFeed,
  MainFeed,
  MainFeedRequest,
  MainFeedResult,
  readFeedArchive,
} from "@beep/repo-cli/commands/Ci";
import {
  baselineLines,
  gateCommand,
  HistoryStoreBackend,
  importMainBaseline,
  lookupSubjectBaseline,
} from "@beep/repo-cli/commands/Gate";
import { GithubTransportFetch } from "@beep/repo-cli/test/SharedInternals";
import { HistoryRunsQuery, HistoryScope } from "@beep/repo-gate-run/GateHistoryRecord";
import { GateHistoryStore, makeGateHistoryStore } from "@beep/repo-gate-run/GateHistoryStore";
import { describe, it } from "@effect/vitest";
import { assertInclude, assertNone, assertSome, assertTrue, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import * as Stdio from "effect/Stdio";
import * as Str from "effect/String";
import * as TestConsole from "effect/testing/TestConsole";
import * as TestTerminal from "effect/testing/TestTerminal";
import { zipSync } from "fflate";
import artifactByName from "./fixtures/ci-gate-reports/artifact-by-name.json" with { type: "json" };
import runsAtMergeBase from "./fixtures/ci-gate-reports/main-runs-at-merge-base.json" with { type: "json" };
import runsOnBranch from "./fixtures/ci-gate-reports/main-runs-branch.json" with { type: "json" };
import { bytes, feedZip, gateRecordJson, gateReport, packageEntry, v1Json, v2Json } from "./support/FeedFixtures.ts";
import { provideBuilt, restRoutes, routeTable } from "./support/RestRoutes.ts";
import { provideSpawner } from "./support/ScriptedProcess.ts";

const MERGE_BASE = "bc49cb60e1f5d3a7c2b8946d0f1e2a3b4c5d6e7f";
const ANCESTOR = "4e3343774cc5a1b2c3d4e5f6a7b8c9d0e1f2a3b4";
const filler = (n: number) => `${Str.repeat(39)("0")}${n}`;
const ANCESTORS = [filler(1), "9a1c0de2b3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8", filler(2), ANCESTOR, filler(3)];
const PACKAGE = "packages/tooling/tool/cli";

const redRecord = gateRecordJson(
  gateReport({ gate: "test", subject: "@beep/repo-cli", messages: ["expected 2 to be 3", "expected [] to be empty"] })
);
const greenCheck = gateRecordJson(gateReport({ gate: "check", subject: "@beep/repo-cli", messages: [] }));
const testEntry = packageEntry({ packageDir: PACKAGE, gate: "test", subject: "@beep/repo-cli" });
const checkEntry = packageEntry({ packageDir: PACKAGE, gate: "check", subject: "@beep/repo-cli" });
const lostEntry = packageEntry({ packageDir: "packages/lost", gate: "test", subject: "@beep/lost" });

const unitE = feedZip({
  recordJson: v2Json({ job: "Test Unit (unit-e)", reports: [checkEntry, testEntry, lostEntry] }),
  files: {
    [testEntry.record]: redRecord,
    [testEntry.log]: Str.repeat(10)("raw vitest output\n"),
    [checkEntry.record]: greenCheck,
  },
});

const request = (overrides: Partial<Parameters<typeof MainFeedRequest.make>[0]> = {}) =>
  MainFeedRequest.make({
    mergeBase: MERGE_BASE,
    ancestors: ANCESTORS,
    jobs: ["test-unit-shard-unit-e"],
    gates: [],
    ...overrides,
  });

const isRuns = (url: URL) => Str.endsWith("/actions/workflows/check.yml/runs")(url.pathname);
const isListing = (url: URL) => Str.endsWith("/artifacts")(url.pathname);
const isZip = (url: URL) => Str.endsWith("/zip")(url.pathname);

const artifactNamed = (name: string, id: number, expired = false) => ({
  total_count: 1,
  artifacts: [{ ...artifactByName.artifacts[0]!, id, name, expired }],
});

const mainRoutes = (options: {
  readonly atMergeBase: unknown;
  readonly onBranch?: unknown;
  readonly listing?: (name: string) => unknown;
  readonly zip?: (id: string) => Uint8Array;
}) => {
  const onBranch = options.onBranch ?? { workflow_runs: [] };
  const listing = options.listing ?? (() => artifactByName);
  const zip = options.zip ?? (() => unitE);
  return routeTable([
    [isRuns, (url) => ({ json: url.searchParams.has("head_sha") ? options.atMergeBase : onBranch })],
    [isListing, (url) => ({ json: listing(url.searchParams.get("name") ?? "") })],
    [isZip, (url) => ({ zip: zip(Str.split(url.pathname, "/").at(-2) ?? "") })],
  ]);
};

const atMergeBaseHit = {
  workflow_runs: [
    { ...runsAtMergeBase.workflow_runs[0]!, id: 45042981300, conclusion: null, created_at: "2026-11-22T12:00:00Z" },
    {
      ...runsAtMergeBase.workflow_runs[0]!,
      id: 45042981200,
      conclusion: "success",
      created_at: "2026-11-22T11:50:00Z",
      run_attempt: 2,
    },
    runsAtMergeBase.workflow_runs[0]!,
  ],
};

const hitOf = (result: MainFeedResult) =>
  MainFeedResult.match(result, {
    MainFeedHit: (hit) => hit,
    MainFeedMiss: (miss) => {
      throw new Error(`expected a hit, got a miss after ${miss.requests} requests`);
    },
  });

const baselineFixture = Effect.fnUntraced(function* (marked: boolean, enabled: boolean) {
  const path = yield* Path.Path;
  const root = "/baseline-fixture";
  const store = yield* makeGateHistoryStore(HistoryConfig.make({}));
  const spawner = ScriptedSpawner.make((command, args) => {
    if (command === "gh" && A.join(args, " ") === "auth token") return { stdout: "fixture" };
    if (command !== "git") return ScriptedSpawner.notFound(command);
    if (A.contains(args, "--abbrev-ref")) return { stdout: "feature/baseline\n" };
    if (A.contains(args, "rev-parse") || A.contains(args, "merge-base")) return { stdout: `${MERGE_BASE}\n` };
    if (A.contains(args, "rev-list")) return { stdout: `${MERGE_BASE}\n${ANCESTOR}\n` };
    return ScriptedSpawner.notFound(command);
  });
  const fs = marked
    ? FileSystem.makeNoop({ readFileString: Effect.fn("BaselineFixture.readFileString")(() => Effect.succeed("{}")) })
    : FileSystem.makeNoop({});
  const fixturePath: Path.Path = {
    ...path,
    resolve: (...segments) => (A.length(segments) === 1 && segments[0] === "." ? root : path.resolve(...segments)),
  };
  const run = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    effect.pipe(
      provideBuilt(Git.layer.pipe(Layer.provide(spawner.layer))),
      provideSpawner(spawner),
      Effect.provideService(
        MainFeed,
        MainFeed.of({
          lookup: Effect.fn("BaselineFixture.unexpectedLookup")(() => Effect.die("unexpected hosted lookup")),
        })
      ),
      Effect.provideService(FileSystem.FileSystem, fs),
      Effect.provideService(Path.Path, fixturePath),
      Effect.provideService(HistoryStoreBackend, () => Layer.succeed(GateHistoryStore, store)),
      Effect.provideService(
        ConfigProvider.ConfigProvider,
        ConfigProvider.fromEnvRecord({
          BEEP_GATE_HISTORY: enabled ? "on" : "off",
          BEEP_GATE_HISTORY_FILE: `${root}/never-opened.sqlite`,
          GH_REPO: "example/repo",
        })
      )
    );
  return { store, spawner, run };
});

const baselinePlatform = Layer.mergeAll(Path.layer, Stdio.layerTest({}), TestTerminal.layer());

it.layer(baselinePlatform, { timeout: "60 seconds" })("hermetic baseline entry points", (it) => {
  it.effect("imports the requested gate and subject through baselineLines without opening a history file", () =>
    Effect.gen(function* () {
      const fixture = yield* baselineFixture(true, true);
      const transport = restRoutes(
        mainRoutes({ atMergeBase: atMergeBaseHit, listing: (name) => artifactNamed(name, 1) })
      );
      const program = baselineLines("test", "@beep/repo-cli", ["test-unit-shard-unit-e"]).pipe(
        provideBuilt(MainFeed.layer.pipe(Layer.provide(transport.layer)))
      );
      const lines = yield* fixture.run(program);
      assertTrue(A.some(lines, Str.includes("1 report(s)")));
      const runs = yield* fixture.store.runs(HistoryRunsQuery.make({ gate: "test", subject: "@beep/repo-cli" }));
      strictEqual(runs.length, 1);
      strictEqual(runs[0]?.branch, "main");
      strictEqual(runs[0]?.origin, "hosted");
      strictEqual(transport.calls.length, 3);
      assertTrue(A.some(fixture.spawner.spawns, (spawn) => A.contains(spawn.args, "--max-count=101")));
    })
  );

  it.effect(
    "runs the baseline subcommand callback with scripted authentication and an intercepted HTTP transport",
    () =>
      Effect.gen(function* () {
        const fixture = yield* baselineFixture(true, true);
        const transport = restRoutes(
          mainRoutes({ atMergeBase: atMergeBaseHit, listing: (name) => artifactNamed(name, 1) })
        );
        const command = Command.runWith(gateCommand, { version: "0.0.0" });
        yield* fixture
          .run(command(["baseline", "test", "--subject", "@beep/repo-cli", "--job", "test-unit-shard-unit-e"]))
          .pipe(Effect.provideService(GithubTransportFetch, O.some(transport.fetch)));
        const printed = yield* TestConsole.logLines;
        assertTrue(A.some(printed, (line) => Str.includes("1 report(s)")(`${line}`)));
        const runs = yield* fixture.store.runs(HistoryRunsQuery.make({ gate: "test", subject: "@beep/repo-cli" }));
        strictEqual(runs.length, 1);
        strictEqual(transport.calls.length, 3);
        assertTrue(
          A.some(fixture.spawner.spawns, (spawn) => spawn.command === "gh" && A.join(spawn.args, " ") === "auth token")
        );
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("reports no repository without invoking Git, transport or history", () =>
    Effect.gen(function* () {
      const fixture = yield* baselineFixture(false, true);
      const error = yield* fixture
        .run(baselineLines("test", "@beep/repo-cli", ["test-unit-shard-unit-e"]))
        .pipe(Effect.flip);
      strictEqual(error.message, "No repository for the baseline import.");
      strictEqual(fixture.spawner.spawns.length, 0);
    })
  );

  it.effect("returns the disabled-store notice before the hosted lookup", () =>
    Effect.gen(function* () {
      const fixture = yield* baselineFixture(true, false);
      const lines = yield* fixture.run(baselineLines("test", "@beep/repo-cli", ["test-unit-shard-unit-e"]));
      deepStrictEqual(lines, ["no history store for this checkout"]);
      strictEqual(fixture.spawner.spawns.length, 0);
    })
  );

  it.effect("rejects invalid job arguments at the schema boundary before transport", () =>
    Effect.gen(function* () {
      const fixture = yield* baselineFixture(true, true);
      const error = yield* fixture.run(baselineLines("test", "@beep/repo-cli", ["not/a/job"])).pipe(Effect.flip);
      assertInclude(error.message, "Invalid hosted baseline request.");
      assertTrue(A.every(fixture.spawner.spawns, (spawn) => spawn.command === "git"));
    })
  );
});

describe("main feed lookup", () => {
  it("accepts the grouped job suffixes uploaded by hosted main", () => {
    assertTrue(S.is(FeedJobKey)("test-unit-shard-repo-cli-1+repo-cli-6"));
  });

  it.effect("returns main's reports at the merge base in three REST requests, red reports included", () => {
    const transport = restRoutes(
      mainRoutes({ atMergeBase: atMergeBaseHit, listing: (name) => artifactNamed(name, 14763290472) })
    );
    return Effect.gen(function* () {
      const found = yield* lookupMainFeed(request());
      const result = hitOf(found);
      strictEqual(result.distance, 0);
      strictEqual(result.sha, MERGE_BASE);
      strictEqual(result.runId, 45042981200);
      strictEqual(result.runAttempt, 2);
      strictEqual(result.requests, 3);
      assertTrue(result.requests <= 5);
      strictEqual(transport.calls.length, 3);
      assertTrue(A.every(transport.calls, (url) => !Str.includes("graphql")(url.pathname)));
      const runs = transport.calls[0]!;
      deepStrictEqual(
        [
          runs.searchParams.get("head_sha"),
          runs.searchParams.get("event"),
          runs.searchParams.get("status"),
          runs.searchParams.get("branch"),
        ],
        [MERGE_BASE, "push", "completed", "main"]
      );
      strictEqual(transport.calls[1]!.searchParams.get("name"), "task-outcomes-45042981200-2-test-unit-shard-unit-e");
      const job = result.jobs[0]!;
      strictEqual(job.artifact, "task-outcomes-45042981200-2-test-unit-shard-unit-e");
      deepStrictEqual(
        A.map(job.reports, (found) => [found.entry.gate, found.record.report.outcome]),
        [
          ["check", "all-pass"],
          ["test", "some-fail"],
        ]
      );
      const red = job.reports[1]!;
      strictEqual(red.record.report.items.length, 2);
      assertSome(red.logBytes, 180);
      assertNone(job.reports[0]!.logBytes);
      deepStrictEqual(result.missing, []);
    }).pipe(provideBuilt(transport.layer));
  });

  it.effect("AC-H7 imports the downloaded ancestor artifact and labels the same failing item red-on-main", () => {
    const transport = restRoutes(mainRoutes({ atMergeBase: runsAtMergeBase, onBranch: runsOnBranch }));
    return Effect.gen(function* () {
      const result = yield* lookupMainFeed(request({ gates: ["test"] }));
      const receipt = yield* importMainBaseline(MERGE_BASE, result);
      assertTrue(A.some(receipt, Str.includes("1 report(s)")));
      const source = hitOf(result).jobs[0]!.reports[0]!.record.report;
      const report = GateReport.make({
        ...source,
        runId: "lane-red",
        startedAt: DateTime.makeUnsafe(2000),
        inputFingerprint: "lane-input",
        branch: O.some("feature/a"),
      });
      const store = yield* GateHistoryStore;
      const answer = yield* store.answer(
        report,
        HistoryScope.make({ branch: "feature/a", mergeBase: O.some(MERGE_BASE) })
      );
      deepStrictEqual(R.values(answer.labels), ["red-on-main", "red-on-main"]);
      assertNone(answer.baseline);
      assertSome(answer.baselineDistance, 4);
    }).pipe(provideBuilt(Layer.merge(transport.layer, GateHistoryStore.layerMemory())));
  });

  it.effect("continues past a main run without the requested subject and keeps the original distance", () =>
    Effect.gen(function* () {
      const seen = yield* Ref.make(A.empty<string>());
      const look = MainFeed.of({
        lookup: Effect.fn("MainFeed.lookup")((input) => {
          const report = gateReport({
            gate: "test",
            subject: input.mergeBase === MERGE_BASE ? "other" : "@beep/repo-cli",
            messages: ["red"],
          });
          return Ref.update(seen, A.append(input.mergeBase)).pipe(
            Effect.as(
              MainFeedResult.cases.MainFeedHit.make({
                sha: input.mergeBase,
                distance: 0,
                runId: 1,
                runAttempt: 1,
                requests: 3,
                missing: [],
                jobs: [
                  {
                    job: "test-unit-shard-unit-e",
                    artifact: "a",
                    reports: [
                      {
                        entry: packageEntry({ packageDir: PACKAGE, gate: "test", subject: report.subject }),
                        record: { generatedAt: DateTime.makeUnsafe(0), report },
                        logBytes: O.none(),
                      },
                    ],
                  },
                ],
              })
            )
          );
        }),
      });
      const result = yield* lookupSubjectBaseline(request({ ancestors: [ANCESTOR] }), "@beep/repo-cli").pipe(
        Effect.provideService(MainFeed, look)
      );
      const hit = hitOf(result);
      strictEqual(hit.distance, 1);
      strictEqual(hit.requests, 6);
      strictEqual(hit.sha, ANCESTOR);
      const calls = yield* Ref.get(seen);
      deepStrictEqual(calls, [MERGE_BASE, ANCESTOR]);
      const miss = yield* lookupSubjectBaseline(request({ ancestors: [] }), "missing").pipe(
        Effect.provideService(MainFeed, look)
      );
      strictEqual(miss._tag, "MainFeedMiss");
    })
  );

  it.effect("returns an explicit missing-baseline receipt and names absent artifacts without inventing runs", () =>
    Effect.gen(function* () {
      const store = yield* GateHistoryStore;
      const miss = yield* importMainBaseline(
        MERGE_BASE,
        MainFeedResult.cases.MainFeedMiss.make({ reason: "no-main-run", requests: 2 })
      );
      deepStrictEqual(miss, [`no main baseline for ${MERGE_BASE}`]);
      const empty = yield* importMainBaseline(
        MERGE_BASE,
        MainFeedResult.cases.MainFeedHit.make({
          sha: MERGE_BASE,
          distance: 0,
          runId: 7,
          runAttempt: 1,
          requests: 2,
          jobs: [],
          missing: ["gone"],
        })
      );
      assertTrue(A.some(empty, Str.includes("0 report(s)")));
      assertTrue(A.contains(empty, "no hosted artifact for gone"));
      const runs = yield* store.runs(HistoryRunsQuery.make({ gate: "test", subject: "@beep/repo-cli" }));
      deepStrictEqual(runs, []);
    }).pipe(provideBuilt(GateHistoryStore.layerMemory()))
  );

  it.effect("propagates a feed miss with its request count instead of continuing the ancestor walk", () =>
    Effect.gen(function* () {
      const seen = yield* Ref.make(0);
      const feed = MainFeed.of({
        lookup: Effect.fn("MainFeed.lookup")(() =>
          Ref.update(seen, (n) => n + 1).pipe(
            Effect.as(MainFeedResult.cases.MainFeedMiss.make({ reason: "no-main-run", requests: 2 }))
          )
        ),
      });
      const result = yield* lookupSubjectBaseline(request(), "@beep/repo-cli").pipe(
        Effect.provideService(MainFeed, feed)
      );
      deepStrictEqual(result, MainFeedResult.cases.MainFeedMiss.make({ reason: "no-main-run", requests: 2 }));
      const count = yield* Ref.get(seen);
      strictEqual(count, 1);
    })
  );

  it.effect("exhausts at most the configured ancestor bound when every artifact lacks a matching report", () =>
    Effect.gen(function* () {
      const ancestors = A.makeBy(105, (index) => Str.padStart(40, "0")(`${index + 1}`));
      const seen = yield* Ref.make(A.empty<MainFeedRequest>());
      const feed = MainFeed.of({
        lookup: Effect.fn("MainFeed.lookup")((input) =>
          Ref.update(seen, A.append(input)).pipe(
            Effect.as(
              MainFeedResult.cases.MainFeedHit.make({
                sha: input.mergeBase,
                distance: 0,
                runId: 7,
                runAttempt: 1,
                requests: 2,
                jobs: [],
                missing: ["gone"],
              })
            )
          )
        ),
      });
      const result = yield* lookupSubjectBaseline(request({ ancestors }), "@beep/repo-cli").pipe(
        Effect.provideService(MainFeed, feed)
      );
      deepStrictEqual(result, MainFeedResult.cases.MainFeedMiss.make({ reason: "no-main-run", requests: 202 }));
      const calls = yield* Ref.get(seen);
      strictEqual(calls.length, 101);
      strictEqual(calls[100]?.mergeBase, ancestors[99]);
      deepStrictEqual(calls[100]?.ancestors, []);
    })
  );

  it.effect("refuses a matching index subject whose decoded record belongs to another subject", () =>
    Effect.gen(function* () {
      const report = gateReport({ gate: "test", subject: "other", messages: [] });
      const feed = MainFeed.of({
        lookup: Effect.fn("MainFeed.lookup")(() =>
          Effect.succeed(
            MainFeedResult.cases.MainFeedHit.make({
              sha: MERGE_BASE,
              distance: 0,
              runId: 7,
              runAttempt: 1,
              requests: 3,
              missing: [],
              jobs: [
                {
                  job: "test-unit-shard-unit-e",
                  artifact: "a",
                  reports: [
                    { entry: testEntry, record: { generatedAt: DateTime.makeUnsafe(0), report }, logBytes: O.none() },
                  ],
                },
              ],
            })
          )
        ),
      });
      const result = yield* lookupSubjectBaseline(request({ ancestors: [] }), "@beep/repo-cli").pipe(
        Effect.provideService(MainFeed, feed)
      );
      strictEqual(result._tag, "MainFeedMiss");
    })
  );

  it.effect("refuses a feed index mismatch without writing that report", () =>
    Effect.gen(function* () {
      const source = gateReport({ gate: "test", subject: "@beep/repo-cli", messages: ["red"] });
      const writes = yield* Ref.make(0);
      const store = yield* GateHistoryStore;
      const bad = MainFeedResult.cases.MainFeedHit.make({
        sha: MERGE_BASE,
        distance: 0,
        runId: 1,
        runAttempt: 1,
        requests: 0,
        missing: [],
        jobs: [
          {
            job: "test-unit-shard-unit-e",
            artifact: "a",
            reports: [
              {
                entry: checkEntry,
                record: { generatedAt: DateTime.makeUnsafe(0), report: source },
                logBytes: O.none(),
              },
            ],
          },
        ],
      });
      const error = yield* importMainBaseline(MERGE_BASE, bad).pipe(
        Effect.provideService(GateHistoryStore, {
          ...store,
          importBaseline: Effect.fn("GateHistoryStore.importBaseline")(
            (...args: Parameters<typeof store.importBaseline>) =>
              Ref.update(writes, (n) => n + 1).pipe(Effect.andThen(store.importBaseline(...args)))
          ),
        }),
        Effect.flip
      );
      strictEqual(error._tag, "CiCommandError");
      const count = yield* Ref.get(writes);
      strictEqual(count, 0);
    }).pipe(provideBuilt(GateHistoryStore.layerMemory()))
  );

  it.effect("walks to the nearest first-parent ancestor with a run in four requests", () => {
    const transport = restRoutes(
      mainRoutes({
        atMergeBase: runsAtMergeBase,
        onBranch: runsOnBranch,
        listing: (name) => artifactNamed(name, 14763290472),
      })
    );
    return Effect.gen(function* () {
      const found = yield* lookupMainFeed(request({ gates: ["test"] }));
      const result = hitOf(found);
      strictEqual(result.sha, ANCESTOR);
      strictEqual(result.distance, 4);
      strictEqual(result.runId, 45042229032);
      strictEqual(result.requests, 4);
      strictEqual(transport.calls.length, 4);
      const listing = transport.calls[1]!;
      deepStrictEqual(
        [listing.searchParams.get("branch"), listing.searchParams.get("created"), listing.searchParams.has("head_sha")],
        ["main", "<=2026-11-22T11:40:12Z", false]
      );
      deepStrictEqual(
        A.map(result.jobs[0]!.reports, (found) => [found.entry.gate, found.record.report.reason]),
        [["test", "failed"]]
      );
    }).pipe(provideBuilt(transport.layer));
  });

  it.effect("misses when the merge base ran nothing and no ancestor was given", () => {
    const transport = restRoutes(mainRoutes({ atMergeBase: runsAtMergeBase }));
    return Effect.gen(function* () {
      const result = yield* lookupMainFeed(request({ ancestors: [] }));
      deepStrictEqual(result, MainFeedResult.cases.MainFeedMiss.make({ reason: "no-main-run", requests: 1 }));
    }).pipe(provideBuilt(transport.layer));
  });

  it.effect(
    "misses when no ancestor in the one page has a run, and lists without a bound when the merge base has none",
    () => {
      const transport = restRoutes(mainRoutes({ atMergeBase: { workflow_runs: [] }, onBranch: runsOnBranch }));
      return Effect.gen(function* () {
        const result = yield* lookupMainFeed(request({ ancestors: [filler(7), filler(8)] }));
        deepStrictEqual(result, MainFeedResult.cases.MainFeedMiss.make({ reason: "no-main-run", requests: 2 }));
        assertTrue(!transport.calls[1]!.searchParams.has("created"));
      }).pipe(provideBuilt(transport.layer));
    }
  );

  it.effect("names jobs without an artifact, reads v1 artifacts as no reports, and spends two requests per job", () => {
    const transport = restRoutes(
      mainRoutes({
        atMergeBase: { workflow_runs: [{ ...atMergeBaseHit.workflow_runs[1]!, run_attempt: undefined }] },
        listing: (name) =>
          Str.endsWith("-gone")(name)
            ? { total_count: 0, artifacts: [] }
            : Str.endsWith("-expired")(name)
              ? artifactNamed(name, 3, true)
              : Str.endsWith("-sast-single")(name)
                ? artifactNamed(name, 2)
                : artifactNamed(name, 1),
        zip: (id) => (id === "2" ? zipSync({ "record.json": bytes(v1Json("SAST")) }) : unitE),
      })
    );
    return Effect.gen(function* () {
      const found = yield* lookupMainFeed(
        request({ jobs: ["test-unit-shard-unit-e", "gone", "sast-single", "lint-expired"], gates: ["test"] })
      );
      const result = hitOf(found);
      deepStrictEqual(
        A.map(result.jobs, (job) => [job.job, job.reports.length]),
        [
          ["test-unit-shard-unit-e", 1],
          ["sast-single", 0],
        ]
      );
      deepStrictEqual(result.missing, ["gone", "lint-expired"]);
      strictEqual(result.runAttempt, 1);
      strictEqual(transport.calls[1]!.searchParams.get("name"), "task-outcomes-45042981200-1-test-unit-shard-unit-e");
      strictEqual(result.requests, 1 + 2 + 1 + 2 + 1);
    }).pipe(provideBuilt(transport.layer));
  });

  it.effect("fails with a CiCommandError when GitHub refuses", () => {
    const transport = restRoutes(() => ({ json: { message: "Server Error" }, status: 500 }));
    return Effect.gen(function* () {
      const error = yield* Effect.flip(lookupMainFeed(request()));
      strictEqual(error._tag, "CiCommandError");
      assertInclude(error.message, "main's gate reports");
    }).pipe(provideBuilt(transport.layer));
  });

  it.effect("serves the lookup through the MainFeed service", () => {
    const transport = restRoutes(mainRoutes({ atMergeBase: runsAtMergeBase }));
    return Effect.gen(function* () {
      const feed = yield* MainFeed;
      const result = yield* feed.lookup(request({ ancestors: [] }));
      strictEqual(result._tag, "MainFeedMiss");
    }).pipe(provideBuilt(Layer.provide(MainFeed.layer, transport.layer)));
  });
});

const CENTRAL_DIRECTORY_SIGNATURE = 0x02014b50;
const CENTRAL_ORIGINAL_SIZE_OFFSET = 24;

describe("feed artifact reader", () => {
  it.effect("refuses a body that is not a zip, and a zip with no task-outcome record", () =>
    Effect.gen(function* () {
      const notZip = yield* Effect.flip(readFeedArchive(bytes("not a zip"), "a", () => true));
      assertInclude(notZip.message, "is not a zip archive");
      const noRecord = yield* Effect.flip(
        readFeedArchive(
          zipSync({ "notes.json": bytes('{"note":1}'), ".beep/gates/test/1.json": bytes(redRecord) }),
          "b",
          () => true
        )
      );
      assertInclude(noRecord.message, "holds no task-outcome record");
      const padding = bytes(Str.repeat(1024 * 1024)(" "));
      const bomb = yield* Effect.flip(
        readFeedArchive(
          zipSync({
            "record.json": bytes(v1Json("SAST")),
            ...R.fromEntries(A.makeBy(8, (index) => [`pad-${index}.json`, padding] as const)),
          }),
          "bomb",
          () => true
        )
      );
      assertInclude(bomb.message, "declares more than 8388608 bytes of JSON entries");
    })
  );

  it.effect("reads stored entries from their local headers whatever the central directory declares", () =>
    Effect.gen(function* () {
      const payload = bytes(Str.repeat(600 * 1024)(" "));
      const zip = zipSync({
        "record.json": bytes(v1Json("SAST")),
        ...R.fromEntries(A.makeBy(3, (index) => [`pad-${index}.json`, [payload, { level: 0 }]] as const)),
      });
      const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
      const centralHeaders = A.filter(
        A.makeBy(zip.byteLength - 4, (offset) => offset),
        (offset) => view.getUint32(offset, true) === CENTRAL_DIRECTORY_SIGNATURE
      );
      A.forEach(centralHeaders, (offset) => view.setUint32(offset + CENTRAL_ORIGINAL_SIZE_OFFSET, 2, true));
      strictEqual(centralHeaders.length, 4);
      const feed = yield* readFeedArchive(zip, "stored", () => true);
      strictEqual(feed.record.job, "SAST");
    })
  );

  it.effect("lists an indexed record that is missing or not a gate record as unreadable", () =>
    Effect.gen(function* () {
      const broken = feedZip({
        recordJson: v2Json({ job: "Lint", reports: [testEntry, checkEntry] }),
        files: {
          [testEntry.record]: '{"version":"gate-report/v2"}',
        },
      });
      const feed = yield* readFeedArchive(broken.buffer as ArrayBuffer, "c", () => true);
      deepStrictEqual(feed.unreadable, [testEntry.record, checkEntry.record]);
      deepStrictEqual(feed.reports, []);
      strictEqual(feed.record.job, "Lint");
    })
  );

  it.effect("refuses an expired or oversized artifact before any request", () => {
    const transport = restRoutes(() => ({ json: {} }));
    return Effect.gen(function* () {
      const ref = (expired: boolean, size: number) =>
        FeedArtifactRef.make({ id: 1, name: "task-outcomes-1-1-x", expired, size_in_bytes: size });
      const expired = yield* Effect.flip(downloadFeedArtifact(ref(true, 1), () => true));
      const oversized = yield* Effect.flip(downloadFeedArtifact(ref(false, FEED_ARTIFACT_BYTES_MAX + 1), () => true));
      assertInclude(expired.message, "expired");
      assertInclude(oversized.message, `${FEED_ARTIFACT_BYTES_MAX}`);
      strictEqual(transport.calls.length, 0);
      const failed = yield* pipe(
        downloadFeedArtifact(ref(false, 1), () => true),
        Effect.flip,
        provideBuilt(restRoutes(() => ({ json: {}, status: 500 })).layer)
      );
      assertInclude(failed.message, "Failed to download artifact");
    }).pipe(provideBuilt(transport.layer));
  });
});
