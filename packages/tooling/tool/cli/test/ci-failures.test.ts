import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import {
  boundFailingRegion,
  CiFailuresTarget,
  CiRunJob,
  CiRunLogCharsMax,
  ciFailuresCommand,
  FAILED_JOB_ARTIFACT_DOWNLOADS_MAX,
  FeedArtifactRanking,
  FeedArtifactRef,
  printCiFailures,
  rankFeedArtifacts,
  runCiFailures,
} from "@beep/repo-cli/commands/Ci";
import { RecordTarget } from "@beep/repo-gate-record/GatePaths";
import { GateRecordStore } from "@beep/repo-gate-record/GateRecordStore";
import { agentBudget } from "@beep/repo-gate-run/GateConsole";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { describe, it } from "@effect/vitest";
import { assertInclude, assertTrue, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as Stdio from "effect/Stdio";
import * as Str from "effect/String";
import * as Terminal from "effect/Terminal";
import * as TestConsole from "effect/testing/TestConsole";
import { zipSync } from "fflate";
import recordedJobs from "./fixtures/ci-gate-reports/run-jobs.json" with { type: "json" };
import {
  bytes,
  erroredLaneReport,
  feedZip,
  gateRecordJson,
  gateReport,
  packageEntry,
  v1Json,
  v2Json,
} from "./support/FeedFixtures.ts";
import { provideBuilt, restRoutes, routeTable } from "./support/RestRoutes.ts";
import { provideSpawner } from "./support/ScriptedProcess.ts";
import type { RestReply } from "./support/RestRoutes.ts";

const RUN = 45042229032;
const HEAD = "4e3343774cc5a1b2c3d4e5f6a7b8c9d0e1f2a3b4";
const PACKAGE = "packages/tooling/tool/cli";

const runWire = (id: number, overrides: Record<string, unknown> = {}) => ({
  id,
  name: "Check",
  workflow_id: 180254693,
  head_sha: HEAD,
  head_branch: "feat/demo",
  status: "completed",
  conclusion: "failure",
  created_at: "2026-11-22T10:58:03Z",
  run_attempt: 2,
  ...overrides,
});

const testEntry = packageEntry({ packageDir: PACKAGE, gate: "test", subject: "@beep/repo-cli" });
const reportedZip = feedZip({
  recordJson: v2Json({ job: "Test Unit (repo-cli-8)", reports: [testEntry] }),
  files: {
    [testEntry.record]: gateRecordJson(
      gateReport({ gate: "test", subject: "@beep/repo-cli", messages: ["expected 2 to be 3"] })
    ),
    [testEntry.log]: "raw\n",
  },
});

const artifact = (id: number, name: string, expired = false) => ({
  id,
  name,
  expired,
  size_in_bytes: 512,
});

const stamped = (lines: ReadonlyArray<string>) =>
  A.join(
    A.map(lines, (line) => `2026-11-22T10:40:00.0000000Z ${line}`),
    "\n"
  );
const boundedEndpointLog = stamped([
  "##[group]Run bun install",
  "installed",
  "##[group]Run bun run beep ci lane test-integration",
  "Error: connect ECONNREFUSED 127.0.0.1:5432",
  "##[error]Process completed with exit code 1.",
  "Post job cleanup.",
]);
const unboundedEndpointLog = stamped(["##[group]Run checks", "no marker here"]);

const ghLogFailed = A.join(
  [
    "Lint (lint-2)\tRun lane\t2026-11-22T10:05:00.0000000Z lint: packages/a/src/x.ts:3:1 noUnusedVariables",
    "Lint (lint-2)\tRun lane\t2026-11-22T10:05:01.0000000Z ##[error]Process completed with exit code 1.",
  ],
  "\n"
);

const isPath = (suffix: string) => (url: URL) => Str.endsWith(suffix)(url.pathname);

const zipIdOf = (url: URL): string => Str.split(url.pathname, "/").at(-2) ?? "";

const zipReply = (zips: Record<string, Uint8Array>, id: string): RestReply =>
  id in zips ? { zip: zips[id]! } : { text: "not a zip" };

const runRoutes = (options: {
  readonly jobs: unknown;
  readonly artifacts: ReadonlyArray<unknown>;
  readonly zips: Record<string, Uint8Array>;
}) =>
  routeTable([
    [isPath(`/actions/runs/${RUN}`), () => ({ json: runWire(RUN) })],
    [isPath("/jobs"), () => ({ json: options.jobs })],
    [isPath("/artifacts"), () => ({ json: { total_count: options.artifacts.length, artifacts: options.artifacts } })],
    [isPath("/zip"), (url) => zipReply(options.zips, zipIdOf(url))],
    [isPath("/actions/jobs/104/logs"), () => ({ text: boundedEndpointLog })],
    [isPath("/actions/jobs/106/logs"), () => ({ text: unboundedEndpointLog })],
  ]);

const ghSpawner = (answers: Record<string, { readonly stdout: string; readonly exit: number }>) =>
  ScriptedSpawner.make((_command, args) => {
    const job = args[3] ?? "";
    return answers[job] ?? { exit: 1, stderr: "run is still in progress; logs will be available when it is complete" };
  });

const coverageReport = [
  "[coverage-ratchet] coverage regression(s) detected:",
  "  - @beep/repo-cli (packages/tooling/tool/cli/src/commands/Palantiri/Palantiri.service.ts) branches: 96.42 < 100",
  "    uncovered branches at packages/tooling/tool/cli/src/commands/Palantiri/Palantiri.service.ts:41-42,60",
];

const laneEndpointLog = (printed: ReadonlyArray<string>) =>
  stamped([
    "##[group]Run bun install",
    "installed",
    "##[group]Run bun run beep ci lane coverage",
    ...printed,
    "##[error]Process completed with exit code 1.",
    "Post job cleanup.",
  ]);

const erroredLaneJob = { id: 109, name: "Heavy / Coverage", status: "completed", conclusion: "failure", steps: [] };

const erroredLaneEntry = packageEntry({ packageDir: PACKAGE, gate: "lane", subject: "coverage" });

const erroredLaneZip = feedZip({
  recordJson: v2Json({ job: "Heavy / Coverage", reports: [erroredLaneEntry] }),
  files: {
    [erroredLaneEntry.record]: gateRecordJson(
      erroredLaneReport({ lane: "coverage", message: "[ci] base c93834a9: first parent" })
    ),
    [erroredLaneEntry.log]: "raw\n",
  },
});

const erroredLaneRoutes = (endpoint: (url: URL) => RestReply) => {
  const listed = runRoutes({
    jobs: { total_count: 1, jobs: [erroredLaneJob] },
    artifacts: [artifact(1, `task-outcomes-${RUN}-2-heavy-coverage-single`)],
    zips: { "1": erroredLaneZip },
  });
  return restRoutes((url) => (isPath("/actions/jobs/109/logs")(url) ? endpoint(url) : listed(url)));
};

const printedFor = Effect.fnUntraced(function* (prefix: string) {
  const fs = yield* FileSystem.FileSystem;
  const temp = yield* fs.makeTempDirectoryScoped({ prefix });
  const root = yield* fs.realPath(temp);
  return yield* printCiFailures(root, CiFailuresTarget.cases.RunTarget.make({ runId: RUN }));
});

const unslicedGhLog = (printed: ReadonlyArray<string>) =>
  A.join(
    A.map(printed, (line) => `Heavy / Coverage\tUNKNOWN STEP\t2026-12-24T13:26:51.0000000Z ${line}`),
    "\n"
  );

const lineOf = (lines: ReadonlyArray<string>, needle: string): number =>
  O.getOrElse(A.findFirstIndex(lines, Str.includes(needle)), () => -1);

const CommandSupport = Layer.mergeAll(
  Stdio.layerTest({ stdinIsTerminal: Effect.succeed(false), stdoutIsTerminal: Effect.succeed(false) }),
  Layer.succeed(
    Terminal.Terminal,
    Terminal.make({
      columns: Effect.succeed(80),
      rows: Effect.succeed(24),
      size: Effect.die("unused"),
      readInput: Effect.die("unused"),
      readLine: Effect.die("unused"),
      display: () => Effect.void,
    })
  )
);

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, CommandSupport), { timeout: "60 seconds" })(
  "ci failures",
  (it) => {
    it.effect("names Laws when the hosted lint-policy job fails", () => {
      const transport = restRoutes(
        runRoutes({
          jobs: { total_count: 1, jobs: [{ ...erroredLaneJob, name: "Laws" }] },
          artifacts: [artifact(1, `task-outcomes-${RUN}-2-laws-lint-policy`)],
          zips: {
            "1": feedZip({
              recordJson: v2Json({ job: "Laws", reports: [testEntry] }),
              files: {
                [testEntry.record]: gateRecordJson(
                  gateReport({ gate: "test", subject: "@beep/repo-cli", messages: ["expected 2 to be 3"] })
                ),
                [testEntry.log]: "raw\n",
              },
            }),
          },
        })
      );
      return Effect.gen(function* () {
        const lines = yield* printedFor("beep-ci-failures-laws-");
        assertInclude(A.join(lines, "\n"), "== job Laws");
      }).pipe(provideSpawner(ghSpawner({})), provideBuilt(transport.layer));
    });

    it.effect("prints reports for a reported job, the bounded region for the others, and records the run", () => {
      const transport = restRoutes(
        runRoutes({
          jobs: recordedJobs,
          artifacts: [
            artifact(1, `task-outcomes-${RUN}-2-test-unit-shard-repo-cli-8`),
            artifact(2, `task-outcomes-${RUN}-2-lint-shard-lint-2`),
            artifact(3, `task-outcomes-${RUN}-2-test-integration-shard-integration-1`),
            artifact(4, `task-outcomes-${RUN}-1-test-unit-shard-repo-cli-8`),
            artifact(5, `task-outcomes-${RUN}-2-docs-policy-single`, true),
            artifact(6, `turbo-summary-verify-lint`),
          ],
          zips: { "1": reportedZip, "2": zipSync({ "record.json": bytes(v1Json("Lint (lint-2)")) }) },
        })
      );
      const spawner = ghSpawner({ "103": { stdout: ghLogFailed, exit: 0 } });
      return Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const temp = yield* fs.makeTempDirectoryScoped({ prefix: "beep-ci-failures-" });
        const root = yield* fs.realPath(temp);
        const lines = yield* printCiFailures(root, CiFailuresTarget.cases.RunTarget.make({ runId: RUN }));
        const text = A.join(lines, "\n");
        assertInclude(
          lines[0]!,
          `run ${RUN} attempt 2 (Check) at ${HEAD}: 4 failed jobs; record .beep/gates/run/${RUN}-2.json`
        );
        assertInclude(text, `reports: artifact task-outcomes-${RUN}-2-test-unit-shard-repo-cli-8 (no log fetched)`);
        assertInclude(text, "expected 2 to be 3");
        assertTrue(A.every(spawner.spawns, (spawn) => spawn.args[3] !== "102"));
        assertTrue(A.every(transport.calls, (url) => !Str.includes("/jobs/102/")(url.pathname)));
        const lint = A.drop(lines, lineOf(lines, "== job Lint (lint-2)"));
        assertInclude(lint[1]!, "run Check #45042229032");
        assertInclude(lint[2]!, "noUnusedVariables");
        strictEqual(lint[1], lint[5]);
        assertInclude(
          lint[4]!,
          `saved log (failing steps only (gh run view --log-failed)): .beep/gates/run/${RUN}-2.log (`
        );
        const integration = A.drop(lines, lineOf(lines, "== job Test Integration"));
        assertInclude(integration[2]!, "Run bun run beep ci lane test-integration");
        assertInclude(text, "ECONNREFUSED");
        assertTrue(!Str.includes("installed")(text));
        assertInclude(
          text,
          "Docs Policy: the failing step could not be bounded; the last step before cleanup is likely it:"
        );
        assertInclude(text, "Run checks\nno marker here\nsaved log (whole job log): .beep/gates/run/");
        const store = yield* GateRecordStore.make(root);
        const record = yield* store.readRecord(RecordTarget.cases.RootTarget.make({ gate: "run", runId: `${RUN}-2` }));
        strictEqual(record.report.gate, "run");
        strictEqual(record.report.units.length, 6);
        const saved = yield* fs.readFileString(path.join(root, `.beep/gates/run/${RUN}-2.log`));
        assertInclude(saved, "==> job Lint (lint-2) (103): failing steps only (gh run view --log-failed)\n");
        assertInclude(saved, "==> job Test Integration (integration-1) (104): whole job log\n");
        assertInclude(saved, "installed");
        assertInclude(saved, "no marker here");
        assertTrue(!Str.includes("==> job Test Unit")(saved));
        assertTrue(A.every(transport.calls, (url) => !Str.includes("graphql")(url.pathname)));
        deepStrictEqual(
          A.map(A.filter(transport.calls, isPath("/zip")), (url) => url.pathname),
          [
            "/repos/example/repo/actions/artifacts/1/zip",
            "/repos/example/repo/actions/artifacts/3/zip",
            "/repos/example/repo/actions/artifacts/2/zip",
          ]
        );
      }).pipe(provideSpawner(spawner), provideBuilt(transport.layer));
    });

    it.effect(
      "reads a pull request's newest failed runs past a green one of the same second, stops downloading once every job is joined, and says when a log is unreadable",
      () => {
        const jobs = {
          total_count: 1,
          jobs: [
            {
              id: 201,
              name: "Test Unit (unit-a)",
              status: "completed",
              conclusion: "failure",
              steps: [{ name: "Run lane", status: "completed", conclusion: "failure", number: 1 }],
            },
          ],
        };
        const quietJobs = {
          total_count: 1,
          jobs: [{ id: 301, name: "Build", status: "completed", conclusion: "success", steps: [] }],
        };
        const transport = restRoutes((url) => {
          if (isPath("/pulls/77")(url)) return { json: { head: { sha: HEAD } } };
          if (isPath("/actions/runs")(url)) {
            return {
              json: {
                workflow_runs: [
                  runWire(500, { created_at: "2026-11-22T09:00:00Z" }),
                  runWire(502, { created_at: "2026-11-22T10:00:00Z", conclusion: "success" }),
                  runWire(501, { created_at: "2026-11-22T10:00:00Z" }),
                  runWire(600, { workflow_id: 2, conclusion: "success" }),
                  runWire(700, {
                    workflow_id: 3,
                    conclusion: null,
                    status: "in_progress",
                    run_attempt: undefined,
                    name: null,
                    head_branch: "",
                  }),
                ],
              },
            };
          }
          if (isPath("/runs/501/jobs")(url)) return { json: jobs };
          if (isPath("/runs/700/jobs")(url)) return { json: quietJobs };
          if (isPath("/artifacts")(url)) {
            return {
              json: {
                total_count: 2,
                artifacts: [
                  artifact(11, "task-outcomes-501-2-test-unit-shard-unit-a"),
                  artifact(12, "task-outcomes-501-2-test-unit-shard-unit-b"),
                ],
              },
            };
          }
          if (isPath("/artifacts/11/zip")(url)) {
            return { zip: feedZip({ recordJson: v2Json({ job: "Test Unit (unit-a)", reports: [] }), files: {} }) };
          }
          return { json: { message: "Not Found" }, status: 404 };
        });
        const spawner = ghSpawner({});
        return Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const temp = yield* fs.makeTempDirectoryScoped({ prefix: "beep-ci-failures-pr-" });
          const root = yield* fs.realPath(temp);
          const lines = yield* printCiFailures(root, CiFailuresTarget.cases.PullTarget.make({ number: 77 }));
          const text = A.join(lines, "\n");
          assertInclude(text, "run 501 attempt 2 (Check)");
          assertTrue(!Str.includes("run 500 ")(text));
          assertTrue(!Str.includes("run 502 ")(text));
          assertTrue(!Str.includes("run 600 ")(text));
          assertInclude(text, "run 700 attempt 1 (workflow 3) at");
          assertInclude(text, ": no failed job");
          assertInclude(text, "Test Unit (unit-a): no log yet (gh refused and the job log endpoint failed)");
          deepStrictEqual(
            A.map(A.filter(transport.calls, isPath("/zip")), (url) => url.pathname),
            ["/repos/example/repo/actions/artifacts/11/zip"]
          );
          assertTrue(!(yield* fs.exists(`${root}/.beep/gates/run/501-2.log`)));
          const recorded = yield* fs.exists(`${root}/.beep/gates/run/501-2.json`);
          assertTrue(recorded);
        }).pipe(provideSpawner(spawner), provideBuilt(transport.layer));
      }
    );

    it.effect(
      "reads a cancelled run that no newer run replaced and leaves out its jobs that no kill limit ended",
      () => {
        const cancelledJob = (
          id: number,
          name: string,
          steps: ReadonlyArray<unknown>,
          completedAt = "2026-12-24T12:07:01Z"
        ) => ({
          id,
          name,
          status: "completed",
          conclusion: "cancelled",
          started_at: "2026-12-24T12:00:00Z",
          completed_at: completedAt,
          steps,
        });
        const killedStep = { name: "Run lane", number: 2, status: "completed", conclusion: "cancelled" };
        const failedUpload = { name: "Upload coverage", number: 3, status: "completed", conclusion: "failure" };
        const stoppedJob = cancelledJob(
          4,
          "Stopped after two minutes",
          [killedStep, failedUpload],
          "2026-12-24T12:02:22Z"
        );
        const jobsOfRun = {
          501: [cancelledJob(1, "Repo Sanity", [killedStep]), cancelledJob(2, "Waiting for a runner", []), stoppedJob],
          700: [cancelledJob(3, "Never started", [])],
          800: [stoppedJob],
        };
        const transport = restRoutes((url) => {
          if (isPath("/pulls/78")(url)) return { json: { head: { sha: HEAD } } };
          if (isPath("/actions/runs")(url)) {
            return {
              json: {
                workflow_runs: [
                  runWire(501, { conclusion: "cancelled" }),
                  runWire(500, { conclusion: "cancelled" }),
                  runWire(600, { workflow_id: 2, conclusion: "cancelled" }),
                  runWire(601, { workflow_id: 2, conclusion: "success" }),
                  runWire(700, { workflow_id: 3, conclusion: "cancelled", name: "Heavy Admit" }),
                  runWire(800, { workflow_id: 4, conclusion: null, name: "Preview", status: "in_progress" }),
                ],
              },
            };
          }
          if (isPath("/runs/501/jobs")(url)) return { json: { total_count: 3, jobs: jobsOfRun[501] } };
          if (isPath("/runs/700/jobs")(url)) return { json: { total_count: 1, jobs: jobsOfRun[700] } };
          if (isPath("/runs/800/jobs")(url)) return { json: { total_count: 1, jobs: jobsOfRun[800] } };
          if (isPath("/artifacts")(url)) return { json: { total_count: 0, artifacts: [] } };
          return { json: { message: "Not Found" }, status: 404 };
        });
        return Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const temp = yield* fs.makeTempDirectoryScoped({ prefix: "beep-ci-failures-killed-" });
          const root = yield* fs.realPath(temp);
          const lines = yield* printCiFailures(root, CiFailuresTarget.cases.PullTarget.make({ number: 78 }));
          const text = A.join(lines, "\n");
          assertInclude(text, "run 501 attempt 2 (Check)");
          assertInclude(text, "1 failed job;");
          assertInclude(text, "== job Repo Sanity (1): cancelled");
          assertTrue(!Str.includes("Waiting for a runner")(text));
          assertTrue(!Str.includes("Stopped after two minutes")(text));
          const store = yield* GateRecordStore.make(root);
          const { report } = yield* store.readRecord(
            RecordTarget.cases.RootTarget.make({ gate: "run", runId: "501-2" })
          );
          deepStrictEqual(
            A.map(report.items, (item) => [item.unit, item.name, item.outcome]),
            [
              ["Repo Sanity", "Run lane", "failed"],
              ["Waiting for a runner", "job", "skipped"],
              ["Stopped after two minutes", "job", "skipped"],
            ]
          );
          assertInclude(text, "run 700 attempt 2 (Heavy Admit)");
          assertInclude(text, ": cancelled, and no job in it failed or ran to a kill limit");
          assertInclude(text, `run 800 attempt 2 (Preview) at ${HEAD}: no failed job`);
          assertTrue(!Str.includes("run 500 ")(text));
          assertTrue(!Str.includes("run 600 ")(text));
        }).pipe(provideSpawner(ghSpawner({})), provideBuilt(transport.layer));
      }
    );

    it.effect("says so when a pull request's head has no failed or running run", () => {
      const transport = restRoutes((url) =>
        isPath("/pulls/8")(url)
          ? { json: { head: { sha: HEAD } } }
          : { json: { workflow_runs: [runWire(1, { conclusion: "success" })] } }
      );
      return Effect.gen(function* () {
        const lines = yield* printCiFailures(".", CiFailuresTarget.cases.PullTarget.make({ number: 8 }));
        deepStrictEqual(lines, ["no failed or running workflow run at the pull request's head"]);
      }).pipe(provideSpawner(ghSpawner({})), provideBuilt(transport.layer));
    });

    it.effect("fails with a CiCommandError when the run or its jobs cannot be read", () =>
      Effect.gen(function* () {
        const run = CiFailuresTarget.cases.RunTarget.make({ runId: RUN });
        const refused = yield* printCiFailures(".", run).pipe(
          Effect.flip,
          provideBuilt(restRoutes(() => ({ json: {}, status: 500 })).layer)
        );
        assertInclude(refused.message, "workflow runs");
        const noJobs = yield* printCiFailures(".", run).pipe(
          Effect.flip,
          provideBuilt(
            restRoutes((url) => (isPath(`/runs/${RUN}`)(url) ? { json: runWire(RUN) } : { json: {}, status: 500 }))
              .layer
          )
        );
        assertInclude(noJobs.message, "jobs");
      }).pipe(provideSpawner(ghSpawner({})))
    );

    it.effect("reads the logs when the artifact listing fails, instead of failing the run", () => {
      const longLintLog = A.join(
        [
          ...A.makeBy(
            4000,
            (index) => `Lint (lint-2)\tRun lane\t2026-11-22T10:04:00.0000000Z line ${index} ${Str.repeat(80)("x")}`
          ),
          ghLogFailed,
        ],
        "\n"
      );
      const lintOnly = { total_count: 2, jobs: [recordedJobs.jobs[1], recordedJobs.jobs[2]] };
      const transport = restRoutes((url) =>
        isPath("/artifacts")(url)
          ? { json: { message: "Server Error" }, status: 500 }
          : runRoutes({ jobs: lintOnly, artifacts: [], zips: {} })(url)
      );
      return Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const temp = yield* fs.makeTempDirectoryScoped({ prefix: "beep-ci-failures-noart-" });
        const root = yield* fs.realPath(temp);
        const lines = yield* printCiFailures(root, CiFailuresTarget.cases.RunTarget.make({ runId: RUN }));
        const text = A.join(lines, "\n");
        assertInclude(text, "2 failed jobs");
        assertInclude(text, "Test Unit (repo-cli-8): no log yet");
        assertInclude(text, "noUnusedVariables");
        const section = A.drop(lines, lineOf(lines, "== job Lint"));
        assertTrue(A.reduce(section, 0, (sum, line) => sum + line.length + 1) <= agentBudget.maxChars);
        assertInclude(text, "earlier lines not shown");
        assertInclude(text, "saved log (failing steps only (gh run view --log-failed), truncated)");
      }).pipe(provideSpawner(ghSpawner({ "103": { stdout: longLintLog, exit: 0 } })), provideBuilt(transport.layer));
    });

    it.effect("reads a pull request's timed-out run and leaves its older cancelled run out", () => {
      const transport = restRoutes((url) =>
        isPath("/pulls/77")(url)
          ? { json: { head: { sha: HEAD } } }
          : isPath("/actions/runs")(url)
            ? {
                json: {
                  workflow_runs: [
                    runWire(RUN, { conclusion: "timed_out", workflow_id: 1 }),
                    runWire(7, { conclusion: "cancelled", workflow_id: 1 }),
                  ],
                },
              }
            : runRoutes({ jobs: { total_count: 0, jobs: [] }, artifacts: [], zips: {} })(url)
      );
      return Effect.gen(function* () {
        const lines = yield* printCiFailures(".", CiFailuresTarget.cases.PullTarget.make({ number: 77 }));
        deepStrictEqual(lines, [`run ${RUN} attempt 2 (Check) at ${HEAD}: no failed job`]);
      }).pipe(provideSpawner(ghSpawner({})), provideBuilt(transport.layer));
    });

    it.effect("reads a workflow's newest failed run beside the cancelled run that came after it", () => {
      const transport = restRoutes((url) => {
        if (isPath("/pulls/79")(url)) return { json: { head: { sha: HEAD } } };
        if (isPath("/actions/runs")(url))
          return { json: { workflow_runs: [runWire(9, { conclusion: "cancelled" }), runWire(8), runWire(7)] } };
        if (isPath("/jobs")(url)) return { json: { total_count: 0, jobs: [] } };
        return { json: { message: "Not Found" }, status: 404 };
      });
      return Effect.gen(function* () {
        const lines = yield* printCiFailures(".", CiFailuresTarget.cases.PullTarget.make({ number: 79 }));
        deepStrictEqual(lines, [
          `run 9 attempt 2 (Check) at ${HEAD}: cancelled, and no job in it failed or ran to a kill limit`,
          `run 8 attempt 2 (Check) at ${HEAD}: no failed job`,
        ]);
      }).pipe(provideSpawner(ghSpawner({})), provideBuilt(transport.layer));
    });

    it.effect(
      "reads the log of a job whose artifact indexes an unreadable report, and names what it could not read",
      () => {
        const lostEntry = packageEntry({ packageDir: "packages/lost", gate: "check", subject: "@beep/lost" });
        const partialZip = feedZip({
          recordJson: v2Json({ job: "Lint (lint-2)", reports: [testEntry, lostEntry] }),
          files: {
            [testEntry.record]: gateRecordJson(gateReport({ gate: "test", subject: "@beep/repo-cli", messages: [] })),
          },
        });
        const lintOnly = { total_count: 1, jobs: [recordedJobs.jobs[2]] };
        const transport = restRoutes(
          runRoutes({
            jobs: lintOnly,
            artifacts: [artifact(2, `task-outcomes-${RUN}-2-lint-shard-lint-2`)],
            zips: { "2": partialZip },
          })
        );
        return Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const temp = yield* fs.makeTempDirectoryScoped({ prefix: "beep-ci-failures-partial-" });
          const root = yield* fs.realPath(temp);
          const lines = yield* printCiFailures(root, CiFailuresTarget.cases.RunTarget.make({ runId: RUN }));
          const text = A.join(lines, "\n");
          assertInclude(
            text,
            `reports: artifact task-outcomes-${RUN}-2-lint-shard-lint-2 has 1 unreadable: ${lostEntry.record}; log read`
          );
          assertInclude(text, "test @beep/repo-cli");
          assertInclude(text, "noUnusedVariables");
          assertTrue(!Str.includes("(no log fetched)")(text));
        }).pipe(provideSpawner(ghSpawner({ "103": { stdout: ghLogFailed, exit: 0 } })), provideBuilt(transport.layer));
      }
    );

    it.effect(
      "reads the job log endpoint for a job whose gate reports all passed when gh prints no failing step",
      () => {
        const greenZip = feedZip({
          recordJson: v2Json({ job: "Repo Sanity", reports: [testEntry] }),
          files: {
            [testEntry.record]: gateRecordJson(gateReport({ gate: "test", subject: "@beep/repo-cli", messages: [] })),
            [testEntry.log]: "raw\n",
          },
        });
        const transport = restRoutes(
          runRoutes({
            jobs: {
              total_count: 1,
              jobs: [{ id: 104, name: "Repo Sanity", status: "completed", conclusion: "failure", steps: [] }],
            },
            artifacts: [artifact(1, `task-outcomes-${RUN}-2-verify-repo-sanity`)],
            zips: { "1": greenZip },
          })
        );
        return Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const temp = yield* fs.makeTempDirectoryScoped({ prefix: "beep-ci-failures-green-" });
          const root = yield* fs.realPath(temp);
          const lines = yield* printCiFailures(root, CiFailuresTarget.cases.RunTarget.make({ runId: RUN }));
          const text = A.join(lines, "\n");
          assertInclude(text, "no red among 1, so the job failed outside them; log read");
          assertInclude(text, "ECONNREFUSED");
          assertTrue(!Str.includes("no log fetched")(text));
        }).pipe(provideSpawner(ghSpawner({ "104": { stdout: "\n", exit: 0 } })), provideBuilt(transport.layer));
      }
    );

    it.effect("reads the log of a lane whose only report says it errored, and prints the cause the log names", () => {
      const transport = erroredLaneRoutes(() => ({
        text: laneEndpointLog([...coverageReport, "[beep-cli]   coverage:ratchet: exit 1"]),
      }));
      return Effect.gen(function* () {
        const lines = yield* printedFor("beep-ci-failures-errored-");
        const text = A.join(lines, "\n");
        assertInclude(text, "-heavy-coverage-single: lane coverage errored without naming a failure; log read");
        assertInclude(text, "cause coverage-ratchet:");
        assertInclude(text, "Palantiri.service.ts) branches: 96.42 < 100");
        assertInclude(text, "Palantiri.service.ts:41-42,60");
        assertInclude(text, "failed steps: coverage:ratchet: exit 1");
        assertTrue(!Str.includes("[ci] base")(text));
      }).pipe(provideSpawner(ghSpawner({ "109": { stdout: "\n", exit: 0 } })), provideBuilt(transport.layer));
    });

    it.effect("prints a failed test's cause and steps without what a passing test printed", () => {
      const fixture = [
        "Failed:    @beep/fixture#build",
        "error TS2589: a fixture",
        "[beep-cli]   fixture:step: exit 1",
      ];
      const run = (printed: ReadonlyArray<string>) => [
        "[beep-cli] ci:test: bunx vitest run",
        " RUN  v5.1.0 /repo",
        "stderr | test/quality-tasks.test.ts > prints a fixture",
        ...fixture,
        " ✓ test/quality-tasks.test.ts (421 tests) 58009ms",
        ...printed,
        "   Duration  249.03s",
      ];
      const failed = ["⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯", " FAIL  test/index.test.ts > matches", "AssertionError: stale"];
      const exit = ["[beep-cli] ci:test: failed in 5ms", "[beep-cli]   ci:test: exit 1"];
      const red = erroredLaneRoutes(() => ({ text: laneEndpointLog([...run(failed), ...exit]) }));
      const greenThenRed = erroredLaneRoutes(() => ({ text: laneEndpointLog([...run([]), "the lane is red"]) }));
      return Effect.gen(function* () {
        const lines = yield* printedFor("beep-ci-failures-test-output-").pipe(provideBuilt(red.layer));
        const text = A.join(lines, "\n");
        assertInclude(text, "cause ci:test:\n   FAIL  test/index.test.ts > matches\n  AssertionError: stale");
        assertInclude(text, "failed steps: ci:test: exit 1");
        assertTrue(!Str.includes("fixture")(text));
        const other = yield* printedFor("beep-ci-failures-green-run-").pipe(provideBuilt(greenThenRed.layer));
        const outside = A.join(other, "\n");
        assertInclude(outside, "... 7 lines of a finished test run not shown\nthe lane is red");
        assertTrue(!Str.includes("fixture")(outside));
      }).pipe(provideSpawner(ghSpawner({ "109": { stdout: "\n", exit: 0 } })));
    });

    it.effect("prints no error of a passing Turbo test task beside a task that failed silently", () => {
      const passing = [
        " RUN  v5.1.0 /repo",
        "stderr | test/quality-tasks.test.ts > prints a fixture",
        "error TS2589: a fixture",
        " ✓ test/quality-tasks.test.ts (421 tests) 58009ms",
        "   Duration  249.03s",
      ];
      const outside = "Error: connect ECONNREFUSED 127.0.0.1:5432";
      const transport = erroredLaneRoutes(() => ({
        text: laneEndpointLog([
          ...A.flatMap(passing, (line) => [`@beep/repo-cli:test: ${line}`, "@beep/ui:check: "]),
          outside,
          " Failed:    @beep/ui#check",
        ]),
      }));
      return Effect.gen(function* () {
        const lines = yield* printedFor("beep-ci-failures-turbo-test-output-");
        const text = A.join(lines, "\n");
        assertInclude(text, "cause @beep/ui#check:\n  printed nothing that names its failure");
        assertInclude(text, `... first error lines outside those causes:\n${outside}\n`);
        assertTrue(!Str.includes("fixture")(text));
      }).pipe(provideSpawner(ghSpawner({ "109": { stdout: "\n", exit: 0 } })), provideBuilt(transport.layer));
    });

    it.effect("prints the errored report when the log cannot be read", () => {
      const transport = erroredLaneRoutes(() => ({ json: { message: "Not Found" }, status: 404 }));
      return Effect.gen(function* () {
        const lines = yield* printedFor("beep-ci-failures-errored-only-");
        const text = A.join(lines, "\n");
        assertInclude(text, "(no log fetched)");
        assertInclude(text, "[ci] base c93834a9: first parent");
      }).pipe(provideSpawner(ghSpawner({})), provideBuilt(transport.layer));
    });

    it.effect("reads the endpoint when gh is not installed", () => {
      const transport = erroredLaneRoutes(() => ({ text: laneEndpointLog(coverageReport) }));
      return Effect.gen(function* () {
        const lines = yield* printedFor("beep-ci-failures-no-gh-");
        assertInclude(A.join(lines, "\n"), "cause coverage-ratchet:");
      }).pipe(
        provideSpawner(ScriptedSpawner.make((command) => ScriptedSpawner.notFound(command))),
        provideBuilt(transport.layer)
      );
    });

    it.effect("keeps gh's failing steps when neither log carries an error line", () => {
      const transport = erroredLaneRoutes(() => ({ text: unboundedEndpointLog }));
      const stdout = A.join(
        A.map(coverageReport, (line) => `Heavy / Coverage\tRun lane\t2026-12-24T13:26:51.0000000Z ${line}`),
        "\n"
      );
      return Effect.gen(function* () {
        const lines = yield* printedFor("beep-ci-failures-no-error-line-");
        const text = A.join(lines, "\n");
        assertInclude(text, "saved log (failing steps only (gh run view --log-failed))");
        assertInclude(text, "cause coverage-ratchet:");
      }).pipe(provideSpawner(ghSpawner({ "109": { stdout, exit: 0 } })), provideBuilt(transport.layer));
    });

    it.effect("reads the endpoint when gh prints the whole job under UNKNOWN STEP, and gh's answer without one", () => {
      const printed = ["##[group]Run bun install", "installed", ...coverageReport];
      const gh = { "109": { stdout: unslicedGhLog(printed), exit: 0 } };
      const served = erroredLaneRoutes(() => ({ text: laneEndpointLog(coverageReport) }));
      const missing = erroredLaneRoutes(() => ({ json: { message: "Not Found" }, status: 404 }));
      return Effect.gen(function* () {
        const boundedLines = yield* printedFor("beep-ci-failures-unsliced-").pipe(provideBuilt(served.layer));
        const bounded = A.join(boundedLines, "\n");
        assertInclude(bounded, "saved log (whole job log)");
        assertInclude(bounded, "cause coverage-ratchet:");
        assertInclude(bounded, "... last ");
        const wholeLines = yield* printedFor("beep-ci-failures-gh-only-").pipe(provideBuilt(missing.layer));
        const whole = A.join(wholeLines, "\n");
        assertInclude(whole, "saved log (failing steps only (gh run view --log-failed))");
        assertInclude(whole, "cause coverage-ratchet:");
      }).pipe(provideSpawner(ghSpawner(gh)));
    });

    it.effect("prints the errors outside a finding list, which may not be what failed", () => {
      const refused = "Error: connect ECONNREFUSED 127.0.0.1:5432";
      const talk = A.makeBy(40, (index) => `ordinary line ${index}`);
      const transport = erroredLaneRoutes(() => ({
        text: laneEndpointLog(["[roadmap] stale goals:", "  - goals/x Error: stale", refused, ...talk]),
      }));
      return Effect.gen(function* () {
        const lines = yield* printedFor("beep-ci-failures-outside-");
        const text = A.join(lines, "\n");
        assertInclude(text, "cause roadmap:");
        assertInclude(text, `... first error lines outside those causes:\n${refused}\n... last `);
        deepStrictEqual(A.length(A.filter(lines, Str.includes("goals/x Error: stale"))), 1);
      }).pipe(provideSpawner(ghSpawner({ "109": { stdout: "\n", exit: 0 } })), provideBuilt(transport.layer));
    });

    it.effect("prints another report's named failures beside a lane that only errored", () => {
      const mixed = (messages: ReadonlyArray<string>) =>
        feedZip({
          recordJson: v2Json({ job: "Heavy / Coverage", reports: [testEntry, erroredLaneEntry] }),
          files: {
            [testEntry.record]: gateRecordJson(gateReport({ gate: "test", subject: "@beep/repo-cli", messages })),
            [erroredLaneEntry.record]: gateRecordJson(erroredLaneReport({ lane: "coverage", message: "[ci] base" })),
          },
        });
      const routes = (zip: Uint8Array) =>
        restRoutes((url) =>
          isPath("/actions/jobs/109/logs")(url)
            ? { text: laneEndpointLog(["nothing about the assertion"]) }
            : runRoutes({
                jobs: { total_count: 1, jobs: [erroredLaneJob] },
                artifacts: [artifact(1, `task-outcomes-${RUN}-2-heavy-coverage-single`)],
                zips: { "1": zip },
              })(url)
        );
      const long = A.makeBy(60, (index) => `assertion ${index} ${Str.repeat(200)("y")}`);
      return Effect.gen(function* () {
        const lines = yield* printedFor("beep-ci-failures-mixed-").pipe(
          provideBuilt(routes(mixed(["expected 2 to be 3"])).layer)
        );
        const text = A.join(lines, "\n");
        assertInclude(text, "lane coverage errored without naming a failure; log read");
        assertInclude(text, "expected 2 to be 3");
        assertInclude(text, "nothing about the assertion");
        const many = yield* printedFor("beep-ci-failures-mixed-long-").pipe(provideBuilt(routes(mixed(long)).layer));
        const section = A.drop(many, lineOf(many, "== job"));
        assertInclude(A.join(section, "\n"), "more lines of the red reports in the artifact");
        assertTrue(A.reduce(section, 0, (sum, line) => sum + line.length + 1) <= agentBudget.maxChars);
      }).pipe(provideSpawner(ghSpawner({ "109": { stdout: "\n", exit: 0 } })));
    });

    it.effect("says when an earlier step of the job failed too, and which step GitHub lists as failed", () => {
      const twice = `${laneEndpointLog(["error TS2322: bad"])}\n${laneEndpointLog(["Error: second"])}`;
      const served = (text: string, steps: ReadonlyArray<unknown>) =>
        restRoutes((url) =>
          isPath("/actions/jobs/109/logs")(url)
            ? { text }
            : runRoutes({
                jobs: { total_count: 1, jobs: [{ ...erroredLaneJob, steps }] },
                artifacts: [],
                zips: {},
              })(url)
        );
      return Effect.gen(function* () {
        const several = yield* printedFor("beep-ci-failures-twice-").pipe(provideBuilt(served(twice, []).layer));
        assertInclude(A.join(several, "\n"), "an earlier step of this job exited with an error too");
        const unbounded = yield* printedFor("beep-ci-failures-listed-").pipe(
          provideBuilt(
            served(unboundedEndpointLog, [
              { name: "Set up", status: "completed", conclusion: "success", number: 1 },
              { name: "Scan", status: "completed", conclusion: "failure", number: 2 },
            ]).layer
          )
        );
        assertInclude(
          A.join(unbounded, "\n"),
          'could not be bounded (GitHub lists "Scan" as failed); the last step before cleanup is likely it:'
        );
      }).pipe(provideSpawner(ghSpawner({ "109": { stdout: "\n", exit: 0 } })));
    });

    it.effect("bounds many long causes, and keeps their findings when the log is not saved", () => {
      const files = A.makeBy(
        80,
        (index) => `  - @beep/a (packages/a/src/file-${index}.ts:${index}) ${Str.repeat(120)("x")}`
      );
      const talk = A.makeBy(200, (index) => `//:build: step ${index} ${Str.repeat(100)("y")}`);
      const transport = erroredLaneRoutes(() => ({
        text: laneEndpointLog(["[coverage-ratchet] found:", ...files, ...talk, " Failed:    //#build"]),
      }));
      const spawner = ghSpawner({ "109": { stdout: "\n", exit: 0 } });
      return Effect.gen(function* () {
        const saved = yield* printedFor("beep-ci-failures-long-");
        const section = A.drop(saved, lineOf(saved, "== job"));
        assertTrue(A.reduce(section, 0, (sum, line) => sum + line.length + 1) <= agentBudget.maxChars);
        const text = A.join(section, "\n");
        assertInclude(text, "cause //#build:");
        assertInclude(text, "step 199 ");
        assertInclude(text, "file-0.ts:0");
        assertInclude(text, "more lines of it in the log");
        const leftLines = yield* printedFor("beep-ci-failures-long-left-").pipe(
          Effect.provideService(CiRunLogCharsMax, 1)
        );
        const left = A.join(leftLines, "\n");
        assertInclude(left, "log not saved, the run's logs passed the size limit");
        assertInclude(left, "file-0.ts:0");
        assertInclude(left, "step 199 ");
      }).pipe(provideSpawner(spawner), provideBuilt(transport.layer));
    });

    it.effect("counts the causes that do not fit, and prints a short one whole when the log is not saved", () => {
      const tasks = A.makeBy(300, (index) => `//#failing-task-${index}`);
      const talk = A.makeBy(300, (index) => `//:failing-task-${index}: ${Str.repeat(60)("z")}`);
      const many = erroredLaneRoutes(() => ({
        text: laneEndpointLog([...talk, ` Failed:    ${A.join(tasks, ", ")}`]),
      }));
      const short = erroredLaneRoutes(() => ({ text: laneEndpointLog(coverageReport) }));
      const spawner = ghSpawner({ "109": { stdout: "\n", exit: 0 } });
      return Effect.gen(function* () {
        const lines = yield* printedFor("beep-ci-failures-many-").pipe(provideBuilt(many.layer));
        assertTrue(A.some(lines, (line) => /^\.\.\. \d+ more causes in the log$/u.test(line)));
        const section = A.drop(lines, lineOf(lines, "== job"));
        assertTrue(A.reduce(section, 0, (sum, line) => sum + line.length + 1) <= agentBudget.maxChars);
        const kept = yield* printedFor("beep-ci-failures-short-left-").pipe(
          Effect.provideService(CiRunLogCharsMax, 1),
          provideBuilt(short.layer)
        );
        const text = A.join(kept, "\n");
        assertInclude(text, "branches: 96.42 < 100");
        assertInclude(text, "1 more lines of it in the log");
      }).pipe(provideSpawner(spawner));
    });

    it.effect("keeps the failing log region when readable reports beside an unreadable one are long and many", () => {
      const readable = A.makeBy(40, (index) =>
        packageEntry({ packageDir: `packages/long-${index}`, gate: "test", subject: `@beep/long-${index}` })
      );
      const lostEntry = packageEntry({ packageDir: "packages/lost", gate: "check", subject: "@beep/lost" });
      const longReport = (subject: string) =>
        gateRecordJson(
          gateReport({
            gate: "test",
            subject,
            messages: A.makeBy(60, (index) => `readable report message ${index} ${Str.repeat(200)("y")}`),
          })
        );
      const partialZip = feedZip({
        recordJson: v2Json({ job: "Lint (lint-2)", reports: [...readable, lostEntry] }),
        files: R.fromEntries(A.map(readable, (entry) => [entry.record, longReport(entry.subject)])),
      });
      const lintOnly = { total_count: 1, jobs: [recordedJobs.jobs[2]] };
      const transport = restRoutes(
        runRoutes({
          jobs: lintOnly,
          artifacts: [artifact(2, `task-outcomes-${RUN}-2-lint-shard-lint-2`)],
          zips: { "2": partialZip },
        })
      );
      return Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const temp = yield* fs.makeTempDirectoryScoped({ prefix: "beep-ci-failures-partial-long-" });
        const root = yield* fs.realPath(temp);
        const lines = yield* printCiFailures(root, CiFailuresTarget.cases.RunTarget.make({ runId: RUN }));
        const section = A.drop(lines, lineOf(lines, "== job Lint"));
        const text = A.join(section, "\n");
        assertInclude(text, "1 unreadable");
        assertInclude(text, "more readable reports in the artifact");
        assertInclude(text, "test @beep/long-39");
        assertInclude(text, "noUnusedVariables");
        assertTrue(!Str.includes("readable report message")(text));
        assertTrue(!Str.includes("earlier lines not shown")(text));
        assertTrue(A.reduce(section, 0, (sum, line) => sum + line.length + 1) <= agentBudget.maxChars);
      }).pipe(provideSpawner(ghSpawner({ "103": { stdout: ghLogFailed, exit: 0 } })), provideBuilt(transport.layer));
    });

    it.effect(
      "still prints every job's verdict when the run's logs pass the total, and saves only those that fit",
      () => {
        const unreadable = { id: 107, name: "Build", status: "completed", conclusion: "failure", steps: [] };
        const typeCheck = { id: 108, name: "Check", status: "completed", conclusion: "failure", steps: [] };
        const [, reported, lint, integration, , docs] = recordedJobs.jobs;
        const jobs = { total_count: 6, jobs: [lint, integration, docs, reported, unreadable, typeCheck] };
        const transport = restRoutes(
          runRoutes({
            jobs,
            artifacts: [artifact(1, `task-outcomes-${RUN}-2-test-unit-shard-repo-cli-8`)],
            zips: { "1": reportedZip },
          })
        );
        return Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const temp = yield* fs.makeTempDirectoryScoped({ prefix: "beep-ci-failures-total-" });
          const root = yield* fs.realPath(temp);
          const lines = yield* printCiFailures(root, CiFailuresTarget.cases.RunTarget.make({ runId: RUN }));
          const first = A.join(A.take(lines, lineOf(lines, "== job Test Integration")), "\n");
          assertInclude(first, "noUnusedVariables");
          assertInclude(first, "saved log (failing steps only");
          const rest = A.join(A.drop(lines, lineOf(lines, "== job Test Integration")), "\n");
          assertInclude(rest, "ECONNREFUSED");
          assertInclude(rest, "log not saved, the run's logs passed the size limit");
          assertInclude(rest, "Docs Policy: the failing step could not be bounded; log not saved");
          assertTrue(!Str.includes("no marker here")(rest));
          assertInclude(rest, "expected 2 to be 3");
          assertInclude(rest, "Build: no log yet");
          const last = A.join(A.drop(lines, lineOf(lines, "== job Check")), "\n");
          assertInclude(last, "noUnusedVariables");
          assertInclude(last, "log not saved, the run's logs passed the size limit");
          const saved = yield* fs.readFileString(`${root}/.beep/gates/run/${RUN}-2.log`);
          assertInclude(saved, "noUnusedVariables");
          assertInclude(saved, "(104): log not saved, the run's logs passed the size limit\n");
          assertTrue(!Str.includes("ECONNREFUSED")(saved));
          assertTrue(!Str.includes("no marker here")(saved));
        }).pipe(
          Effect.provideService(CiRunLogCharsMax, ghLogFailed.length),
          provideSpawner(
            ghSpawner({ "103": { stdout: ghLogFailed, exit: 0 }, "108": { stdout: ghLogFailed, exit: 0 } })
          ),
          provideBuilt(transport.layer)
        );
      }
    );

    it.effect("reports a record it cannot write as a CiCommandError", () => {
      const transport = restRoutes(runRoutes({ jobs: recordedJobs, artifacts: [], zips: {} }));
      return Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const temp = yield* fs.makeTempDirectoryScoped({ prefix: "beep-ci-failures-ro-" });
        const root = yield* fs.realPath(temp);
        yield* fs.writeFileString(`${root}/.beep`, "not a directory");
        const error = yield* Effect.flip(printCiFailures(root, CiFailuresTarget.cases.RunTarget.make({ runId: RUN })));
        assertInclude(error.message, `Failed to record run ${RUN} under .beep/gates/run/${RUN}-2.json`);
      }).pipe(provideSpawner(ghSpawner({})), provideBuilt(transport.layer));
    });

    it.effect("the command needs exactly one of --run and --pr, and runs one", () => {
      const byRun = runRoutes({ jobs: { total_count: 0, jobs: [] }, artifacts: [], zips: {} });
      const transport = restRoutes((url) =>
        isPath("/pulls/77")(url)
          ? { json: { head: { sha: HEAD } } }
          : isPath("/actions/runs")(url)
            ? { json: { workflow_runs: [] } }
            : byRun(url)
      );
      const repoRoot = Effect.succeed(".");
      const run = (flags: { readonly run?: number; readonly pr?: number }) =>
        runCiFailures({ run: O.fromUndefinedOr(flags.run), pr: O.fromUndefinedOr(flags.pr), repoRoot }).pipe(
          provideBuilt(transport.layer)
        );
      const live = Command.runWith(ciFailuresCommand, { version: "0.0.0" });
      return Effect.gen(function* () {
        const neither = yield* Effect.exit(live([]));
        strictEqual(neither._tag, "Failure");
        const both = yield* Effect.exit(run({ run: 1, pr: 2 }));
        strictEqual(both._tag, "Failure");
        const errors = yield* TestConsole.errorLines;
        deepStrictEqual(A.dedupe(A.map(errors, String)), ["[ci] Pass exactly one of --run <id> and --pr <number>."]);
        yield* run({ run: RUN });
        const logs = yield* TestConsole.logLines;
        assertTrue(A.some(A.map(logs, String), Str.includes(`run ${RUN} attempt 2 (Check) at ${HEAD}: no failed job`)));
        yield* run({ pr: 77 });
        const prLogs = yield* TestConsole.logLines;
        assertTrue(A.some(A.map(prLogs, String), Str.includes("no failed or running workflow run")));
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make), provideSpawner(ghSpawner({})));
    });
  }
);

describe("failing-region bounds", () => {
  it("keeps the region's tail within core's agent budget and counts what it left out", () => {
    const region = A.join(
      A.makeBy(400, (index) => `line ${index} ${Str.repeat(60)("x")}`),
      "\n"
    );
    const kept = boundFailingRegion(region, 400);
    assertTrue(A.join(kept, "\n").length + 1 <= agentBudget.maxChars - 400);
    assertInclude(kept[0]!, "earlier lines not shown");
    const xs = boundFailingRegion(
      A.join(
        A.makeBy(100, () => "x"),
        "\n"
      ),
      agentBudget.maxChars - 100
    );
    assertTrue(A.reduce(xs, 0, (sum, line) => sum + line.length + 1) <= 100);
    assertInclude(xs[0]!, "earlier lines not shown");
    assertInclude(kept.at(-1)!, "line 399");
    const long = boundFailingRegion(100)(Str.repeat(1000)("y"));
    strictEqual(long[0]!.length, agentBudget.maxLineChars);
    assertTrue(Str.endsWith("...")(long[0]!));
    deepStrictEqual(boundFailingRegion("short", 0), ["short"]);
  });

  it("keeps a docgen error that hundreds of later green packages push out of the tail", () => {
    const cause =
      "@beep/jsonl:docgen: docs/examples/src-Jsonl.ts-class-0.ts(4,21): error TS2551: Property 'newlin' does not exist on type 'JsonlStringifyOptions'.";
    const region = A.join(
      [
        "Run lane",
        "@beep/jsonl:docgen: \u001B[31mERROR\u001B[0m (#3): DocgenError: Something went wrong while running tsc on examples:",
        cause,
        cause,
        ...A.makeBy(400, (index) => `@beep/p${index}:docgen: INFO: Docs generation succeeded!`),
        "Failed:    @beep/jsonl#docgen",
        "Process completed with exit code 1.",
      ],
      "\n"
    );
    const kept = boundFailingRegion(region, 400);
    assertTrue(A.join(kept, "\n").length + 1 <= agentBudget.maxChars - 400);
    assertInclude(kept[0]!, "earlier lines not shown; first error lines among them:");
    assertInclude(kept[1]!, "@beep/jsonl:docgen: ERROR (#3): DocgenError");
    strictEqual(kept[2], cause);
    assertInclude(kept[3]!, "... last ");
    strictEqual(kept.at(-1), "Process completed with exit code 1.");
  });

  it("names the failed step of a lane whose later steps passed", () => {
    const kept = boundFailingRegion(
      A.join(
        [
          "[beep-cli] repo-sanity:bun-audit: failed in 1621.095502ms",
          "[beep-cli]   repo-sanity:bun-audit: exit 1",
          ...A.makeBy(300, (index) => `  ✓ later step ${index} passes with 0 errors and 0 warnings`),
        ],
        "\n"
      ),
      400
    );
    strictEqual(kept[1], "[beep-cli] repo-sanity:bun-audit: failed in 1621.095502ms");
    strictEqual(kept[2], "[beep-cli]   repo-sanity:bun-audit: exit 1");
  });

  it("returns no line when even the omission line does not fit beside the frame", () => {
    deepStrictEqual(boundFailingRegion("x", agentBudget.maxChars - 1), []);
    deepStrictEqual(
      boundFailingRegion(
        A.join(
          A.makeBy(10, () => Str.repeat(10)("z")),
          "\n"
        ),
        agentBudget.maxChars - 20
      ),
      []
    );
    deepStrictEqual(boundFailingRegion("x", agentBudget.maxChars - 2), ["x"]);
    deepStrictEqual(boundFailingRegion("x", agentBudget.maxChars + 10), []);
  });

  it("ranks only this attempt's live artifacts that share a word with a failed job, at most the cap", () => {
    const job = CiRunJob.make({
      id: 1,
      name: "Test Unit (unit-a)",
      status: "completed",
      conclusion: O.some("failure"),
      steps: O.none(),
    });
    const ref = (id: number, name: string) => FeedArtifactRef.make({ id, name, expired: false, size_in_bytes: 1 });
    const many = A.makeBy(FAILED_JOB_ARTIFACT_DOWNLOADS_MAX + 2, (index) =>
      ref(index + 10, `task-outcomes-9-1-unit-${index}`)
    );
    const ranked = rankFeedArtifacts(
      FeedArtifactRanking.make({
        prefix: "task-outcomes-9-1-",
        artifacts: [
          ref(1, "task-outcomes-9-1-nix-shell-single"),
          ref(2, "task-outcomes-9-1-test-unit-shard-unit-a"),
          ...many,
        ],
        jobs: [job],
      })
    );
    strictEqual(ranked[0]!.id, 2);
    strictEqual(ranked.length, FAILED_JOB_ARTIFACT_DOWNLOADS_MAX);
    assertTrue(A.every(ranked, (found) => found.id !== 1));
  });
});
