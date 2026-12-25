// Historical pre-retirement GitHub snapshots retain the former Knip context.

import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { GitHubClient } from "@beep/github/GitHubClient";
import { GitHubError } from "@beep/github/GitHubError";
import { Repo, RepoRef } from "@beep/github/Repo";
import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import {
  assessCiLaneTimingWindowBounds,
  assessCiLaneTimingWindowPopulation,
  attemptOnePickupSeconds,
  buildCiLaneTimingWindowReport,
  CiCommandError,
  CiLaneTimingGithubClient,
  CiLaneTimingWindowGuardVerdict,
  CiLaneTimingWindowOptions,
  CiLaneTimingWindowReport,
  CiRulesetHistoryVersion,
  CiRulesetPopulationChange,
  CiWorkflowJob,
  CiWorkflowJobsPage,
  CiWorkflowWindowRun,
  CiWorkflowWindowRunJobs,
  ciLaneTimingDayPeaks,
  ciLaneTimingRow,
  ciLaneTimingsCommand,
  ciLaneTimingsReport,
  ciRunnerClassForLabels,
  ciTimestampSpanSeconds,
  collectCiLaneTimings,
  collectCiLaneTimingWindow,
  collectRequiredContexts,
  decodeCiWorkflowJobsPage,
  ghApiJson,
  githubStatusSuffix,
  renderCiLaneTimingsSummary,
  renderCiLaneTimingsTsv,
  renderCiLaneTimingWindowMarkdown,
  renderCiLaneTimingWindowPreviewBanner,
  renderCiLaneTimingWindowSummary,
  renderCiLaneTimingWindowTsv,
  withCiGithub,
  withCiLanePeakRss,
} from "@beep/repo-cli/commands/Ci";
import { GithubTransportFetch } from "@beep/repo-cli/test/SharedInternals";
import { A, Str } from "@beep/utils";
import { NodeServices } from "@effect/platform-node";
import * as NodeCrypto from "@effect/platform-node-shared/NodeCrypto";
import { describe, expect, it } from "@effect/vitest";
import {
  assertDefined,
  assertExitSuccess,
  assertFalse,
  assertNone,
  assertSome,
  assertTrue,
  deepStrictEqual,
  strictEqual,
} from "@effect/vitest/utils";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Command from "effect/cli/Command";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import { flow, pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Struct from "effect/Struct";
import * as TestClock from "effect/testing/TestClock";
import * as TestConsole from "effect/testing/TestConsole";
import { githubFetch, reply, unreachable } from "./support/GithubFetch.ts";
import { provideSpawner } from "./support/ScriptedProcess.ts";
import type { GithubFetchCall } from "./support/GithubFetch.ts";

// The Actions jobs endpoint returns snake_case wire fields; these fixtures keep
// them so the derivations are exercised on the shape they actually receive.

const job = (overrides: Partial<CiWorkflowJob> = {}) =>
  CiWorkflowJob.make({
    completed_at: "2026-08-06T12:10:00Z",
    conclusion: "success",
    created_at: "2026-08-06T12:00:00Z",
    id: 991,
    labels: ["self-hosted", "linux"],
    name: "Test Unit",
    run_attempt: 1,
    run_id: 42,
    runner_name: "beep-ec2-heavy-01",
    started_at: "2026-08-06T12:00:30Z",
    status: "completed",
    steps: [
      {
        completed_at: "2026-08-06T12:00:35Z",
        conclusion: "success",
        name: "Set up job",
        started_at: "2026-08-06T12:00:30Z",
      },
      {
        completed_at: "2026-08-06T12:01:35Z",
        conclusion: "success",
        name: "Bun install",
        started_at: "2026-08-06T12:00:35Z",
      },
    ],
    ...overrides,
  });

const encodeCiWorkflowJobsPage = S.encodeUnknownEffect(S.fromJsonString(CiWorkflowJobsPage));

const laneTimingsResponse = (rendered: string): string =>
  Str.includes("actions/runs?per_page=1")(rendered)
    ? '{"workflow_runs":[{"id":42}]}'
    : Str.includes("per_page=100&page=1")(rendered)
      ? '{"jobs":[{"completed_at":"2026-08-06T12:10:00Z","conclusion":"success","created_at":"2026-08-06T12:00:00Z","id":991,"labels":["self-hosted"],"name":"Test Unit","run_attempt":1,"run_id":42,"runner_name":"runner-1","started_at":"2026-08-06T12:00:30Z","status":"completed","steps":[]}],"total_count":2}'
      : '{"jobs":[{"completed_at":"2026-08-06T12:11:00Z","conclusion":"success","created_at":"2026-08-06T12:01:00Z","id":992,"labels":["self-hosted"],"name":"Test Unit 2","run_attempt":1,"run_id":42,"runner_name":"runner-1","started_at":"2026-08-06T12:01:30Z","status":"completed","steps":[]}],"total_count":2}';

const decodeJsonText = flow(S.decodeResult(S.fromJsonString(S.Unknown)), Result.getOrThrow);
const REPO_PATH = "/repos/beep-effect/beep-effect";
// The endpoint a call reads, spelled as the Ci readers spell it.
const endpointOf = (call: GithubFetchCall): string =>
  `repos/{owner}/{repo}${Str.slice(Str.length(REPO_PATH))(call.url.pathname)}${call.url.search}`;

/** One scripted failure: a status GitHub answered with, or a request that never reached it. */
interface ScriptedGithubFailure {
  readonly reason: string;
  readonly status?: number;
}
const failureReply = (failure: ScriptedGithubFailure) =>
  failure.status === undefined ? unreachable(failure.reason) : reply(failure.status)({ message: failure.reason });

/**
 * A fake GitHub API that fails the first `failures.length` reads with the
 * scripted failures, then answers like the lane-timings fixtures. `requests`
 * counts every read so a test can prove how many attempts were made.
 */
const scriptedGithub = (
  failures: ReadonlyArray<ScriptedGithubFailure> = [],
  respond: (path: string) => string = laneTimingsResponse
) => {
  const pending = A.copy(failures);
  const state = { requests: 0 };
  const api = githubFetch((call) => {
    state.requests += 1;
    const scripted = pending.shift();
    return scripted === undefined ? decodeJsonText(respond(call.path)) : failureReply(scripted);
  });
  return { fetch: api.fetch, state };
};

const githubLayer = (fetch: typeof globalThis.fetch) =>
  Layer.mergeAll(
    GitHubClient.layerFromToken({ token: Redacted.make("ghs_fixture"), retry: "off", fetch }),
    Repo.layer(RepoRef.make({ owner: "beep-effect", repo: "beep-effect" }))
  );
const provideGithub =
  (fetch: typeof globalThis.fetch) =>
  <A, E, R>(program: Effect.Effect<A, E, R>) =>
    Effect.flatMap(Layer.build(githubLayer(fetch)), (context) => Effect.provideContext(program, context)).pipe(
      Effect.scoped
    );

const BAD_RECORD_MAC: ScriptedGithubFailure = {
  reason: 'Post "https://api.github.com/graphql": local error: tls: bad record MAC',
};

/**
 * Run `collectCiLaneTimings` under the TestClock, advancing virtual time past
 * every backoff sleep the retry schedule can request (250ms·2^n jittered,
 * at most ~4.5s across four retries).
 */
const forkCollect = Effect.fn("TestCiLaneTimings.forkCollect")((fetch: typeof globalThis.fetch) =>
  collectCiLaneTimings(1).pipe(provideGithub(fetch), Effect.exit, Effect.forkChild)
);

/**
 * Run `collectCiLaneTimings` under the TestClock, advancing virtual time past
 * every backoff sleep the retry schedule can request: transport retries wait
 * 250ms·2^n jittered upward (≤ ~4.5s across four retries), secondary rate limits wait
 * 1m·2^n jittered upward (≤ 18m).
 */
const collectWithRetries = Effect.fn("TestCiLaneTimings.collectWithRetries")(function* (
  fetch: typeof globalThis.fetch
) {
  const fiber = yield* forkCollect(fetch);
  yield* Effect.forEach(A.range(1, 1_200), () => TestClock.adjust("1 second"), { concurrency: 1 });
  return yield* Fiber.join(fiber);
});

const SECONDARY_RATE_LIMIT: ScriptedGithubFailure = {
  status: 403,
  reason: "You have exceeded a secondary rate limit. Please wait a few minutes before you try again.",
};

// The command builds its own client from `gh auth token` and `GH_REPO`, falling back to the global `fetch`.
const ghAuthToken = ScriptedSpawner.make((command, args) =>
  A.join([command, ...args], " ") === "gh auth token"
    ? { stdout: "ghs_fixture\n" }
    : { exit: 1, stderr: "lane timings spawns only gh auth token" }
);
const withCommandGithub =
  (respond: (call: GithubFetchCall) => unknown) =>
  <A, E, R>(program: Effect.Effect<A, E, R>) =>
    program.pipe(
      Effect.provideService(GithubTransportFetch, O.some(githubFetch(respond).fetch)),
      provideSpawner(ghAuthToken),
      Effect.provideService(
        ConfigProvider.ConfigProvider,
        ConfigProvider.fromUnknown({ GH_REPO: "beep-effect/beep-effect" })
      )
    );
const withLaneTimingsCommandGithub = withCommandGithub((call) => decodeJsonText(laneTimingsResponse(call.path)));

const REQUIRED_CONTEXTS = [
  "Heavy / Check",
  "Codegen Drift",
  "Commitlint",
  "Heavy / Coverage Regression",
  "Heavy / Docgen",
  "Heavy / Doctest",
  "Knip",
  "Lint",
  "Heavy / Lint Policy",
  "Nix Shell",
  "Professional Desktop IPC Stdio",
  "Repo Sanity",
  "SAST",
  "Secret Scanning",
  "Security",
  "Heavy / Test Integration",
  "Test Unit",
  "JSDoc Ratchet",
];

const RULESET_18_JSON =
  '[{"ruleset_id":10240248,"type":"required_status_checks","parameters":{"required_status_checks":[{"context":"Heavy / Check"},{"context":"Codegen Drift"},{"context":"Commitlint"},{"context":"Heavy / Coverage Regression"},{"context":"Heavy / Docgen"},{"context":"Heavy / Doctest"},{"context":"Knip"},{"context":"Lint"},{"context":"Heavy / Lint Policy"},{"context":"Nix Shell"},{"context":"Professional Desktop IPC Stdio"},{"context":"Repo Sanity"},{"context":"SAST"},{"context":"Secret Scanning"},{"context":"Security"},{"context":"Heavy / Test Integration"},{"context":"Test Unit"},{"context":"JSDoc Ratchet"}]}}]';

const RULESET_HISTORY_JSON =
  '[{"version_id":49479116,"updated_at":"2026-09-11T20:46:53.354-05:00"},{"version_id":47676581,"updated_at":"2026-08-25T23:16:24.765-05:00"},{"version_id":48600030,"updated_at":"2026-09-03T12:12:53.589-05:00"}]';
const RULESET_SNAPSHOT_18_JSON = `{"state":{"rules":${RULESET_18_JSON}}}`;
const RULESET_SNAPSHOT_17_JSON = Str.replace(
  '{"context":"Heavy / Coverage Regression"},',
  ""
)(RULESET_SNAPSHOT_18_JSON);

const windowRun = (overrides: Partial<CiWorkflowWindowRun> = {}) =>
  CiWorkflowWindowRun.make({
    created_at: DateTime.makeUnsafe("2026-09-04T00:00:00Z"),
    event: "pull_request",
    head_sha: "head-a",
    id: 100,
    run_attempt: 1,
    ...overrides,
  });

const windowRunJobs = (run: CiWorkflowWindowRun, jobs: ReadonlyArray<CiWorkflowJob>) =>
  CiWorkflowWindowRunJobs.make({ jobs, run });

const laneStat = (report: CiLaneTimingWindowReport, lane: string) =>
  O.getOrThrow(A.findFirst(report.laneStats, (stat) => stat.lane === lane));

const attributionStat = (report: CiLaneTimingWindowReport, lane: string) =>
  O.getOrThrow(A.findFirst(report.attribution, (stat) => stat.lane === lane));

type CiLaneTimingWindowRowShape = CiLaneTimingWindowReport["rows"][number];
type CiLaneTimingDurationRowShape = Extract<CiLaneTimingWindowRowShape, { readonly population: "duration" }>;

const durationRowFor = (report: CiLaneTimingWindowReport, lane: string) =>
  O.getOrThrow(
    A.findFirst(
      report.rows,
      (row): row is CiLaneTimingDurationRowShape => row.population === "duration" && row.lane === lane
    )
  );

const tsvCellFor = (tsv: string, rowPrefix: string, column: string) => {
  const lines = Str.split("\n")(tsv);
  const header = A.findFirst(lines, Str.startsWith("population\t")).pipe(O.getOrThrow, Str.split("\t"));
  const cells = A.findFirst(lines, Str.startsWith(rowPrefix)).pipe(O.getOrThrow, Str.split("\t"));
  return cells[header.indexOf(column)];
};

const checkJobFor = (run: CiWorkflowWindowRun, createdAt: string, startedAt: string, completedAt: string) =>
  job({
    completed_at: completedAt,
    created_at: createdAt,
    id: run.id + 1,
    name: "Heavy / Check",
    run_id: run.id,
    started_at: startedAt,
  });

const windowOptions = (overrides: Partial<CiLaneTimingWindowOptions> = {}) =>
  CiLaneTimingWindowOptions.make({
    branch: O.none(),
    event: "all",
    headSha: O.none(),
    since: DateTime.makeUnsafe("2026-09-04T00:00:00Z"),
    until: DateTime.makeUnsafe("2026-09-11T00:00:00Z"),
    workflow: "check.yml",
    ...overrides,
  });

const staticWindowGithubResponse =
  (response: string) =>
  (_endpoint: string): Effect.Effect<string> =>
    Effect.succeed(response);

const windowJobsPageNumber = (endpoint: string): number =>
  pipe(
    [3, 2],
    A.findFirst((pageNumber) => Str.includes(`page=${pageNumber}`)(endpoint)),
    O.getOrElse(() => 1)
  );

const windowJobsResponse = Effect.fn("TestCiLaneTimingGithubClient.windowJobsResponse")(function* (endpoint: string) {
  const pageNumber = windowJobsPageNumber(endpoint);
  const jobCount = pageNumber === 3 ? 1 : 100;
  return yield* encodeCiWorkflowJobsPage(
    CiWorkflowJobsPage.make({
      jobs: A.makeBy(jobCount, (index) =>
        job({
          id: pageNumber * 1_000 + index,
          name: `Non-required fixture ${pageNumber}-${index}`,
          run_id: 102,
        })
      ),
      total_count: 201,
    })
  ).pipe(Effect.orDie);
});

const windowGithubRoutes = [
  {
    matches: Str.endsWith("/history/49479116"),
    respond: staticWindowGithubResponse(RULESET_SNAPSHOT_17_JSON),
  },
  {
    matches: Str.endsWith("/history/48600030"),
    respond: staticWindowGithubResponse(RULESET_SNAPSHOT_18_JSON),
  },
  {
    matches: Str.includes("/history?"),
    respond: staticWindowGithubResponse(RULESET_HISTORY_JSON),
  },
  {
    matches: Str.includes("rules/branches/main"),
    respond: staticWindowGithubResponse(RULESET_18_JSON),
  },
  { matches: Str.includes("/actions/runs/"), respond: windowJobsResponse },
  {
    matches: Str.includes("event=push"),
    respond: staticWindowGithubResponse('{"total_count":0,"workflow_runs":[]}'),
  },
  {
    matches: Str.includes("&page=1"),
    respond: staticWindowGithubResponse(
      '{"total_count":3,"workflow_runs":[{"created_at":"2026-09-03T23:59:59Z","event":"pull_request","head_sha":"before","id":101,"run_attempt":1}]}'
    ),
  },
  {
    matches: Str.includes("&page=2"),
    respond: staticWindowGithubResponse(
      '{"total_count":3,"workflow_runs":[{"created_at":"2026-09-04T00:00:00Z","event":"pull_request","head_sha":"included","id":102,"run_attempt":1}]}'
    ),
  },
  {
    matches: Str.includes("&page=3"),
    respond: staticWindowGithubResponse(
      '{"total_count":3,"workflow_runs":[{"created_at":"2026-09-11T00:00:00Z","event":"pull_request","head_sha":"until","id":103,"run_attempt":1}]}'
    ),
  },
];

const windowGithubResponse = Effect.fn("TestCiLaneTimingGithubClient.route")((endpoint: string) =>
  pipe(
    windowGithubRoutes,
    A.findFirst((route) => route.matches(endpoint)),
    O.match({
      onNone: () => Effect.succeed('{"total_count":0,"workflow_runs":[]}'),
      onSome: (route) => route.respond(endpoint),
    })
  )
);

// A recording client stub: each test provides its own, so `commands` holds that test's reads only.
const windowGithubClient = (
  commands: Array<string>,
  response: (endpoint: string) => Effect.Effect<string> = windowGithubResponse
) =>
  CiLaneTimingGithubClient.of({
    getJson: Effect.fn("TestCiLaneTimingGithubClient.getJson")(function* (endpoint) {
      A.appendInPlace(commands, endpoint);
      const response1 = yield* response(endpoint);
      return decodeJsonText(response1);
    }),
  });

// The window census through the CLI: every read is recorded by endpoint and answered from the fixtures.
const withWindowCommandGithub = (commands: Array<string>) =>
  withCommandGithub((call) => {
    const endpoint = endpointOf(call);
    A.appendInPlace(commands, endpoint);
    return windowGithubResponse(endpoint).pipe(Effect.runSync, decodeJsonText);
  });

const laneTimingsCommandLayer = Layer.mergeAll(
  NodeServices.layer,
  NodeCrypto.layer,
  MemoryFileSystem.layer,
  TestConsole.layer
);
const runLaneTimingsCommand = Command.runWith(ciLaneTimingsCommand, { version: "0.0.0" });
const isString = (value: unknown): value is string => typeof value === "string";

const testConsoleText = Effect.fn("TestCiLaneTimings.consoleText")(function* () {
  const logLines2 = yield* TestConsole.logLines;
  const logs = A.filter(logLines2, isString);
  const errorLines3 = yield* TestConsole.errorLines;
  const errors = A.filter(errorLines3, isString);
  return A.join(A.appendAll(logs, errors), "\n");
});

// One `Console.log` per render, so the newest line is the whole output of the
// command that just ran — what a preview assertion about "starts with" needs.
const lastLaneTimingsLog = Effect.fn("TestCiLaneTimings.lastLog")(function* () {
  const logLines4 = yield* TestConsole.logLines;
  const logs = A.filter(logLines4, isString);
  return O.getOrElse(A.last(logs), () => "");
});

// The bounded census guard reads the clock, and virtual time starts at the
// epoch, so every 2026 cutoff is in the future until the clock is pinned.
const pinLaneTimingsClock = (iso: string) => DateTime.makeUnsafe(iso).pipe(DateTime.toEpochMillis, TestClock.setTime);

const INSIDE_CENSUS_WINDOW = "2026-09-24T22:09:00Z";
const AFTER_CENSUS_WINDOW = "2026-09-30T00:00:00Z";

describe("ci lane timings attempt filter", () => {
  it.effect("collects every page of all-attempt jobs", () =>
    Effect.gen(function* () {
      const report = yield* collectCiLaneTimings(1).pipe(provideGithub(scriptedGithub().fetch));

      expect(report.jobCount).toBe(2);
      expect(A.map(report.rows, (row) => row.jobId)).toStrictEqual([991, 992]);
    })
  );

  it.effect("rejects recent-run limits outside the API bounds", () =>
    Effect.gen(function* () {
      const github = scriptedGithub();
      const exits = yield* Effect.forEach(
        [0, 101],
        (limit) => Effect.exit(collectCiLaneTimings(limit).pipe(provideGithub(github.fetch))),
        { concurrency: 1 }
      );

      pipe(exits, A.every(Exit.isFailure), assertTrue);
      expect(github.state.requests).toBe(0);
    })
  );

  it("reports job-level pickup latency on the first attempt", () => {
    assertSome(attemptOnePickupSeconds(job()), 30);
  });

  it("refuses pickup latency for any later attempt", () => {
    // `run_started_at` is rewritten on re-dispatch, so a later attempt's
    // latency measures how long a human took to click rerun. During the Actions
    // outage that read 18-21 minutes while real pickup was 19-67 seconds.
    const redispatched = job({ run_attempt: 2, started_at: "2026-08-06T12:18:00Z" });

    assertNone(attemptOnePickupSeconds(redispatched));
    assertNone(ciLaneTimingRow(redispatched).pickupSeconds);
  });

  it("keeps the filter out of the aggregate's reach", () => {
    // The aggregate reads the already-filtered column, so a reader cannot
    // reintroduce the artifact by forgetting the attempt filter.
    const report = ciLaneTimingsReport([
      ciLaneTimingRow(job()),
      ciLaneTimingRow(job({ id: 992, run_attempt: 3, started_at: "2026-08-06T12:20:00Z" })),
    ]);

    expect(report.jobCount).toBe(2);
    expect(report.attemptOneJobCount).toBe(1);
    assertSome(report.medianAttemptOnePickupSeconds, 30);
  });

  it("reports no pickup median for an empty recent-run population", () => {
    const report = ciLaneTimingsReport([]);

    assertNone(report.medianAttemptOnePickupSeconds);
    expect(renderCiLaneTimingsSummary(report)).toContain(
      "- median attempt-1 pickup: no attempt-1 job carried both timestamps"
    );
  });

  it("falls back to the job status when an unfinished job carries no conclusion", () => {
    const row = ciLaneTimingRow(job({ completed_at: null, conclusion: null, status: "in_progress" }));

    expect(row.conclusion).toBe("in_progress");
  });

  it("computes the midpoint for an even number of pickup samples", () => {
    const report = ciLaneTimingsReport([
      ciLaneTimingRow(job({ id: 991, started_at: "2026-08-06T12:00:01Z" })),
      ciLaneTimingRow(job({ id: 992, started_at: "2026-08-06T12:01:39Z" })),
    ]);

    assertSome(report.medianAttemptOnePickupSeconds, 50);
  });

  it.effect("rejects a jobs payload that omits run_attempt", () =>
    Effect.gen(function* () {
      const exit = yield* Effect.exit(
        decodeCiWorkflowJobsPage(
          '{"jobs":[{"completed_at":null,"conclusion":null,"created_at":"2026-08-06T12:00:00Z","id":991,"name":"Test Unit","run_id":42,"started_at":null,"status":"queued"}]}'
        )
      );

      assertTrue(exit._tag === "Failure");
    })
  );

  it("renders an absent pickup as an empty TSV cell, never as zero", () => {
    // A zero would drag a spreadsheet average toward zero; an empty cell is
    // skipped, so the filter survives to the last consumer.
    const rendered = renderCiLaneTimingsTsv([ciLaneTimingRow(job({ run_attempt: 2 }))]);
    const header = Str.split("\t")(Str.split("\n")(rendered)[0] ?? "");
    const cells = Str.split("\t")(Str.split("\n")(rendered)[1] ?? "");

    expect(cells[header.indexOf("pickupSeconds")]).toBe("");
    expect(cells[header.indexOf("durationSeconds")]).not.toBe("");
  });

  it("neutralizes formula-leading job names for spreadsheet import", () => {
    const cells = Str.split("\t")(
      Str.split("\n")(renderCiLaneTimingsTsv([ciLaneTimingRow(job({ name: "=1+1" }))]))[1] ?? ""
    );

    expect(cells[3]).toBe("'=1+1");
  });

  it("replaces embedded tabs in string cells", () => {
    const cells = Str.split("\t")(
      Str.split("\n")(renderCiLaneTimingsTsv([ciLaneTimingRow(job({ name: "Test\tUnit" }))]))[1] ?? ""
    );

    expect(cells).toHaveLength(12);
    expect(cells[3]).toBe("Test Unit");
  });

  it("replaces embedded newlines in string cells", () => {
    const lines = Str.split("\n")(renderCiLaneTimingsTsv([ciLaneTimingRow(job({ name: "Test\nUnit" }))]));

    expect(lines).toHaveLength(2);
    expect(Str.split("\t")(lines[1] ?? "")[3]).toBe("Test Unit");
  });
});

describe("ci lane timings GitHub client", () => {
  it("names the HTTP status a failure carries, and nothing when it has none", () => {
    expect(githubStatusSuffix(GitHubError.notFound("GET /repos/{owner}/{repo}", "repository"))).toBe(" (HTTP 404)");
    expect(
      githubStatusSuffix(
        GitHubError.make({ kind: "transport", operation: "GET /repos/{owner}/{repo}", reason: "Invalid URL" })
      )
    ).toBe("");
  });

  it.effect("reports an identity that cannot resolve as a Ci command error", () =>
    Effect.gen(function* () {
      const message = yield* ghApiJson("repos/{owner}/{repo}").pipe(
        withCiGithub("."),
        Effect.as("read"),
        Effect.catchTag("CiCommandError", (error) => Effect.succeed(error.message)),
        provideSpawner(ghAuthToken),
        Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_GH_APP_ID: "1" }))
      );
      expect(message).toContain("a GitHub App identity needs BEEP_GH_APP_ID");
    })
  );
});

describe("ci lane timings GitHub API retry", () => {
  it.effect("retries transport, 5xx gateway, and secondary-rate-limit failures with backoff", () =>
    Effect.gen(function* () {
      const scripted = scriptedGithub([
        BAD_RECORD_MAC,
        { reason: "read tcp 10.0.0.2:51234->140.82.112.6:443: read: connection reset by peer" },
        { status: 502, reason: "Bad Gateway" },
        { status: 429, reason: "secondary rate limit reached, retry later" },
      ]);
      const exit = yield* collectWithRetries(scripted.fetch);

      exit.pipe(Exit.isSuccess, assertTrue);
      assertExitSuccess(exit.pipe(Exit.map((report) => report.jobCount)), 2);
      expect(scripted.state.requests).toBe(4 + 3);
    })
  );

  it.effect("fails a 404 API error immediately without retrying", () =>
    Effect.gen(function* () {
      const scripted = scriptedGithub([{ status: 404, reason: "Not Found" }]);
      const exit = yield* collectWithRetries(scripted.fetch);

      assertTrue(exit._tag === "Failure");
      {
        const exitFailed = Exit.isFailure(exit);
        assertTrue(exitFailed);
        expect(exit.cause.toString()).toContain(
          "GitHub API repos/{owner}/{repo}/actions/runs?per_page=1 failed (HTTP 404): Not Found"
        );
      }
      expect(scripted.state.requests).toBe(1);
    })
  );

  it.effect("does not retry a 500 GitHub answered itself", () =>
    Effect.gen(function* () {
      const scripted = scriptedGithub([{ status: 500, reason: "Internal Server Error" }]);
      const exit = yield* collectWithRetries(scripted.fetch);

      assertTrue(exit._tag === "Failure");
      expect(scripted.state.requests).toBe(1);
    })
  );

  it.effect("does not treat the rate-limit phrase as transient under any other status", () =>
    Effect.gen(function* () {
      const scripted = scriptedGithub([
        { status: 422, reason: "Validation Failed: secondary rate limit mentioned in a message" },
      ]);
      const exit = yield* collectWithRetries(scripted.fetch);

      assertTrue(exit._tag === "Failure");
      {
        const exitFailed = Exit.isFailure(exit);
        assertTrue(exitFailed);
        expect(exit.cause.toString()).toContain("(HTTP 422)");
      }
      expect(scripted.state.requests).toBe(1);
    })
  );

  it.effect("waits at least a minute before retrying a secondary rate limit", () =>
    Effect.gen(function* () {
      const scripted = scriptedGithub([SECONDARY_RATE_LIMIT]);
      const fiber = yield* forkCollect(scripted.fetch);

      yield* Effect.forEach(A.range(1, 59), () => TestClock.adjust("1 second"), { concurrency: 1 });
      expect(scripted.state.requests).toBe(1);
      yield* Effect.forEach(A.range(1, 14), () => TestClock.adjust("1 second"), { concurrency: 1 });
      expect(scripted.state.requests).toBeGreaterThanOrEqual(2);
      yield* Effect.forEach(A.range(1, 180), () => TestClock.adjust("1 second"), { concurrency: 1 });
      const exit = yield* Fiber.join(fiber);

      exit.pipe(Exit.isSuccess, assertTrue);
      expect(scripted.state.requests).toBe(1 + 3);
    })
  );

  it.effect("gives up after five transient attempts and reports the last failure", () =>
    Effect.gen(function* () {
      const scripted = scriptedGithub(A.replicate(BAD_RECORD_MAC, 6));
      const exit = yield* collectWithRetries(scripted.fetch);

      assertTrue(exit._tag === "Failure");
      const rendered = Exit.isFailure(exit) ? exit.cause.toString() : "";
      expect(rendered).toContain("on every one of 5 attempts");
      expect(rendered).toContain("bad record MAC");
      expect(scripted.state.requests).toBe(5);
    })
  );
});

describe("ci lane timings jobs pagination", () => {
  it.effect("fails when a jobs page stalls below its own total_count", () =>
    Effect.gen(function* () {
      // An empty page while `total_count` still promises more jobs would loop
      // forever on the next page number; the command must stop and say so.
      const stalled = scriptedGithub([], (path) =>
        Str.includes("page=2")(path) ? '{"jobs":[],"total_count":2}' : laneTimingsResponse(path)
      );
      const exit = yield* collectWithRetries(stalled.fetch);

      assertTrue(exit._tag === "Failure");
      {
        const exitFailed = Exit.isFailure(exit);
        assertTrue(exitFailed);
        expect(exit.cause.toString()).toContain("ended after 1 of 2 jobs");
      }
    })
  );
});

describe("ci lane timings derivations", () => {
  it("refuses a negative span rather than clamping a garbled record to zero", () => {
    // Job payloads with a `created_at` postdating their own `completed_at` were
    // observed live. Missing data must not read as a fast job.
    assertNone(ciTimestampSpanSeconds("2026-08-06T12:10:00Z", "2026-08-06T12:00:00Z"));
    assertNone(ciTimestampSpanSeconds(null, "2026-08-06T12:00:00Z"));
  });

  it("sums setup and install seconds from the step timings", () => {
    const row = ciLaneTimingRow(job());

    assertSome(row.setupSeconds, 5);
    assertSome(row.installSeconds, 60);
  });

  it("classifies runner pools from labels and refuses to guess", () => {
    expect(ciRunnerClassForLabels(["self-hosted", "linux"])).toBe("managed");
    expect(ciRunnerClassForLabels(["beep-ec2-heavy"])).toBe("managed");
    // The workflows moved to the beep-fleet-* labels; history on either side stays managed.
    expect(ciRunnerClassForLabels(["beep-fleet-heavy"])).toBe("managed");
    expect(ciRunnerClassForLabels(["beep-fleet-overflow"])).toBe("managed");
    expect(ciRunnerClassForLabels(["ubuntu-latest"])).toBe("github-hosted");
    // An unlabelled job is excluded from the rate rather than bucketed into
    // whichever side would look better.
    expect(ciRunnerClassForLabels([])).toBe("unknown");
  });

  it("counts an infrastructure failure using the shared job-shape rule", () => {
    // The job failed with its setup step failed: zero repo commands ran, so it
    // is an infra failure and not a lane failure.
    const infra = job({
      conclusion: "failure",
      steps: [{ completed_at: null, conclusion: "failure", name: "Set up job", started_at: null }],
    });

    expect(ciLaneTimingRow(infra).infraFailure).toBe(true);
    expect(ciLaneTimingRow(job({ conclusion: "failure" })).infraFailure).toBe(false);
  });

  it("counts an install-step failure as infrastructure, not as a lane failure", () => {
    // Sharing the classifier with the merge loop is what keeps the collector's
    // infra-success rate and the loop's rerun policy talking about the same set.
    const installFlake = job({
      conclusion: "failure",
      steps: [
        {
          completed_at: "2026-08-06T12:00:35Z",
          conclusion: "success",
          name: "Set up job",
          started_at: "2026-08-06T12:00:30Z",
        },
        {
          completed_at: "2026-08-06T12:03:00Z",
          conclusion: "failure",
          name: "Install dependencies",
          started_at: "2026-08-06T12:00:35Z",
        },
        { completed_at: null, conclusion: null, name: "Run bun run codegen", started_at: null },
      ],
    });

    expect(ciLaneTimingRow(installFlake).infraFailure).toBe(true);
  });

  it("computes the managed-runner infra-success rate over managed jobs only", () => {
    const managedInfra = job({
      conclusion: "failure",
      id: 992,
      steps: [{ completed_at: null, conclusion: "failure", name: "Set up job", started_at: null }],
    });
    const hosted = job({ id: 993, labels: ["ubuntu-latest"] });
    const report = ciLaneTimingsReport(A.map([job(), managedInfra, hosted], ciLaneTimingRow));

    expect(report.managedJobCount).toBe(2);
    expect(report.managedInfraFailureCount).toBe(1);
    assertSome(report.managedInfraSuccessRate, 0.5);
  });

  it("reports no rate rather than zero when no managed job was collected", () => {
    // A rate over zero jobs is not zero, and a zero here would read as a
    // catastrophic fleet failure.
    const report = ciLaneTimingsReport([ciLaneTimingRow(job({ labels: ["ubuntu-latest"] }))]);

    assertNone(report.managedInfraSuccessRate);
    expect(renderCiLaneTimingsSummary(report)).toContain("no managed-runner jobs collected");
  });

  it("leaves peak RSS absent until an out-of-band report supplies it", () => {
    // No Actions API reports peak RSS, so `None` is the honest value.
    const rows = [ciLaneTimingRow(job())];

    {
      const optionUnderTest = rows[0]?.peakRssBytes;
      assertDefined(optionUnderTest);
      assertNone(optionUnderTest);
    }
    {
      const optionUnderTest = withCiLanePeakRss(rows, { "Test Unit": 25_000_000_000 })[0]?.peakRssBytes;
      const expectedOptionValue = 25_000_000_000;
      assertDefined(optionUnderTest);
      assertSome(optionUnderTest, expectedOptionValue);
    }
    {
      const optionUnderTest = withCiLanePeakRss(rows, { Coverage: 1 })[0]?.peakRssBytes;
      assertDefined(optionUnderTest);
      assertNone(optionUnderTest);
    }
  });
});

describe("ci lane timing admission window", () => {
  it.effect("keeps effective spans, pickup, and excluded outcomes in separate schema populations", () =>
    Effect.gen(function* () {
      const run = windowRun();
      const report = yield* buildCiLaneTimingWindowReport(
        REQUIRED_CONTEXTS,
        [
          windowRunJobs(run, [
            job({
              completed_at: "2026-09-04T00:00:10Z",
              created_at: "2026-09-04T00:00:00Z",
              id: 1,
              name: "Heavy / Check",
              run_id: run.id,
              started_at: "2026-09-04T00:00:00Z",
            }),
            job({ conclusion: "failure", id: 2, name: "Heavy / Docgen", run_id: run.id }),
            job({ conclusion: "cancelled", id: 3, name: "Heavy / Doctest", run_id: run.id }),
            job({ id: 4, name: "Knip", run_attempt: 2, run_id: run.id }),
            job({
              completed_at: "2026-09-04T00:00:00Z",
              id: 11,
              name: "Codegen Drift",
              run_id: run.id,
              started_at: "2026-09-04T00:00:10Z",
            }),
            job({
              completed_at: "2026-09-04T00:12:00Z",
              created_at: "2026-09-04T00:00:00Z",
              id: 5,
              name: "Lint (lint-a)",
              run_id: run.id,
              started_at: "2026-09-04T00:06:00Z",
            }),
            job({
              completed_at: "2026-09-04T00:11:00Z",
              created_at: "2026-09-04T00:00:00Z",
              id: 6,
              name: "Lint (lint-b)",
              run_id: run.id,
              started_at: "2026-09-04T00:07:00Z",
            }),
            job({
              completed_at: "2026-09-04T00:16:00Z",
              created_at: "2026-09-04T00:00:00Z",
              id: 7,
              name: "Lint",
              run_id: run.id,
              started_at: "2026-09-04T00:12:00Z",
            }),
            job({
              completed_at: "2026-09-04T00:09:00Z",
              created_at: "2026-09-04T00:00:00Z",
              id: 8,
              name: "Test Unit (repo-cli-1)",
              run_id: run.id,
              started_at: "2026-09-04T00:01:00Z",
            }),
            job({
              completed_at: "2026-09-04T00:10:00Z",
              created_at: "2026-09-04T00:00:00Z",
              id: 9,
              name: "Test Unit (unit-a)",
              run_id: run.id,
              started_at: "2026-09-04T00:02:00Z",
            }),
            job({
              completed_at: "2026-09-04T00:13:00Z",
              id: 10,
              name: "Test Unit",
              run_id: run.id,
              started_at: "2026-09-04T00:11:00Z",
            }),
          ]),
        ],
        O.some(run.created_at)
      );

      expect(report.contextCount).toBe(18);
      expect(laneStat(report, "Check").n).toBe(1);
      assertSome(laneStat(report, "Check").p95Seconds, 10);
      expect(laneStat(report, "Lint").n).toBe(1);
      assertSome(laneStat(report, "Lint").p95Seconds, 600);
      expect(laneStat(report, "Test Unit").n).toBe(0);
      expect(attributionStat(report, "Test Unit").incompleteEffectiveSpans).toBe(1);
      expect(attributionStat(report, "Docgen").failures).toBe(1);
      expect(attributionStat(report, "Doctest").cancellations).toBe(1);
      expect(attributionStat(report, "Codegen Drift").invalidSpans).toBe(1);
      expect(attributionStat(report, "Knip").laterAttempts).toBe(1);
      expect(attributionStat(report, "Knip").laterSuccesses).toBe(1);
      expect(report.pickup.n).toBe(4);
      assertSome(report.pickup.p95Seconds, 420);
      expect(report.pickup.breached).toBe(true);

      const markdown = renderCiLaneTimingWindowMarkdown(report);
      expect(markdown).toContain(
        "| Required lane | n | PR | Push | p50 | p95 | Max | Wait p50 | Wait p95 | P3 state |"
      );
      // Run created 00:00, Lint aggregator completed 00:16.
      expect(markdown).toContain("| Lint | 1 | 1 | 0 | 10m00s | 10m00s | 10m00s | 16m00s | 16m00s | Pass |");
      expect(markdown).toContain(
        "| Required lane | Failures | Cancellations | Invalid spans | Incomplete shard sets |"
      );
      expect(markdown).toContain("| Codegen Drift | 0 | 0 | 1 | 0 |");
      expect(markdown).toContain("| Test Unit | 0 | 0 | 0 | 1 |");
      expect(markdown).toContain("Queue tripwire: Breach — shard pickup p95 7m00s > 5m00s");

      const tsv = renderCiLaneTimingWindowTsv(report);
      expect(tsv).toContain("head-a");
      expect(tsv).toContain("pickup\tLint");
      expect(tsv).toContain("attribution\tTest Unit");
    })
  );

  it.effect("keeps successful rerun components out of a failed attempt-one Lint population", () =>
    Effect.gen(function* () {
      const run = windowRun({ id: 150 });
      const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
        windowRunJobs(run, [
          job({ conclusion: "failure", id: 151, name: "Lint (lint-a)", run_id: run.id }),
          job({ id: 152, name: "Lint (lint-b)", run_id: run.id }),
          job({ conclusion: "failure", id: 153, name: "Lint", run_id: run.id }),
          job({ id: 154, name: "Lint (lint-a)", run_attempt: 2, run_id: run.id }),
          job({ id: 155, name: "Lint", run_attempt: 2, run_id: run.id }),
        ]),
      ]);

      expect(laneStat(report, "Lint").n).toBe(0);
      expect(attributionStat(report, "Lint").failures).toBe(1);
      expect(attributionStat(report, "Lint").laterAttempts).toBe(1);
      expect(attributionStat(report, "Lint").laterSuccesses).toBe(1);
      const lintPickups = A.filter(report.rows, (row) => row.population === "pickup" && row.lane === "Lint");
      expect(A.map(lintPickups, (row) => row.jobName)).toStrictEqual(["Lint (lint-a)", "Lint (lint-b)"]);
      expect(report.pickup.n).toBe(2);
    })
  );

  it.effect("does not admit complete green shards with a missing or duplicate aggregate", () =>
    Effect.gen(function* () {
      const missing = windowRun({ id: 210 });
      const duplicate = windowRun({ id: 220 });
      const shards = (run: CiWorkflowWindowRun) =>
        A.map(["Lint (lint-a)", "Lint (lint-b)"], (name, index) => job({ id: run.id + index, name, run_id: run.id }));
      const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
        windowRunJobs(missing, shards(missing)),
        windowRunJobs(duplicate, [
          ...shards(duplicate),
          job({ id: 222, name: "Lint", run_id: duplicate.id }),
          job({ id: 223, name: "Lint", run_id: duplicate.id }),
        ]),
      ]);

      expect(laneStat(report, "Lint").n).toBe(0);
      expect(attributionStat(report, "Lint").incompleteEffectiveSpans).toBe(2);
    })
  );

  it.effect("attributes a cancelled effective lane without admitting its span", () =>
    Effect.gen(function* () {
      const run = windowRun({ id: 160 });
      const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
        windowRunJobs(run, [
          job({ conclusion: "cancelled", id: 161, name: "Lint (lint-a)", run_id: run.id }),
          job({ id: 162, name: "Lint (lint-b)", run_id: run.id }),
          job({ id: 163, name: "Lint", run_id: run.id }),
        ]),
      ]);

      expect(laneStat(report, "Lint").n).toBe(0);
      expect(attributionStat(report, "Lint").cancellations).toBe(1);
    })
  );

  it.effect("uses the green attempt-one Lint span when a later attempt is also present", () =>
    Effect.gen(function* () {
      const run = windowRun({ id: 175 });
      const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
        windowRunJobs(run, [
          job({
            completed_at: "2026-09-04T00:12:00Z",
            created_at: "2026-09-04T00:00:00Z",
            id: 176,
            name: "Lint (lint-a)",
            run_id: run.id,
            started_at: "2026-09-04T00:02:00Z",
          }),
          job({
            completed_at: "2026-09-04T00:11:00Z",
            created_at: "2026-09-04T00:00:00Z",
            id: 177,
            name: "Lint (lint-b)",
            run_id: run.id,
            started_at: "2026-09-04T00:03:00Z",
          }),
          job({
            completed_at: "2026-09-04T00:15:00Z",
            created_at: "2026-09-04T00:00:00Z",
            id: 178,
            name: "Lint",
            run_id: run.id,
            started_at: "2026-09-04T00:12:00Z",
          }),
          job({ id: 179, name: "Lint (lint-a)", run_attempt: 2, run_id: run.id }),
          job({ id: 180, name: "Lint (lint-b)", run_attempt: 2, run_id: run.id }),
          job({ id: 181, name: "Lint", run_attempt: 2, run_id: run.id }),
        ]),
      ]);

      expect(laneStat(report, "Lint").n).toBe(1);
      assertSome(laneStat(report, "Lint").p95Seconds, 780);
      expect(attributionStat(report, "Lint").laterAttempts).toBe(1);
      expect(attributionStat(report, "Lint").laterSuccesses).toBe(1);
      const attemptTwoRows = A.filter(report.rows, (row) => row.runAttempt === 2);
      expect(A.map(attemptTwoRows, (row) => row.population)).toStrictEqual(["attribution"]);
    })
  );

  it.effect("attributes green effective components whose span cannot be measured as invalid", () =>
    Effect.gen(function* () {
      const negative = windowRun({ id: 190 });
      const unstarted = windowRun({ id: 195 });
      const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
        // The aggregator finished before its earliest shard started: a negative span.
        windowRunJobs(negative, [
          job({
            completed_at: "2026-09-04T00:25:00Z",
            id: 191,
            name: "Lint (lint-a)",
            run_id: negative.id,
            started_at: "2026-09-04T00:20:00Z",
          }),
          job({
            completed_at: "2026-09-04T00:26:00Z",
            id: 192,
            name: "Lint (lint-b)",
            run_id: negative.id,
            started_at: "2026-09-04T00:21:00Z",
          }),
          job({
            completed_at: "2026-09-04T00:15:00Z",
            id: 193,
            name: "Lint",
            run_id: negative.id,
            started_at: "2026-09-04T00:10:00Z",
          }),
        ]),
        // A green shard that never recorded a start cannot anchor the span.
        windowRunJobs(unstarted, [
          job({ id: 196, name: "Lint (lint-a)", run_id: unstarted.id, started_at: null }),
          job({ id: 197, name: "Lint (lint-b)", run_id: unstarted.id }),
          job({ id: 198, name: "Lint", run_id: unstarted.id }),
        ]),
      ]);

      expect(laneStat(report, "Lint").n).toBe(0);
      expect(attributionStat(report, "Lint").invalidSpans).toBe(2);
      expect(attributionStat(report, "Lint").failures).toBe(0);
    })
  );

  it.effect("attributes a later attempt to its shard when the aggregator never re-ran", () =>
    Effect.gen(function* () {
      const run = windowRun({ id: 210 });
      const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
        windowRunJobs(run, [
          job({ conclusion: "failure", id: 211, name: "Lint (lint-a)", run_id: run.id }),
          job({ id: 212, name: "Lint (lint-b)", run_id: run.id }),
          job({ conclusion: "failure", id: 213, name: "Lint", run_id: run.id }),
          // Only the failed shard was re-run, and it is still in flight, so the
          // attempt carries the shard's status rather than an invented conclusion.
          job({
            completed_at: null,
            conclusion: null,
            id: 214,
            name: "Lint (lint-a)",
            run_attempt: 2,
            run_id: run.id,
            status: "in_progress",
          }),
        ]),
      ]);

      const laterRows = A.filter(report.rows, (row) => row.runAttempt === 2);
      expect(A.map(laterRows, (row) => [row.population, row.jobName, row.conclusion])).toStrictEqual([
        ["attribution", "Lint (lint-a)", "in_progress"],
      ]);
      expect(attributionStat(report, "Lint").laterAttempts).toBe(1);
      expect(attributionStat(report, "Lint").laterSuccesses).toBe(0);
    })
  );

  it.effect("renders an unratified ruleset version instead of inventing an expected count", () =>
    Effect.gen(function* () {
      const ratified = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, []);
      const report = CiLaneTimingWindowReport.make({
        ...ratified,
        rulesetVersion: CiRulesetHistoryVersion.makeOption({
          updated_at: DateTime.makeUnsafe("2026-09-15T00:00:00Z"),
          version_id: 50000000,
        }),
      });

      expect(renderCiLaneTimingWindowMarkdown(report)).toContain(
        "- required contexts: 18 (expected an unratified version; ruleset 10240248 version 50000000 effective 2026-09-15T00:00:00.000Z)"
      );
    })
  );

  it.effect("admits an effective Test Unit span only when every shard and the aggregator are green", () =>
    Effect.gen(function* () {
      const run = windowRun({ id: 200 });
      const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
        windowRunJobs(run, [
          job({
            completed_at: "2026-09-04T00:12:00Z",
            id: 21,
            name: "Test Unit (repo-cli-1)",
            run_id: run.id,
            started_at: "2026-09-04T00:02:00Z",
          }),
          job({
            completed_at: "2026-09-04T00:11:30Z",
            id: 25,
            name: "Test Unit (repo-cli-2)",
            run_id: run.id,
            started_at: "2026-09-04T00:02:30Z",
          }),
          job({
            completed_at: "2026-09-04T00:11:40Z",
            id: 26,
            name: "Test Unit (repo-cli-3)",
            run_id: run.id,
            started_at: "2026-09-04T00:02:40Z",
          }),
          job({
            completed_at: "2026-09-04T00:11:50Z",
            id: 27,
            name: "Test Unit (repo-cli-4)",
            run_id: run.id,
            started_at: "2026-09-04T00:02:50Z",
          }),
          job({
            completed_at: "2026-09-04T00:10:00Z",
            id: 22,
            name: "Test Unit (unit-a)",
            run_id: run.id,
            started_at: "2026-09-04T00:03:00Z",
          }),
          job({
            completed_at: "2026-09-04T00:11:00Z",
            id: 23,
            name: "Test Unit (unit-b)",
            run_id: run.id,
            started_at: "2026-09-04T00:04:00Z",
          }),
          job({
            completed_at: "2026-09-04T00:15:00Z",
            id: 24,
            name: "Test Unit",
            run_id: run.id,
            started_at: "2026-09-04T00:01:00Z",
          }),
        ]),
      ]);

      expect(laneStat(report, "Test Unit").n).toBe(1);
      assertSome(laneStat(report, "Test Unit").p95Seconds, 780);
      expect(laneStat(report, "Test Unit").state).toBe("Pass");
    })
  );

  it.effect("admits the ten-shard Test Unit layout and refuses a run that mixes the two layouts", () =>
    Effect.gen(function* () {
      const tenShardNames = [
        "repo-cli-1",
        "repo-cli-2",
        "repo-cli-3",
        "repo-cli-4",
        "repo-cli-5",
        "repo-cli-6",
        "unit-a",
        "unit-b",
        "unit-c",
        "unit-d",
      ];
      const shardJobs = (run: CiWorkflowWindowRun, names: ReadonlyArray<string>) =>
        A.map(names, (partition, index) =>
          job({
            completed_at: "2026-11-05T00:12:00Z",
            id: 300 + index,
            name: `Test Unit (${partition})`,
            run_id: run.id,
            started_at: `2026-11-05T00:0${2 + (index % 3)}:00Z`,
          })
        );
      const aggregator = (run: CiWorkflowWindowRun) =>
        job({
          completed_at: "2026-11-05T00:15:00Z",
          id: 399,
          name: "Test Unit",
          run_id: run.id,
          started_at: "2026-11-05T00:01:00Z",
        });
      const complete = windowRun({ id: 300 });
      // Five repo-cli shards with unit-a, unit-c and unit-d: the old layout misses unit-b, the new one misses
      // repo-cli-6 and unit-b, so neither is whole and the span is incomplete.
      const mixed = windowRun({ id: 301 });
      const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
        windowRunJobs(complete, [...shardJobs(complete, tenShardNames), aggregator(complete)]),
        windowRunJobs(mixed, [
          ...shardJobs(mixed, [...A.take(tenShardNames, 5), "unit-a", "unit-c", "unit-d"]),
          aggregator(mixed),
        ]),
      ]);
      expect(laneStat(report, "Test Unit").n).toBe(1);
      // Earliest shard start 00:02 to aggregator completion 00:15.
      assertSome(laneStat(report, "Test Unit").p95Seconds, 780);
      expect(attributionStat(report, "Test Unit").incompleteEffectiveSpans).toBe(1);
    })
  );

  describe("planned Test Unit matrices", () => {
    const shard = (
      run: CiWorkflowWindowRun,
      id: number,
      partition: string,
      startedAt: string,
      conclusion = "success"
    ) =>
      job({
        completed_at: "2026-11-10T00:12:00Z",
        conclusion,
        id,
        name: `Test Unit (${partition})`,
        run_id: run.id,
        started_at: startedAt,
      });
    const aggregator = (run: CiWorkflowWindowRun, conclusion = "success") =>
      job({
        completed_at: "2026-11-10T00:15:00Z",
        conclusion,
        id: run.id * 10 + 9,
        name: "Test Unit",
        run_id: run.id,
        started_at: "2026-11-10T00:13:00Z",
      });
    const testPlan = (run: CiWorkflowWindowRun) =>
      job({
        completed_at: "2026-11-10T00:01:00Z",
        id: run.id * 10 + 8,
        name: "Test Plan",
        run_id: run.id,
        started_at: "2026-11-10T00:00:30Z",
      });
    const subset = (run: CiWorkflowWindowRun, conclusion = "success") => [
      shard(run, run.id * 10 + 1, "repo-cli-7", "2026-11-10T00:03:00Z"),
      shard(run, run.id * 10 + 2, "law-practice-8", "2026-11-10T00:02:00Z", conclusion),
      shard(run, run.id * 10 + 3, "unit-g", "2026-11-10T00:04:00Z"),
    ];

    it.effect("measures a planned subset from its earliest present shard to the aggregator", () =>
      Effect.gen(function* () {
        const run = windowRun({ id: 410 });
        const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
          windowRunJobs(run, [testPlan(run), ...subset(run), aggregator(run)]),
        ]);
        expect(laneStat(report, "Test Unit").n).toBe(1);
        // Earliest present shard start 00:02 to aggregator completion 00:15.
        assertSome(laneStat(report, "Test Unit").p95Seconds, 780);
        expect(attributionStat(report, "Test Unit").incompleteEffectiveSpans).toBe(0);
      })
    );

    it.effect("keeps the same subset incomplete without a Test Plan job", () =>
      Effect.gen(function* () {
        const run = windowRun({ id: 420 });
        const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
          windowRunJobs(run, [...subset(run), aggregator(run)]),
        ]);
        expect(laneStat(report, "Test Unit").n).toBe(0);
        expect(attributionStat(report, "Test Unit").incompleteEffectiveSpans).toBe(1);
      })
    );

    it.effect("attributes a failed present shard of a planned run as a failure", () =>
      Effect.gen(function* () {
        const run = windowRun({ id: 430 });
        const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
          windowRunJobs(run, [testPlan(run), ...subset(run, "failure"), aggregator(run, "failure")]),
        ]);
        expect(laneStat(report, "Test Unit").n).toBe(0);
        expect(attributionStat(report, "Test Unit").failures).toBe(1);
        expect(attributionStat(report, "Test Unit").incompleteEffectiveSpans).toBe(0);
      })
    );

    it.effect("keeps a planned run with no shard job incomplete", () =>
      Effect.gen(function* () {
        const run = windowRun({ id: 440 });
        const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
          windowRunJobs(run, [testPlan(run), aggregator(run)]),
        ]);
        expect(laneStat(report, "Test Unit").n).toBe(0);
        expect(attributionStat(report, "Test Unit").incompleteEffectiveSpans).toBe(1);
      })
    );

    // Shard overflow (2026-11-13): a partition routed to the self-hosted pool reports as
    // `Test Unit (<partition>) / Overflow`; it is the same shard of the same layout.
    it.effect("measures a shard routed to the overflow pool as part of its layout and pickup", () =>
      Effect.gen(function* () {
        const run = windowRun({ id: 450 });
        const routed = job({
          completed_at: "2026-11-10T00:12:00Z",
          id: 4504,
          labels: ["beep-fleet-overflow"],
          name: "Test Unit (repo-cli-7) / Overflow",
          run_id: run.id,
          started_at: "2026-11-10T00:01:30Z",
        });
        const [, ...hosted] = subset(run);
        const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
          windowRunJobs(run, [testPlan(run), routed, ...hosted, aggregator(run)]),
        ]);
        expect(laneStat(report, "Test Unit").n).toBe(1);
        // The routed shard started first, at 00:01:30, and the aggregator completed at 00:15.
        assertSome(laneStat(report, "Test Unit").p95Seconds, 810);
        expect(attributionStat(report, "Test Unit").incompleteEffectiveSpans).toBe(0);
        const pickups = A.filter(report.rows, (row) => row.population === "pickup" && row.lane === "Test Unit");
        expect(A.map(pickups, (row) => row.jobName)).toContain("Test Unit (repo-cli-7) / Overflow");
        expect(A.length(pickups)).toBe(3);
      })
    );

    it.effect("refuses a run whose shard ran both hosted and on the overflow pool", () =>
      Effect.gen(function* () {
        const run = windowRun({ id: 460 });
        const twice = job({
          completed_at: "2026-11-10T00:12:00Z",
          id: 4604,
          name: "Test Unit (repo-cli-7) / Overflow",
          run_id: run.id,
          started_at: "2026-11-10T00:01:30Z",
        });
        const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
          windowRunJobs(run, [testPlan(run), ...subset(run), twice, aggregator(run)]),
        ]);
        expect(laneStat(report, "Test Unit").n).toBe(0);
        expect(attributionStat(report, "Test Unit").incompleteEffectiveSpans).toBe(1);
      })
    );

    // Skip on success across both halves: a skipped Test Unit aggregator is a pass only when every planned
    // shard passed, whether it ran hosted or on the overflow pool.
    it.effect("passes a skipped aggregator only when the hosted and the overflow shards all passed", () =>
      Effect.gen(function* () {
        const routedRun = (id: number, conclusion: string) => {
          const run = windowRun({ id });
          const routed = job({
            completed_at: "2026-11-10T00:12:00Z",
            conclusion,
            id: id * 10 + 4,
            labels: ["beep-fleet-overflow"],
            name: "Test Unit (repo-cli-7) / Overflow",
            run_id: run.id,
            started_at: "2026-11-10T00:01:30Z",
          });
          const [, ...hosted] = subset(run);
          return windowRunJobs(run, [testPlan(run), routed, ...hosted, aggregator(run, "skipped")]);
        };
        const green = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [routedRun(470, "success")]);
        expect(laneStat(green, "Test Unit").n).toBe(1);
        expect(durationRowFor(green, "Test Unit").conclusion).toBe("success");
        const red = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
          routedRun(471, "failure"),
          routedRun(472, "cancelled"),
          routedRun(473, "skipped"),
        ]);
        expect(laneStat(red, "Test Unit").n).toBe(0);
        expect(attributionStat(red, "Test Unit").failures).toBe(2);
        expect(attributionStat(red, "Test Unit").cancellations).toBe(1);
      })
    );
  });

  describe("Docgen shards", () => {
    const docgenRun = (
      run: CiWorkflowWindowRun,
      jobs: ReadonlyArray<readonly [name: string, conclusion: string, startedAt: string, completedAt: string]>
    ) =>
      windowRunJobs(
        run,
        A.map(jobs, ([name, conclusion, startedAt, completedAt], index) =>
          job({
            completed_at: completedAt,
            conclusion,
            id: run.id * 10 + index,
            name,
            run_id: run.id,
            started_at: startedAt,
          })
        )
      );
    const shards = (thirdConclusion: string) =>
      [
        ["Heavy / Docgen (1)", "success", "2026-12-29T00:01:00Z", "2026-12-29T00:04:00Z"],
        ["Heavy / Docgen (2)", "success", "2026-12-29T00:01:30Z", "2026-12-29T00:04:10Z"],
        ["Heavy / Docgen (3)", thirdConclusion, "2026-12-29T00:01:10Z", "2026-12-29T00:04:30Z"],
      ] as const;
    const aggregator = (conclusion: string) =>
      ["Heavy / Docgen", conclusion, "2026-12-29T00:04:40Z", "2026-12-29T00:04:50Z"] as const;
    const shardedRun = (id: number) => windowRun({ created_at: DateTime.makeUnsafe("2026-12-29T00:00:00Z"), id });

    it.effect(
      "measures three green shards from the first start to the last finish when the aggregator is skipped",
      () =>
        Effect.gen(function* () {
          const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
            docgenRun(shardedRun(610), [...shards("success"), aggregator("skipped")]),
          ]);
          expect(laneStat(report, "Docgen").n).toBe(1);
          expect(durationRowFor(report, "Docgen").durationSeconds).toBe(210);
          expect(attributionStat(report, "Docgen").failures).toBe(0);
          expect(attributionStat(report, "Docgen").incompleteEffectiveSpans).toBe(0);
        })
    );

    it.effect("counts one failure for a red shard and one incomplete span for a missing shard", () =>
      Effect.gen(function* () {
        const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
          docgenRun(shardedRun(620), [...shards("failure"), aggregator("failure")]),
          docgenRun(shardedRun(621), [...A.take(shards("success"), 2), aggregator("failure")]),
        ]);
        expect(laneStat(report, "Docgen").n).toBe(0);
        expect(attributionStat(report, "Docgen").failures).toBe(1);
        expect(attributionStat(report, "Docgen").incompleteEffectiveSpans).toBe(1);
      })
    );

    it.effect("still measures a run from before the split as its single Docgen job", () =>
      Effect.gen(function* () {
        const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
          docgenRun(windowRun({ id: 630 }), [
            ["Heavy / Docgen", "success", "2026-09-04T00:01:00Z", "2026-09-04T00:08:22Z"],
          ]),
        ]);
        expect(durationRowFor(report, "Docgen").durationSeconds).toBe(442);
        expect(attributionStat(report, "Docgen").incompleteEffectiveSpans).toBe(0);
      })
    );
  });

  // The default window run is created at 2026-09-04T00:00:00Z.
  describe("verdict wait", () => {
    it.effect("measures a single-job lane from run creation to the job's completion", () =>
      Effect.gen(function* () {
        const run = windowRun({ id: 500 });
        const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
          windowRunJobs(run, [
            checkJobFor(run, "2026-09-04T00:02:00Z", "2026-09-04T00:06:00Z", "2026-09-04T00:09:00Z"),
          ]),
        ]);
        const row = durationRowFor(report, "Check");
        expect(row.durationSeconds).toBe(180);
        assertSome(row.verdictWaitSeconds, 540);
        assertSome(laneStat(report, "Check").waitP50Seconds, 540);
        assertSome(laneStat(report, "Check").waitP95Seconds, 540);
        deepStrictEqual(laneStat(report, "Check").breaches, []);
        expect(tsvCellFor(renderCiLaneTimingWindowTsv(report), "duration\tCheck", "verdictWaitSeconds")).toBe("540");
      })
    );

    it.effect("measures a sharded lane from run creation to its aggregator's completion", () =>
      Effect.gen(function* () {
        const run = windowRun({ id: 510 });
        const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
          windowRunJobs(run, [
            // Seven minutes of run-level queueing before the first shard was even created.
            job({
              completed_at: "2026-09-04T00:12:00Z",
              created_at: "2026-09-04T00:07:00Z",
              id: 511,
              name: "Lint (lint-a)",
              run_id: run.id,
              started_at: "2026-09-04T00:09:00Z",
            }),
            job({
              completed_at: "2026-09-04T00:13:00Z",
              created_at: "2026-09-04T00:07:00Z",
              id: 512,
              name: "Lint (lint-b)",
              run_id: run.id,
              started_at: "2026-09-04T00:10:00Z",
            }),
            job({
              completed_at: "2026-09-04T00:14:00Z",
              created_at: "2026-09-04T00:13:10Z",
              id: 513,
              name: "Lint",
              run_id: run.id,
              started_at: "2026-09-04T00:13:30Z",
            }),
          ]),
        ]);
        const row = durationRowFor(report, "Lint");
        // The duration starts at the earliest shard start (00:09); the wait starts at run creation (00:00).
        expect(row.durationSeconds).toBe(300);
        assertSome(row.verdictWaitSeconds, 840);
        assertNone(row.pickupSeconds);
        assertSome(laneStat(report, "Lint").waitP95Seconds, 840);
      })
    );

    // Skip on success (2026-11-13): an aggregator that took no runner because every shard passed concludes
    // `skipped`; the verdict is the last shard's completion.
    describe("aggregators skipped on success", () => {
      const isLintDurationRow = (row: CiLaneTimingWindowRowShape): row is CiLaneTimingDurationRowShape =>
        row.population === "duration" && row.lane === "Lint";
      const lintRun = (
        id: number,
        aggregator: { readonly conclusion: string; readonly completedAt: string | null },
        lintB = "success"
      ) => {
        const run = windowRun({ id });
        return windowRunJobs(run, [
          job({
            completed_at: "2026-09-04T00:12:00Z",
            created_at: "2026-09-04T00:07:00Z",
            id: id * 10 + 1,
            name: "Lint (lint-a)",
            run_id: run.id,
            started_at: "2026-09-04T00:09:00Z",
          }),
          job({
            completed_at: "2026-09-04T00:13:00Z",
            conclusion: lintB,
            created_at: "2026-09-04T00:07:00Z",
            id: id * 10 + 2,
            name: "Lint (lint-b)",
            run_id: run.id,
            started_at: "2026-09-04T00:10:00Z",
          }),
          job({
            completed_at: aggregator.completedAt,
            conclusion: aggregator.conclusion,
            created_at: "2026-09-04T00:13:02Z",
            id: id * 10 + 3,
            name: "Lint",
            run_id: run.id,
            started_at: aggregator.completedAt,
          }),
        ]);
      };

      it.effect("measures a skipped aggregator to its last shard's completion as a success", () =>
        Effect.gen(function* () {
          const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
            lintRun(520, { conclusion: "skipped", completedAt: "2026-09-04T00:13:03Z" }),
          ]);
          const row = durationRowFor(report, "Lint");
          // Earliest shard start 00:09 to the last shard's completion 00:13; the run was created at 00:00.
          expect(row.durationSeconds).toBe(240);
          assertSome(row.verdictWaitSeconds, 780);
          expect(row.conclusion).toBe("success");
          expect(laneStat(report, "Lint").n).toBe(1);
          expect(attributionStat(report, "Lint").failures).toBe(0);
        })
      );

      it.effect("keeps a ran aggregator's verdict and mixes both shapes in one window", () =>
        Effect.gen(function* () {
          const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
            lintRun(530, { conclusion: "success", completedAt: "2026-09-04T00:14:00Z" }),
            lintRun(540, { conclusion: "skipped", completedAt: "2026-09-04T00:13:03Z" }),
          ]);
          const waits = A.getSomes(A.map(A.filter(report.rows, isLintDurationRow), (row) => row.verdictWaitSeconds));
          // The aggregator that ran reports at 00:14; the skipped one at its last shard, 00:13.
          expect(A.sort(waits, Order.Number)).toStrictEqual([780, 840]);
          expect(laneStat(report, "Lint").n).toBe(2);
        })
      );

      it.effect("keeps a skipped aggregator beside a failed or cancelled shard a failure", () =>
        Effect.gen(function* () {
          const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
            lintRun(550, { conclusion: "skipped", completedAt: "2026-09-04T00:13:03Z" }, "failure"),
            lintRun(560, { conclusion: "skipped", completedAt: "2026-09-04T00:13:03Z" }, "cancelled"),
            lintRun(570, { conclusion: "skipped", completedAt: "2026-09-04T00:13:03Z" }, "skipped"),
          ]);
          expect(laneStat(report, "Lint").n).toBe(0);
          expect(attributionStat(report, "Lint").failures).toBe(2);
          expect(attributionStat(report, "Lint").cancellations).toBe(1);
        })
      );
    });

    it.effect("records no wait for a later attempt and keeps an attempt-one wait in a re-run run", () =>
      Effect.gen(function* () {
        // `run_started_at` was rewritten by the re-run; `created_at` was not, and the wait reads only it.
        const run = windowRun({
          id: 520,
          run_attempt: 2,
          run_started_at: O.some(DateTime.makeUnsafe("2026-09-04T02:00:00Z")),
        });
        const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
          windowRunJobs(run, [
            checkJobFor(run, "2026-09-04T00:01:00Z", "2026-09-04T00:02:00Z", "2026-09-04T00:05:00Z"),
            job({
              completed_at: "2026-09-04T02:05:00Z",
              created_at: "2026-09-04T02:00:00Z",
              id: 522,
              name: "Heavy / Check",
              run_attempt: 2,
              run_id: run.id,
              started_at: "2026-09-04T02:01:00Z",
            }),
          ]),
        ]);
        assertSome(durationRowFor(report, "Check").verdictWaitSeconds, 300);
        expect(laneStat(report, "Check").n).toBe(1);
        assertSome(laneStat(report, "Check").waitP95Seconds, 300);
        const laterRows = A.filter(report.rows, (row) => row.runAttempt === 2);
        expect(A.map(laterRows, (row) => row.population)).toStrictEqual(["attribution"]);
        expect(tsvCellFor(renderCiLaneTimingWindowTsv(report), "attribution\tCheck", "verdictWaitSeconds")).toBe("");
      })
    );

    it.effect("reads Breach (wait) when the duration passes and the wait does not", () =>
      Effect.gen(function* () {
        const run = windowRun({ id: 530 });
        const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
          windowRunJobs(run, [
            checkJobFor(run, "2026-09-04T00:20:00Z", "2026-09-04T00:22:00Z", "2026-09-04T00:24:00Z"),
          ]),
        ]);
        const check = laneStat(report, "Check");
        assertSome(check.p95Seconds, 120);
        assertSome(check.waitP95Seconds, 1_440);
        expect(check.state).toBe("Breach");
        deepStrictEqual(check.breaches, ["wait"]);
        const markdown = renderCiLaneTimingWindowMarkdown(report);
        expect(markdown).toContain(
          "| Check | 1 | 1 | 0 | 2m00s | 2m00s | 2m00s | 24m00s | **24m00s** | **Breach (wait)** |"
        );
        // A lane with no successful row fails both measures closed.
        expect(markdown).toContain("| Docgen | 0 | 0 | 0 | — | **—** | — | — | **—** | **Breach (duration, wait)** |");
      })
    );

    it.effect("keeps a garbled wait out of the wait percentiles and fails the wait closed", () =>
      Effect.gen(function* () {
        // The job claims to have completed before its run was created.
        const run = windowRun({ id: 540, created_at: DateTime.makeUnsafe("2026-09-04T01:00:00Z") });
        const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
          windowRunJobs(run, [
            checkJobFor(run, "2026-09-04T00:01:00Z", "2026-09-04T00:02:00Z", "2026-09-04T00:05:00Z"),
          ]),
        ]);
        const row = durationRowFor(report, "Check");
        expect(row.durationSeconds).toBe(180);
        assertNone(row.verdictWaitSeconds);
        expect(laneStat(report, "Check").n).toBe(1);
        assertNone(laneStat(report, "Check").waitP95Seconds);
        deepStrictEqual(laneStat(report, "Check").breaches, ["wait"]);
      })
    );

    it.effect("decodes a report whose rows predate the wait column, reading the wait as absent", () =>
      Effect.gen(function* () {
        const run = windowRun({ id: 550 });
        const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
          windowRunJobs(run, [
            checkJobFor(run, "2026-09-04T00:01:00Z", "2026-09-04T00:02:00Z", "2026-09-04T00:05:00Z"),
          ]),
        ]);
        assertSome(durationRowFor(report, "Check").verdictWaitSeconds, 300);
        // A row encoded before the column existed carries every field but `verdictWaitSeconds`.
        const legacy = yield* S.decodeUnknownEffect(CiLaneTimingWindowReport)({
          ...report,
          rows: A.map(report.rows, (row) =>
            row.population === "duration" ? Struct.omit(row, ["verdictWaitSeconds"]) : row
          ),
        });
        const legacyRow = durationRowFor(legacy, "Check");
        assertNone(legacyRow.verdictWaitSeconds);
        expect(legacyRow.durationSeconds).toBe(180);
        assertSome(legacyRow.pickupSeconds, 60);
        deepStrictEqual(legacy.laneStats, report.laneStats);
      })
    );
  });

  describe("Test Integration shards", () => {
    // #3005 sharded the lane at 2026-11-09T17:15:26Z; these runs are created after it unless stated.
    const shardedRun = (id: number) => windowRun({ created_at: DateTime.makeUnsafe("2026-11-12T00:00:00Z"), id });
    const lawPractice = (count: number) => A.makeBy(count, (index) => `lps-int-${index + 1}`);
    const nineteenAndRest = A.append(lawPractice(19), "int-rest");
    const sixteenAndRest = A.append(lawPractice(16), "int-rest");
    const shardJobs = (run: CiWorkflowWindowRun, partitions: ReadonlyArray<string>) =>
      A.map(partitions, (partition, index) =>
        job({
          completed_at: "2026-11-12T00:12:00Z",
          created_at: "2026-11-12T00:01:00Z",
          id: run.id * 100 + index,
          name: `Test Integration (${partition})`,
          run_id: run.id,
          started_at: `2026-11-12T00:0${3 + (index % 3)}:00Z`,
        })
      );
    const aggregator = (run: CiWorkflowWindowRun) =>
      job({
        completed_at: "2026-11-12T00:13:05Z",
        created_at: "2026-11-12T00:12:30Z",
        id: run.id * 100 + 99,
        name: "Heavy / Test Integration",
        run_id: run.id,
        started_at: "2026-11-12T00:13:00Z",
      });
    const testPlan = (run: CiWorkflowWindowRun) =>
      job({
        completed_at: "2026-11-12T00:00:50Z",
        created_at: "2026-11-12T00:00:05Z",
        id: run.id * 100 + 98,
        name: "Test Plan",
        run_id: run.id,
        started_at: "2026-11-12T00:00:20Z",
      });

    it.effect("measures the twenty-shard layout from its earliest shard to the aggregate and counts its pickups", () =>
      Effect.gen(function* () {
        const run = shardedRun(60);
        const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
          windowRunJobs(run, [testPlan(run), ...shardJobs(run, nineteenAndRest), aggregator(run)]),
        ]);
        const row = durationRowFor(report, "Test Integration");
        expect(row.jobName).toBe("Heavy / Test Integration");
        // Earliest shard start 00:03:00 to aggregate completion 00:13:05; run created 00:00:00.
        expect(row.durationSeconds).toBe(605);
        assertSome(row.verdictWaitSeconds, 785);
        expect(laneStat(report, "Test Integration").n).toBe(1);
        const pickups = A.filter(
          report.rows,
          (windowRow) => windowRow.population === "pickup" && windowRow.lane === "Test Integration"
        );
        expect(A.length(pickups)).toBe(20);
        expect(report.pickup.n).toBe(20);
        assertSome(report.pickup.p95Seconds, 240);
      })
    );

    it.effect("admits the sixteen-shard layout of #3005 without a Test Plan job", () =>
      Effect.gen(function* () {
        const run = shardedRun(61);
        const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
          windowRunJobs(run, [...shardJobs(run, sixteenAndRest), aggregator(run)]),
        ]);
        expect(laneStat(report, "Test Integration").n).toBe(1);
        assertSome(laneStat(report, "Test Integration").p95Seconds, 605);
        expect(attributionStat(report, "Test Integration").incompleteEffectiveSpans).toBe(0);
      })
    );

    it.effect("measures a planned subset that allocated only int-rest", () =>
      Effect.gen(function* () {
        const run = shardedRun(62);
        const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
          windowRunJobs(run, [testPlan(run), ...shardJobs(run, ["int-rest"]), aggregator(run)]),
        ]);
        expect(laneStat(report, "Test Integration").n).toBe(1);
        assertSome(laneStat(report, "Test Integration").p95Seconds, 605);
        assertSome(laneStat(report, "Test Integration").waitP95Seconds, 785);
      })
    );

    it.effect("keeps a sharded-era run with a missing shard incomplete", () =>
      Effect.gen(function* () {
        const run = shardedRun(63);
        const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
          windowRunJobs(run, [
            ...shardJobs(
              run,
              A.filter(nineteenAndRest, (partition) => partition !== "lps-int-3")
            ),
            aggregator(run),
          ]),
        ]);
        expect(laneStat(report, "Test Integration").n).toBe(0);
        expect(attributionStat(report, "Test Integration").incompleteEffectiveSpans).toBe(1);
      })
    );

    it.effect("measures a run older than the shards by its single Heavy / Test Integration job", () =>
      Effect.gen(function* () {
        const preShard = windowRun({ created_at: DateTime.makeUnsafe("2026-11-08T00:00:00Z"), id: 64 });
        const preShardWithoutJob = windowRun({ created_at: DateTime.makeUnsafe("2026-11-08T01:00:00Z"), id: 65 });
        const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, [
          windowRunJobs(preShard, [
            job({
              completed_at: "2026-11-08T00:50:00Z",
              created_at: "2026-11-08T00:01:00Z",
              id: 6_401,
              name: "Heavy / Test Integration",
              run_id: preShard.id,
              started_at: "2026-11-08T00:03:00Z",
            }),
          ]),
          // A pre-shard run that never created the job yields no row, as it did before the lane had a spec.
          windowRunJobs(preShardWithoutJob, [
            checkJobFor(preShardWithoutJob, "2026-11-08T01:01:00Z", "2026-11-08T01:02:00Z", "2026-11-08T01:05:00Z"),
          ]),
        ]);
        const row = durationRowFor(report, "Test Integration");
        expect(row.jobName).toBe("Heavy / Test Integration");
        expect(row.durationSeconds).toBe(2_820);
        assertSome(row.pickupSeconds, 120);
        assertSome(row.verdictWaitSeconds, 3_000);
        expect(laneStat(report, "Test Integration").n).toBe(1);
        expect(attributionStat(report, "Test Integration").incompleteEffectiveSpans).toBe(0);
        deepStrictEqual(laneStat(report, "Test Integration").breaches, ["duration", "wait"]);
      })
    );
  });

  // goals/ci-lane-economics decision of 2026-11-13: the tripwire moves from 5m00s to 10m00s for windows that start
  // on or after 2026-11-13T00:00:00Z.
  describe("queue tripwire by window", () => {
    // Both Lint shards are created at 00:00 and picked up `pickupMinutes` later, so the pickup p95 is that wait.
    const pickupReport = (since: O.Option<DateTime.Utc>, pickupMinutes: number) => {
      const run = windowRun({ created_at: DateTime.makeUnsafe("2026-11-13T00:00:00Z"), id: 700 });
      const startedAt = `2026-11-13T00:${Str.padStart(2, "0")(`${pickupMinutes}`)}:00Z`;
      return buildCiLaneTimingWindowReport(
        REQUIRED_CONTEXTS,
        [
          windowRunJobs(run, [
            job({
              completed_at: "2026-11-13T00:15:00Z",
              created_at: "2026-11-13T00:00:00Z",
              id: 701,
              name: "Lint (lint-a)",
              run_id: run.id,
              started_at: startedAt,
            }),
            job({
              completed_at: "2026-11-13T00:15:00Z",
              created_at: "2026-11-13T00:00:00Z",
              id: 702,
              name: "Lint (lint-b)",
              run_id: run.id,
              started_at: startedAt,
            }),
          ]),
        ],
        since
      );
    };

    it.effect("judges a window starting just before 2026-11-13 against 5m00s", () =>
      Effect.gen(function* () {
        const report = yield* pickupReport(O.some(DateTime.makeUnsafe("2026-11-12T23:59:59Z")), 7);
        expect(report.pickup.tripwireSeconds).toBe(300);
        assertTrue(report.pickup.breached);
        expect(renderCiLaneTimingWindowMarkdown(report)).toContain(
          "Queue tripwire: Breach — shard pickup p95 7m00s > 5m00s (n=2)."
        );
      })
    );

    it.effect("judges a window starting exactly at 2026-11-13T00:00:00Z against 10m00s", () =>
      Effect.gen(function* () {
        const report = yield* pickupReport(O.some(DateTime.makeUnsafe("2026-11-13T00:00:00Z")), 7);
        expect(report.pickup.tripwireSeconds).toBe(600);
        assertFalse(report.pickup.breached);
        expect(renderCiLaneTimingWindowMarkdown(report)).toContain(
          "Queue tripwire: Pass — shard pickup p95 7m00s ≤ 10m00s (n=2)."
        );
      })
    );

    it.effect("breaches a later window only above 10m00s", () =>
      Effect.gen(function* () {
        const report = yield* pickupReport(O.some(DateTime.makeUnsafe("2026-11-14T00:00:00Z")), 11);
        assertTrue(report.pickup.breached);
        expect(renderCiLaneTimingWindowMarkdown(report)).toContain(
          "Queue tripwire: Breach — shard pickup p95 11m00s > 10m00s (n=2)."
        );
      })
    );

    it.effect("uses the newest limit when the report is built without a window", () =>
      Effect.gen(function* () {
        const report = yield* pickupReport(O.none(), 7);
        expect(report.pickup.tripwireSeconds).toBe(600);
        assertFalse(report.pickup.breached);
      })
    );
  });

  it.effect("renders an unratified version without claiming a ratified context count", () =>
    Effect.gen(function* () {
      const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, []);
      const rulesetVersion = CiRulesetHistoryVersion.make({
        version_id: 99999999,
        updated_at: DateTime.makeUnsafe("2026-09-22T00:00:00Z"),
      });
      const markdown = renderCiLaneTimingWindowMarkdown({ ...report, rulesetVersion: O.some(rulesetVersion) });

      expect(markdown).toContain("required contexts: 18 (expected an unratified version");
      expect(markdown).toContain("version 99999999 effective 2026-09-22T00:00:00.000Z");
    })
  );

  it("retains a pending job status and reports unavailable pickup timestamps", () => {
    const row = ciLaneTimingRow(job({ conclusion: null, started_at: null, completed_at: null, status: "queued" }));

    expect(row.conclusion).toBe("queued");
    assertNone(row.durationSeconds);
    expect(renderCiLaneTimingsSummary(ciLaneTimingsReport([row]))).toContain(
      "no attempt-1 job carried both timestamps"
    );
  });

  it.effect("renders unavailable and passing queue tripwires", () =>
    Effect.gen(function* () {
      const emptyReport = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, []);
      expect(renderCiLaneTimingWindowMarkdown(emptyReport)).toContain(
        "Queue tripwire: unavailable — no attempt-one shard pickup carried both timestamps."
      );

      const run = windowRun({ id: 250 });
      const passingReport = yield* buildCiLaneTimingWindowReport(
        REQUIRED_CONTEXTS,
        [
          windowRunJobs(run, [
            job({
              completed_at: "2026-09-04T00:03:00Z",
              created_at: "2026-09-04T00:00:00Z",
              id: 251,
              name: "Lint (lint-a)",
              run_id: run.id,
              started_at: "2026-09-04T00:00:20Z",
            }),
            job({
              completed_at: "2026-09-04T00:04:00Z",
              created_at: "2026-09-04T00:00:00Z",
              id: 252,
              name: "Lint (lint-b)",
              run_id: run.id,
              started_at: "2026-09-04T00:00:30Z",
            }),
            job({
              completed_at: "2026-09-04T00:05:00Z",
              created_at: "2026-09-04T00:00:00Z",
              id: 253,
              name: "Lint",
              run_id: run.id,
              started_at: "2026-09-04T00:04:00Z",
            }),
          ]),
        ],
        O.some(run.created_at)
      );

      expect(passingReport.pickup.breached).toBe(false);
      expect(renderCiLaneTimingWindowMarkdown(passingReport)).toContain(
        "Queue tripwire: Pass — shard pickup p95 0m30s ≤ 5m00s"
      );
    })
  );

  it.effect("uses nearest rank for small p50 and p95 populations", () =>
    Effect.gen(function* () {
      const durations = [10, 20, 30];
      const runs = A.map(durations, (duration, index) => {
        const run = windowRun({ id: 300 + index });
        return windowRunJobs(run, [
          job({
            completed_at: `2026-09-04T00:00:${Str.padStart(2, "0")(`${duration}`)}Z`,
            created_at: "2026-09-04T00:00:00Z",
            id: 30 + index,
            name: "Heavy / Check",
            run_id: run.id,
            started_at: "2026-09-04T00:00:00Z",
          }),
        ]);
      });
      const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, runs);

      assertSome(laneStat(report, "Check").p50Seconds, 20);
      assertSome(laneStat(report, "Check").p95Seconds, 30);
      assertSome(laneStat(report, "Check").maxSeconds, 30);
    })
  );

  it.effect("fails closed when ruleset 10240248 does not normalize to a ratified context count", () =>
    Effect.gen(function* () {
      const exit = yield* Effect.exit(buildCiLaneTimingWindowReport(A.append(REQUIRED_CONTEXTS, "Extra Context"), []));

      assertTrue(exit._tag === "Failure");
      {
        const exitFailed = Exit.isFailure(exit);
        assertTrue(exitFailed);
        expect(exit.cause.toString()).toContain(
          "must expose a ratified required-context count (13 or 15 or 16 or 17 or 18); observed 19"
        );
      }
    })
  );

  it.effect("paginates three run pages and reapplies the half-open boundary before fetching jobs", () => {
    const commands = A.empty<string>();
    return Effect.gen(function* () {
      const report = yield* collectCiLaneTimingWindow(windowOptions({ headSha: O.some("included") }));

      expect(report.runCount).toBe(1);
      expect(report.contextCount).toBe(18);
      // A 2026-09-04 `--since` is judged against the tripwire in force then.
      expect(report.pickup.tripwireSeconds).toBe(300);
      assertSome(
        O.map(report.rulesetVersion, (version) => version.version_id),
        48600030
      );
      const population = "ruleset 10240248 version 48600030 effective 2026-09-03T17:12:53.589Z";
      expect(renderCiLaneTimingWindowSummary(report)).toContain(population);
      expect(renderCiLaneTimingWindowMarkdown(report)).toContain(population);
      expect(A.some(commands, Str.includes("rules/branches/main"))).toBe(false);
      const runPageCommands = A.filter(commands, (command) => Str.includes("/actions/workflows/")(command));
      expect(runPageCommands).toHaveLength(4);
      expect(
        A.some(
          runPageCommands,
          (command) => Str.includes("event=pull_request")(command) && Str.includes("page=3")(command)
        )
      ).toBe(true);
      expect(
        A.some(
          runPageCommands,
          (command) => Str.includes("event=push")(command) && Str.includes("branch=main")(command)
        )
      ).toBe(true);
      expect(
        A.some(commands, (command) => Str.includes("/actions/runs/102/attempts/1/jobs?per_page=100")(command))
      ).toBe(true);
      expect(A.some(commands, Str.includes("filter=all"))).toBe(false);
      const jobPageCommands = A.filter(commands, (command) =>
        Str.includes("/actions/runs/102/attempts/1/jobs")(command)
      );
      expect(jobPageCommands).toHaveLength(3);
      expect(A.some(jobPageCommands, (command) => Str.includes("page=3")(command))).toBe(true);
      expect(A.some(commands, (command) => Str.includes("/actions/runs/101/")(command))).toBe(false);
      expect(A.some(commands, (command) => Str.includes("/actions/runs/103/")(command))).toBe(false);
    }).pipe(Effect.provideService(CiLaneTimingGithubClient, windowGithubClient(commands)));
  });

  it.effect("refuses a census with an exhausted attempt read unless it is a preview, then stamps it", () => {
    const commands = A.empty<string>();
    const inner = windowGithubClient(commands);
    const failingAttempts = CiLaneTimingGithubClient.of({
      getJson: Effect.fn("TestCiLaneTimingGithubClient.failingAttempts")((endpoint: string) =>
        Str.includes("/attempts/")(endpoint)
          ? Effect.fail(CiCommandError.make({ message: `${endpoint} failed (HTTP 502) on every one of 5 attempts` }))
          : inner.getJson(endpoint)
      ),
    });
    return Effect.gen(function* () {
      const options = windowOptions({ headSha: O.some("included") });
      const refused = yield* collectCiLaneTimingWindow(options).pipe(Effect.exit);
      const refusedFailed = Exit.isFailure(refused);
      assertTrue(refusedFailed);
      const rendered = Exit.isFailure(refused) ? refused.cause.toString() : "";
      expect(rendered).toContain("run 102 attempt 1: job reads failed after every retry");

      const report = yield* collectCiLaneTimingWindow(options, true);
      deepStrictEqual(
        A.map(report.partialReads, (read) => [read.runId, read.attempt]),
        [[102, 1]]
      );
      const banner = renderCiLaneTimingWindowPreviewBanner(
        CiLaneTimingWindowGuardVerdict.make({
          partialReads: report.partialReads,
          preview: true,
          reasons: ["partial-read"],
          since: options.since,
          until: options.until,
        })
      );
      expect(banner).toContain("partial job reads (run 102 attempt 1)");
    }).pipe(Effect.provideService(CiLaneTimingGithubClient, failingAttempts));
  });

  it.effect("admits the ratified 17-context version after the removal", () => {
    const commands = A.empty<string>();
    return Effect.gen(function* () {
      // The removal lands inside this window, so only a preview may read it.
      const report = yield* collectCiLaneTimingWindow(
        windowOptions({
          until: DateTime.makeUnsafe("2026-09-12T01:46:53.355Z"),
        }),
        true
      );
      expect(report.contextCount).toBe(17);
      assertSome(
        O.map(report.rulesetVersion, (version) => version.version_id),
        49479116
      );
      expect(A.some(commands, Str.endsWith("/history/49479116"))).toBe(true);
      expect(A.some(commands, Str.includes("/actions/"))).toBe(true);
      const markdown = renderCiLaneTimingWindowMarkdown(report);
      expect(markdown).toContain(
        "- required contexts: 17 (expected 17; ruleset 10240248 version 49479116 effective 2026-09-12T01:46:53.354Z)"
      );
    }).pipe(Effect.provideService(CiLaneTimingGithubClient, windowGithubClient(commands)));
  });

  it.effect("admits the ratified 16-context version after the Lint Policy removal", () => {
    const commands = A.empty<string>();
    const historyJson =
      '[{"version_id":50918272,"updated_at":"2026-09-25T09:46:59.802-05:00"},{"version_id":49479116,"updated_at":"2026-09-11T20:46:53.354-05:00"}]';
    const snapshot16Json = Str.replace('{"context":"Heavy / Lint Policy"},', "")(RULESET_SNAPSHOT_17_JSON);
    const response = (endpoint: string) =>
      Str.includes("/history?")(endpoint)
        ? Effect.succeed(historyJson)
        : Str.endsWith("/history/50918272")(endpoint)
          ? Effect.succeed(snapshot16Json)
          : windowGithubResponse(endpoint);
    return Effect.gen(function* () {
      const report = yield* collectCiLaneTimingWindow(
        windowOptions({
          since: DateTime.makeUnsafe("2026-09-26T00:00:00Z"),
          until: DateTime.makeUnsafe("2026-10-03T00:00:00Z"),
        })
      );
      strictEqual(report.contextCount, 16);
      deepStrictEqual(
        O.map(report.rulesetVersion, (version) => version.version_id),
        O.some(50918272)
      );
      assertTrue(A.some(commands, Str.endsWith("/history/50918272")));
      assertTrue(
        Str.includes(
          "- required contexts: 16 (expected 16; ruleset 10240248 version 50918272 effective 2026-09-25T14:46:59.802Z)"
        )(renderCiLaneTimingWindowMarkdown(report))
      );
    }).pipe(Effect.provideService(CiLaneTimingGithubClient, windowGithubClient(commands, response)));
  });

  it.effect("admits the ratified 15-context version after the Knip removal", () => {
    const commands = A.empty<string>();
    const historyJson =
      '[{"version_id":54940515,"updated_at":"2026-10-27T04:49:40.844-05:00"},{"version_id":50918272,"updated_at":"2026-09-25T09:46:59.802-05:00"}]';
    const snapshot15Json = pipe(
      RULESET_SNAPSHOT_17_JSON,
      Str.replace('{"context":"Heavy / Lint Policy"},', ""),
      Str.replace('{"context":"Knip"},', "")
    );
    const response = (endpoint: string) =>
      Str.includes("/history?")(endpoint)
        ? Effect.succeed(historyJson)
        : Str.endsWith("/history/54940515")(endpoint)
          ? Effect.succeed(snapshot15Json)
          : windowGithubResponse(endpoint);
    return Effect.gen(function* () {
      const report = yield* collectCiLaneTimingWindow(
        windowOptions({
          since: DateTime.makeUnsafe("2026-10-28T00:00:00Z"),
          until: DateTime.makeUnsafe("2026-11-04T00:00:00Z"),
        })
      );
      strictEqual(report.contextCount, 15);
      deepStrictEqual(
        O.map(report.rulesetVersion, (version) => version.version_id),
        O.some(54940515)
      );
      assertTrue(A.some(commands, Str.endsWith("/history/54940515")));
      assertTrue(
        Str.includes(
          "- required contexts: 15 (expected 15; ruleset 10240248 version 54940515 effective 2026-10-27T09:49:40.844Z)"
        )(renderCiLaneTimingWindowMarkdown(report))
      );
    }).pipe(Effect.provideService(CiLaneTimingGithubClient, windowGithubClient(commands, response)));
  });

  it.effect("splits a span whose listing exceeds the 1000-run cap before paging it", () => {
    const commands = A.empty<string>();
    const historyJson =
      '[{"version_id":54940515,"updated_at":"2026-10-27T04:49:40.844-05:00"},{"version_id":50918272,"updated_at":"2026-09-25T09:46:59.802-05:00"}]';
    const snapshot15Json = pipe(
      RULESET_SNAPSHOT_17_JSON,
      Str.replace('{"context":"Heavy / Lint Policy"},', ""),
      Str.replace('{"context":"Knip"},', "")
    );
    const run = (id: number, createdAt: string) =>
      `{"created_at":"${createdAt}","event":"pull_request","head_branch":"lane-${id}","head_sha":"sha-${id}","id":${id},"run_attempt":1,"run_started_at":"${createdAt}","updated_at":"${createdAt}"}`;
    const firstHalf = encodeURIComponent("2026-10-28T00:00:00.000Z..2026-10-31T12:00:00.000Z");
    const secondHalf = encodeURIComponent("2026-10-31T12:00:00.000Z..2026-11-04T00:00:00.000Z");
    // First matching route wins; the capped full-span listing is the last workflow-runs route, so the
    // half-span listings are matched before it.
    const routes: ReadonlyArray<{ readonly matches: (endpoint: string) => boolean; readonly body: string }> = [
      { matches: Str.includes("/history?"), body: historyJson },
      { matches: Str.endsWith("/history/54940515"), body: snapshot15Json },
      { matches: Str.includes("event=push"), body: '{"total_count":0,"workflow_runs":[]}' },
      {
        matches: Str.includes(`created=${firstHalf}`),
        body: `{"total_count":1,"workflow_runs":[${run(201, "2026-10-29T10:00:00Z")}]}`,
      },
      {
        matches: Str.includes(`created=${secondHalf}`),
        body: `{"total_count":1,"workflow_runs":[${run(202, "2026-11-01T10:00:00Z")}]}`,
      },
      {
        matches: Str.includes("/actions/workflows/"),
        body: `{"total_count":1500,"workflow_runs":[${run(200, "2026-10-28T10:00:00Z")}]}`,
      },
    ];
    const response = (endpoint: string) =>
      O.match(
        A.findFirst(routes, (route) => route.matches(endpoint)),
        { onNone: () => windowGithubResponse(endpoint), onSome: (route) => Effect.succeed(route.body) }
      );
    return Effect.gen(function* () {
      const report = yield* collectCiLaneTimingWindow(
        windowOptions({
          since: DateTime.makeUnsafe("2026-10-28T00:00:00Z"),
          until: DateTime.makeUnsafe("2026-11-04T00:00:00Z"),
        })
      );
      // The capped full-span page is discarded; only the halves' runs are censused.
      strictEqual(report.runCount, 2);
      const runPageCommands = A.filter(commands, Str.includes("/actions/workflows/"));
      assertTrue(A.some(runPageCommands, Str.includes(`created=${firstHalf}`)));
      assertTrue(A.some(runPageCommands, Str.includes(`created=${secondHalf}`)));
      assertTrue(A.some(commands, Str.includes("/actions/runs/201/attempts/1/jobs")));
      assertTrue(A.some(commands, Str.includes("/actions/runs/202/attempts/1/jobs")));
      assertTrue(!A.some(commands, Str.includes("/actions/runs/200/")));
      deepStrictEqual(
        A.map(report.dayPeaks, (peak) => [peak.day, peak.peakRuns, peak.peakBranches]),
        [
          ["2026-10-29", 1, 1],
          ["2026-11-01", 1, 1],
        ]
      );
    }).pipe(Effect.provideService(CiLaneTimingGithubClient, windowGithubClient(commands, response)));
  });

  it("uses the head SHA as one branch identity when branch names are missing or empty", () => {
    const bounds = {
      head_sha: "same-head",
      run_started_at: O.some(DateTime.makeUnsafe("2026-10-28T10:00:00Z")),
      updated_at: O.some(DateTime.makeUnsafe("2026-10-28T10:20:00Z")),
    };
    const peaks = ciLaneTimingDayPeaks([
      windowRun({ ...bounds, id: 701, head_branch: O.none() }),
      windowRun({ ...bounds, id: 702, head_branch: O.some("") }),
    ]);

    deepStrictEqual(
      A.map(peaks, (peak) => [peak.day, peak.peakRuns, peak.peakBranches]),
      [["2026-10-28", 2, 1]]
    );
  });

  it("sweeps per-day peak CI-active runs and branches, carrying load across midnight", () => {
    const run = (id: number, branch: string, start: string, end: string) =>
      CiWorkflowWindowRun.make({
        created_at: DateTime.makeUnsafe(start),
        event: "pull_request",
        head_branch: O.some(branch),
        head_sha: `sha-${id}`,
        id,
        run_attempt: 1,
        run_started_at: O.some(DateTime.makeUnsafe(start)),
        updated_at: O.some(DateTime.makeUnsafe(end)),
      });
    const peaks = ciLaneTimingDayPeaks([
      // Three runs overlap at 10:10 on 10-28, but only two branches: `a` has two live runs.
      run(1, "a", "2026-10-28T10:00:00Z", "2026-10-28T10:20:00Z"),
      run(2, "a", "2026-10-28T10:05:00Z", "2026-10-28T10:15:00Z"),
      run(3, "b", "2026-10-28T10:10:00Z", "2026-10-28T10:30:00Z"),
      // Spans midnight: the tick attributes one live run and branch to 10-30.
      run(4, "c", "2026-10-29T23:50:00Z", "2026-10-30T00:10:00Z"),
      // No in-flight bounds: contributes nothing.
      CiWorkflowWindowRun.make({
        created_at: DateTime.makeUnsafe("2026-10-31T00:00:00Z"),
        event: "push",
        head_sha: "sha-5",
        id: 5,
        run_attempt: 1,
      }),
    ]);
    deepStrictEqual(
      A.map(peaks, (peak) => [peak.day, peak.peakRuns, peak.peakBranches]),
      [
        ["2026-10-28", 3, 2],
        ["2026-10-29", 1, 1],
        ["2026-10-30", 1, 1],
      ]
    );
    const report = CiLaneTimingWindowReport.make({
      attribution: [],
      contextCount: 15,
      dayPeaks: peaks,
      laneStats: [],
      pickup: {
        breached: false,
        maxSeconds: O.none(),
        n: 0,
        p50Seconds: O.none(),
        p95Seconds: O.none(),
        tripwireSeconds: 300,
      },
      requiredContexts: [],
      rulesetVersion: O.none(),
      rows: [],
      runCount: 5,
      schemaVersion: "ci-lane-timing-window/v1",
    });
    const markdown = renderCiLaneTimingWindowMarkdown(report);
    expect(markdown).toContain("## Per-day peak CI-active branches");
    expect(markdown).toContain("| 2026-10-28 | 3 | 2 | within cap |");
    expect(renderCiLaneTimingWindowSummary(report)).toContain(
      "peak CI-active branches: 2 on 2026-10-28 (within cap); 0 of 3 days above the cap of 6."
    );
  });

  it("names a day above the six-branch cap", () => {
    const run = (id: number) =>
      CiWorkflowWindowRun.make({
        created_at: DateTime.makeUnsafe("2026-10-31T12:00:00Z"),
        event: "pull_request",
        head_branch: O.some(`lane-${id}`),
        head_sha: `sha-${id}`,
        id,
        run_attempt: 1,
        run_started_at: O.some(DateTime.makeUnsafe("2026-10-31T12:00:00Z")),
        updated_at: O.some(DateTime.makeUnsafe("2026-10-31T12:30:00Z")),
      });
    const peaks = ciLaneTimingDayPeaks(A.map(A.range(1, 8), run));
    deepStrictEqual(
      A.map(peaks, (peak) => [peak.day, peak.peakRuns, peak.peakBranches]),
      [["2026-10-31", 8, 8]]
    );
    const report = CiLaneTimingWindowReport.make({
      attribution: [],
      contextCount: 15,
      dayPeaks: peaks,
      laneStats: [],
      pickup: {
        breached: false,
        maxSeconds: O.none(),
        n: 0,
        p50Seconds: O.none(),
        p95Seconds: O.none(),
        tripwireSeconds: 300,
      },
      requiredContexts: [],
      rulesetVersion: O.none(),
      rows: [],
      runCount: 8,
      schemaVersion: "ci-lane-timing-window/v1",
    });
    expect(renderCiLaneTimingWindowMarkdown(report)).toContain("| 2026-10-31 | 8 | 8 | above cap (+2) |");
  });

  it.effect("fails closed when a ratified version exposes a different context count", () => {
    const commands = A.empty<string>();
    const response = (endpoint: string) =>
      Str.endsWith("/history/49479116")(endpoint)
        ? Effect.succeed(RULESET_SNAPSHOT_18_JSON)
        : windowGithubResponse(endpoint);
    return Effect.gen(function* () {
      const exit = yield* Effect.exit(
        collectCiLaneTimingWindow(
          windowOptions({
            until: DateTime.makeUnsafe("2026-09-12T01:46:53.355Z"),
          })
        )
      );

      {
        const exitFailed = Exit.isFailure(exit);
        assertTrue(exitFailed);
        expect(exit.cause.toString()).toContain(
          "version 49479116 must expose exactly 17 required contexts; observed 18"
        );
      }
    }).pipe(Effect.provideService(CiLaneTimingGithubClient, windowGithubClient(commands, response)));
  });

  it.effect("fails closed against a ruleset version the packet has not ratified", () => {
    const commands = A.empty<string>();
    const unratifiedHistoryJson =
      '[{"version_id":50000000,"updated_at":"2026-09-15T00:00:00.000Z"},{"version_id":49479116,"updated_at":"2026-09-11T20:46:53.354-05:00"}]';
    const response = (endpoint: string) =>
      Str.includes("/history?")(endpoint)
        ? Effect.succeed(unratifiedHistoryJson)
        : Str.endsWith("/history/50000000")(endpoint)
          ? Effect.succeed(RULESET_SNAPSHOT_17_JSON)
          : windowGithubResponse(endpoint);
    return Effect.gen(function* () {
      const exit = yield* Effect.exit(
        collectCiLaneTimingWindow(
          windowOptions({
            until: DateTime.makeUnsafe("2026-09-16T00:00:00.000Z"),
          })
        )
      );
      {
        const exitFailed = Exit.isFailure(exit);
        assertTrue(exitFailed);
        expect(exit.cause.toString()).toContain(
          "Ruleset 10240248 version 50000000 is not a ratified admission population."
        );
      }
      expect(A.some(commands, Str.includes("/actions/"))).toBe(false);
    }).pipe(Effect.provideService(CiLaneTimingGithubClient, windowGithubClient(commands, response)));
  });

  it.effect("orders runs created in the same instant by id so page order cannot reorder the census", () => {
    const commands = A.empty<string>();
    const twinRunsJson =
      '{"total_count":2,"workflow_runs":[{"created_at":"2026-09-05T00:00:00Z","event":"pull_request","head_sha":"twin-b","id":302,"run_attempt":1},{"created_at":"2026-09-05T00:00:00Z","event":"pull_request","head_sha":"twin-a","id":301,"run_attempt":1}]}';
    const knipJobsJson = encodeCiWorkflowJobsPage(
      CiWorkflowJobsPage.make({ jobs: [job({ id: 303, name: "Knip", run_id: 301 })], total_count: 1 })
    ).pipe(Effect.orDie);
    const response = (endpoint: string) =>
      Str.includes("/actions/runs/")(endpoint)
        ? knipJobsJson
        : Str.includes("event=pull_request")(endpoint)
          ? Effect.succeed(twinRunsJson)
          : windowGithubResponse(endpoint);
    return Effect.gen(function* () {
      const report = yield* collectCiLaneTimingWindow(windowOptions({ event: "pull_request" }));

      expect(report.runCount).toBe(2);
      expect(A.dedupe(A.map(report.rows, (row) => row.runId))).toStrictEqual([301, 302]);
    }).pipe(Effect.provideService(CiLaneTimingGithubClient, windowGithubClient(commands, response)));
  });

  it.effect("excludes a ruleset version effective exactly at the exclusive end", () => {
    const commands = A.empty<string>();
    return Effect.gen(function* () {
      const report = yield* collectCiLaneTimingWindow(
        windowOptions({
          until: DateTime.makeUnsafe("2026-09-12T01:46:53.354Z"),
        })
      );
      expect(report.contextCount).toBe(18);
      assertSome(
        O.map(report.rulesetVersion, (version) => version.version_id),
        48600030
      );
      expect(A.some(commands, Str.endsWith("/history/49479116"))).toBe(false);
    }).pipe(Effect.provideService(CiLaneTimingGithubClient, windowGithubClient(commands)));
  });

  it.effect("selects a ruleset version that only appears on the second history page", () => {
    const commands = A.empty<string>();
    // A full first page of versions newer than the window end must not end the
    // search: the qualifying version lives on page two.
    const laterHistoryPageJson = `[${A.join(
      A.makeBy(100, (index) => `{"version_id":${90_000 + index},"updated_at":"2026-09-12T02:00:00.000Z"}`),
      ","
    )}]`;
    const response = (endpoint: string) =>
      Str.includes("/history?")(endpoint)
        ? Effect.succeed(Str.endsWith("&page=1")(endpoint) ? laterHistoryPageJson : RULESET_HISTORY_JSON)
        : windowGithubResponse(endpoint);
    return Effect.gen(function* () {
      const report = yield* collectCiLaneTimingWindow(windowOptions({ headSha: O.some("included") }));

      expect(report.contextCount).toBe(18);
      assertSome(
        O.map(report.rulesetVersion, (version) => version.version_id),
        48600030
      );
      const historyCommands = A.filter(commands, Str.includes("/history?"));
      expect(historyCommands).toHaveLength(2);
      expect(A.some(historyCommands, Str.includes("per_page=100&page=2"))).toBe(true);
    }).pipe(Effect.provideService(CiLaneTimingGithubClient, windowGithubClient(commands, response)));
  });

  it.effect("fails closed when no ruleset version strictly precedes the window end", () => {
    const commands = A.empty<string>();
    return Effect.gen(function* () {
      const exit = yield* Effect.exit(
        collectCiLaneTimingWindow(
          windowOptions({
            since: DateTime.makeUnsafe("2026-08-25T00:00:00Z"),
            until: DateTime.makeUnsafe("2026-08-26T04:16:24.765Z"),
          })
        )
      );
      {
        const exitFailed = Exit.isFailure(exit);
        assertTrue(exitFailed);
        expect(exit.cause.toString()).toContain(
          "Ruleset 10240248 has no history version strictly before 2026-08-26T04:16:24.765Z."
        );
      }
      expect(commands).toHaveLength(1);
    }).pipe(Effect.provideService(CiLaneTimingGithubClient, windowGithubClient(commands)));
  });

  it.effect("reads the live main rules when no ruleset version is requested", () => {
    const commands = A.empty<string>();
    // One rule per filter outcome: foreign ruleset, wrong rule type, matching
    // rule without parameters, and the matching rule that carries contexts.
    const liveRules =
      '[{"ruleset_id":1,"type":"required_status_checks","parameters":{"required_status_checks":[{"context":"Other"}]}},' +
      '{"ruleset_id":10240248,"type":"pull_request"},' +
      '{"ruleset_id":10240248,"type":"required_status_checks"},' +
      '{"ruleset_id":10240248,"type":"required_status_checks","parameters":{"required_status_checks":[{"context":"Heavy / Check"},{"context":"Lint"}]}}]';
    return Effect.gen(function* () {
      const contexts = yield* collectRequiredContexts();

      expect(contexts).toStrictEqual(["Heavy / Check", "Lint"]);
      expect(commands).toStrictEqual(["repos/{owner}/{repo}/rules/branches/main"]);
    }).pipe(
      Effect.provideService(
        CiLaneTimingGithubClient,
        windowGithubClient(commands, staticWindowGithubResponse(liveRules))
      )
    );
  });

  it.effect("rejects reversed collection bounds before reading GitHub", () => {
    const commands = A.empty<string>();
    return Effect.gen(function* () {
      const boundary = DateTime.makeUnsafe("2026-09-04T00:00:00Z");
      const exit = yield* Effect.exit(collectCiLaneTimingWindow(windowOptions({ since: boundary, until: boundary })));

      assertTrue(exit._tag === "Failure");
      {
        const exitFailed = Exit.isFailure(exit);
        assertTrue(exitFailed);
        expect(exit.cause.toString()).toContain("--since must be earlier than --until");
      }
      expect(commands).toStrictEqual([]);
    }).pipe(Effect.provideService(CiLaneTimingGithubClient, windowGithubClient(commands)));
  });

  it.effect("fails closed when a workflow-run page is empty before total_count is reached", () => {
    const commands = A.empty<string>();
    const response = (endpoint: string) =>
      Str.includes("/rulesets/")(endpoint)
        ? windowGithubResponse(endpoint)
        : Effect.succeed('{"total_count":1,"workflow_runs":[]}');
    return Effect.gen(function* () {
      const exit = yield* Effect.exit(collectCiLaneTimingWindow(windowOptions({ event: "pull_request" })));

      assertTrue(exit._tag === "Failure");
      {
        const exitFailed = Exit.isFailure(exit);
        assertTrue(exitFailed);
        expect(exit.cause.toString()).toContain("pull_request workflow-runs pagination ended after 0 of 1 runs");
      }
    }).pipe(Effect.provideService(CiLaneTimingGithubClient, windowGithubClient(commands, response)));
  });

  it.layer(laneTimingsCommandLayer, { timeout: "30 seconds" })((it) => {
    it.effect("dispatches recent CLI summary and TSV variants", () =>
      Effect.gen(function* () {
        yield* runLaneTimingsCommand(["--runs", "1"]);
        yield* runLaneTimingsCommand(["--runs", "1", "--tsv"]);

        const output = yield* testConsoleText();
        expect(output).toContain("ci lane timings");
        expect(output).toContain("runId\trunAttempt\tjobId\tjobName");
      }).pipe(withLaneTimingsCommandGithub)
    );
  });

  it.layer(laneTimingsCommandLayer, { timeout: "30 seconds" })((it) => {
    it.effect("rejects conflicting census formats and reversed CLI bounds", () =>
      Effect.gen(function* () {
        const formatsExit = yield* Effect.exit(runLaneTimingsCommand(["--window", "--tsv", "--markdown"]));
        const boundsExit = yield* Effect.exit(
          runLaneTimingsCommand(["--window", "--since", "2026-09-11T00:00:00Z", "--until", "2026-09-04T00:00:00Z"])
        );

        formatsExit.pipe(Exit.isFailure, assertTrue);
        boundsExit.pipe(Exit.isFailure, assertTrue);
        {
          const exitFailed = Exit.isFailure(formatsExit);
          assertTrue(exitFailed);
          expect(formatsExit.cause.toString()).toContain("Choose only one of --tsv or --markdown");
        }
        {
          const exitFailed = Exit.isFailure(boundsExit);
          assertTrue(exitFailed);
          expect(boundsExit.cause.toString()).toContain("--since must be earlier than --until");
        }
      }).pipe(withLaneTimingsCommandGithub)
    );
  });

  it.layer(laneTimingsCommandLayer, { timeout: "30 seconds" })((it) => {
    it.effect("dispatches every bounded CLI renderer with event and provenance filters", () => {
      const commands = A.empty<string>();
      return Effect.gen(function* () {
        yield* pinLaneTimingsClock(AFTER_CENSUS_WINDOW);
        yield* runLaneTimingsCommand([
          "--window",
          "--event",
          "pull_request",
          "--branch",
          "feature/census",
          "--head-sha",
          "included",
          "--since",
          "2026-09-04T00:00:00Z",
          "--until",
          "2026-09-11T00:00:00Z",
          "--tsv",
        ]);
        yield* runLaneTimingsCommand([
          "--window",
          "--event",
          "push",
          "--since",
          "2026-09-04T00:00:00Z",
          "--until",
          "2026-09-11T00:00:00Z",
          "--markdown",
        ]);
        yield* runLaneTimingsCommand([
          "--window",
          "--event",
          "push",
          "--branch",
          "release/census",
          "--since",
          "2026-09-04T00:00:00Z",
          "--until",
          "2026-09-11T00:00:00Z",
        ]);

        const output = yield* testConsoleText();
        expect(output).toContain("population\tlane\trunId\trunAttempt");
        expect(output).toContain("## Successful attempt-one durations");
        expect(output).toContain("ci lane timing window");
        // An exactly seven-day window that has already closed is a census, so no
        // renderer may stamp it as a preview.
        expect(output).not.toContain("PREVIEW");
        expect(output).not.toContain("Preview, not an admission census");
        expect(A.some(commands, Str.includes("event=pull_request&branch=feature%2Fcensus"))).toBe(true);
        expect(A.some(commands, Str.includes("event=push&branch=main"))).toBe(true);
        expect(A.some(commands, Str.includes("event=push&branch=release%2Fcensus"))).toBe(true);
      }).pipe(withWindowCommandGithub(commands));
    });
  });

  it.layer(laneTimingsCommandLayer, { timeout: "30 seconds" })((it) => {
    it.effect("refuses a census window whose cutoff has not arrived and reads no GitHub endpoint", () => {
      const commands = A.empty<string>();
      return Effect.gen(function* () {
        yield* pinLaneTimingsClock(INSIDE_CENSUS_WINDOW);
        const exit = yield* Effect.exit(
          runLaneTimingsCommand([
            "--window",
            "--since",
            "2026-09-23T00:00:00Z",
            "--until",
            "2026-09-30T00:00:00Z",
            "--markdown",
          ])
        );

        assertTrue(exit._tag === "Failure");
        const rendered = Exit.isFailure(exit) ? exit.cause.toString() : "";
        expect(rendered).toContain("--until 2026-09-30T00:00:00.000Z is in the future");
        expect(rendered).toContain("Pass --preview to run a preview that is never an admission census.");
        expect(commands).toStrictEqual([]);
      }).pipe(withWindowCommandGithub(commands));
    });
  });

  it.layer(laneTimingsCommandLayer, { timeout: "30 seconds" })((it) => {
    it.effect("refuses a closed census window one second short of seven days", () => {
      const commands = A.empty<string>();
      return Effect.gen(function* () {
        yield* pinLaneTimingsClock(AFTER_CENSUS_WINDOW);
        const exit = yield* Effect.exit(
          runLaneTimingsCommand(["--window", "--since", "2026-09-04T00:00:01Z", "--until", "2026-09-11T00:00:00Z"])
        );

        assertTrue(exit._tag === "Failure");
        const rendered = Exit.isFailure(exit) ? exit.cause.toString() : "";
        expect(rendered).toContain("window spans 6d 23h 59m 59s, under seven days");
        expect(rendered).not.toContain("is in the future");
        expect(commands).toStrictEqual([]);
      }).pipe(withWindowCommandGithub(commands));
    });
  });

  it.layer(laneTimingsCommandLayer, { timeout: "30 seconds" })((it) => {
    it.effect("stamps every preview of a partial window as a preview", () => {
      const commands = A.empty<string>();
      return Effect.gen(function* () {
        yield* pinLaneTimingsClock(INSIDE_CENSUS_WINDOW);
        yield* runLaneTimingsCommand([
          "--window",
          "--since",
          "2026-09-23T00:00:00Z",
          "--until",
          "2026-09-30T00:00:00Z",
          "--preview",
        ]);
        const summary = yield* lastLaneTimingsLog();
        yield* runLaneTimingsCommand([
          "--window",
          "--since",
          "2026-09-23T00:00:00Z",
          "--until",
          "2026-09-30T00:00:00Z",
          "--markdown",
          "--preview",
        ]);
        const markdown = yield* lastLaneTimingsLog();
        yield* runLaneTimingsCommand([
          "--window",
          "--since",
          "2026-09-23T00:00:00Z",
          "--until",
          "2026-09-30T00:00:00Z",
          "--tsv",
          "--preview",
        ]);
        const tsv = yield* lastLaneTimingsLog();
        const clause = "Window 2026-09-23T00:00:00.000Z → 2026-09-30T00:00:00.000Z: cutoff is in the future.";
        const banner = `> **Preview, not an admission census.** ${clause}`;

        expect(Str.startsWith("ci lane timing window (PREVIEW, not an admission census)")(summary)).toBe(true);
        expect(summary).toContain(banner);
        expect(Str.startsWith(banner)(markdown)).toBe(true);
        expect(markdown).toContain("## Successful attempt-one durations");
        // Machine-readable rows are stamped too, as a `#` comment above the
        // header row, so no preview output is paste-compatible with a census.
        expect(
          Str.startsWith(`# Preview, not an admission census. ${clause}\npopulation\tlane\trunId\trunAttempt`)(tsv)
        ).toBe(true);
      }).pipe(withWindowCommandGithub(commands));
    });
  });

  it.layer(laneTimingsCommandLayer, { timeout: "30 seconds" })((it) => {
    it.effect("stamps a preview of an admissible window as breaching no bound", () => {
      const commands = A.empty<string>();
      return Effect.gen(function* () {
        yield* pinLaneTimingsClock(AFTER_CENSUS_WINDOW);
        yield* runLaneTimingsCommand([
          "--window",
          "--since",
          "2026-09-04T00:00:00Z",
          "--until",
          "2026-09-11T00:00:00Z",
          "--preview",
        ]);

        const output = yield* testConsoleText();
        expect(output).toContain(
          "> **Preview, not an admission census.** Window 2026-09-04T00:00:00.000Z → 2026-09-11T00:00:00.000Z: no bound breached."
        );
      }).pipe(withWindowCommandGithub(commands));
    });
  });

  it.layer(laneTimingsCommandLayer, { timeout: "30 seconds" })((it) => {
    it.effect("banners a CLI preview whose attempt reads failed with every partial run", () => {
      const commands = A.empty<string>();
      return Effect.gen(function* () {
        yield* pinLaneTimingsClock(AFTER_CENSUS_WINDOW);
        yield* runLaneTimingsCommand([
          "--window",
          "--since",
          "2026-09-04T00:00:00Z",
          "--until",
          "2026-09-11T00:00:00Z",
          "--preview",
        ]);

        const output = yield* testConsoleText();
        // The window itself breaches no bound; only the unreadable attempt makes it a preview.
        expect(output).toContain(
          "> **Preview, not an admission census.** Window 2026-09-04T00:00:00.000Z → 2026-09-11T00:00:00.000Z: partial job reads (run 102 attempt 1)."
        );
        // Both page sizes were tried before the attempt was stamped partial.
        expect(A.some(commands, Str.includes("/actions/runs/102/attempts/1/jobs?per_page=100"))).toBe(true);
        expect(A.some(commands, Str.includes("/actions/runs/102/attempts/1/jobs?per_page=30"))).toBe(true);
      }).pipe(
        withCommandGithub((call) => {
          const endpoint = endpointOf(call);
          A.appendInPlace(commands, endpoint);
          return Str.includes("/attempts/")(endpoint)
            ? reply(404)({ message: "Not Found" })
            : windowGithubResponse(endpoint).pipe(Effect.runSync, decodeJsonText);
        })
      );
    });
  });

  it("assesses every census bound against the judging instant", () => {
    const now = DateTime.makeUnsafe("2026-09-30T00:00:00Z");
    const closedWeek = windowOptions({
      since: DateTime.makeUnsafe("2026-09-23T00:00:00Z"),
      until: now,
    });
    const openWeek = windowOptions({
      since: DateTime.makeUnsafe("2026-09-23T00:00:00.001Z"),
      until: DateTime.makeUnsafe("2026-09-30T00:00:00.001Z"),
    });
    const closedShortWeek = windowOptions({
      since: DateTime.makeUnsafe("2026-09-23T00:00:00.001Z"),
      until: now,
    });
    const openShortWeek = windowOptions({
      since: DateTime.makeUnsafe("2026-09-24T00:00:00Z"),
      until: DateTime.makeUnsafe("2026-09-30T00:00:00.001Z"),
    });

    // A cutoff exactly at `now` has arrived and a span of exactly seven days is
    // a full week, so both boundaries admit.
    expect(assessCiLaneTimingWindowBounds(closedWeek, now)).toStrictEqual([]);
    expect(assessCiLaneTimingWindowBounds(openWeek, now)).toStrictEqual(["future-cutoff"]);
    expect(assessCiLaneTimingWindowBounds(closedShortWeek, now)).toStrictEqual(["short-span"]);
    expect(assessCiLaneTimingWindowBounds(openShortWeek, now)).toStrictEqual(["future-cutoff", "short-span"]);
  });
});

// Ruleset version 49479116 removed `Heavy / Coverage Regression` at
// 2026-09-12T01:46:53.354Z, so a window over that instant straddles a
// required-context change the same way admission window 3 straddled 50918272.
const STRADDLING_SINCE = "2026-09-08T00:00:00Z";
const STRADDLING_UNTIL = "2026-09-15T00:00:00Z";
const COVERAGE_REMOVAL_STAMP =
  "Ruleset 10240248 version 49479116 effective 2026-09-12T01:46:53.354Z (after version 48600030) removed Coverage Regression; this census measures the window-end population for the whole window.";

const straddlingWindowOptions = () =>
  windowOptions({ since: DateTime.makeUnsafe(STRADDLING_SINCE), until: DateTime.makeUnsafe(STRADDLING_UNTIL) });

const populationChangeSummary = (change: CiRulesetPopulationChange) => ({
  added: change.addedContexts,
  previous: O.map(change.previousVersion, (version) => version.version_id),
  removed: change.removedContexts,
  version: change.version.version_id,
});

const historyVersion = (version_id: number, iso: string) =>
  CiRulesetHistoryVersion.make({ version_id, updated_at: DateTime.makeUnsafe(iso) });

describe("ci lane timing ruleset changes inside the window", () => {
  it.effect("refuses a window a required-context change lands inside before reading any workflow run", () => {
    const commands = A.empty<string>();
    return Effect.gen(function* () {
      const exit = yield* Effect.exit(collectCiLaneTimingWindow(straddlingWindowOptions()));

      assertTrue(exit._tag === "Failure");
      assertTrue(
        Str.includes(
          "required contexts changed inside the window: ruleset 10240248 version 49479116 effective 2026-09-12T01:46:53.354Z (after version 48600030) removed Coverage Regression. Pass --preview to run a preview that is never an admission census."
        )(Exit.isFailure(exit) ? exit.cause.toString() : "")
      );
      assertTrue(A.some(commands, Str.endsWith("/history/48600030")));
      assertTrue(A.some(commands, Str.endsWith("/history/49479116")));
      assertFalse(A.some(commands, Str.includes("/actions/")));
    }).pipe(Effect.provideService(CiLaneTimingGithubClient, windowGithubClient(commands)));
  });

  it.effect("stamps the change above every rendering of a straddled preview", () => {
    const commands = A.empty<string>();
    return Effect.gen(function* () {
      const report = yield* collectCiLaneTimingWindow(straddlingWindowOptions(), true);
      const blockquote = `> **Required contexts changed inside the window.** ${COVERAGE_REMOVAL_STAMP}`;

      strictEqual(report.contextCount, 17);
      deepStrictEqual(A.map(report.populationChanges, populationChangeSummary), [
        { added: [], previous: O.some(48600030), removed: ["Coverage Regression"], version: 49479116 },
      ]);
      assertTrue(Str.startsWith(`${blockquote}\n\n- required contexts: 17`)(renderCiLaneTimingWindowMarkdown(report)));
      assertTrue(Str.includes(blockquote)(renderCiLaneTimingWindowSummary(report)));
      assertTrue(
        Str.startsWith(`# Required contexts changed inside the window. ${COVERAGE_REMOVAL_STAMP}\npopulation\tlane`)(
          renderCiLaneTimingWindowTsv(report)
        )
      );
    }).pipe(Effect.provideService(CiLaneTimingGithubClient, windowGithubClient(commands)));
  });

  it.effect("lists a ruleset edit that kept the required checks without refusing the census", () => {
    const commands = A.empty<string>();
    const historyJson =
      '[{"version_id":48600030,"updated_at":"2026-09-03T12:12:53.589-05:00"},{"version_id":47676581,"updated_at":"2026-08-25T23:16:24.765-05:00"}]';
    const response = (endpoint: string) =>
      Str.includes("/history?")(endpoint)
        ? Effect.succeed(historyJson)
        : Str.endsWith("/history/47676581")(endpoint)
          ? Effect.succeed(RULESET_SNAPSHOT_18_JSON)
          : windowGithubResponse(endpoint);
    return Effect.gen(function* () {
      const report = yield* collectCiLaneTimingWindow(
        windowOptions({ since: DateTime.makeUnsafe("2026-09-01T00:00:00Z") })
      );

      strictEqual(report.contextCount, 18);
      deepStrictEqual(A.map(report.populationChanges, populationChangeSummary), [
        { added: [], previous: O.some(47676581), removed: [], version: 48600030 },
      ]);
      deepStrictEqual(assessCiLaneTimingWindowPopulation(report.populationChanges), []);
      assertTrue(A.some(commands, Str.includes("/actions/")));
      const sentence =
        "Ruleset 10240248 version 48600030 effective 2026-09-03T17:12:53.589Z (after version 47676581) left the required contexts unchanged.";
      assertTrue(
        Str.startsWith(`> **Ruleset edit inside the window.** ${sentence}`)(renderCiLaneTimingWindowMarkdown(report))
      );
      assertTrue(
        Str.startsWith(`# Ruleset edit inside the window. ${sentence}\npopulation\tlane`)(
          renderCiLaneTimingWindowTsv(report)
        )
      );
    }).pipe(Effect.provideService(CiLaneTimingGithubClient, windowGithubClient(commands, response)));
  });

  it.effect("treats a version effective exactly at the window start as the starting population", () => {
    const commands = A.empty<string>();
    return Effect.gen(function* () {
      const report = yield* collectCiLaneTimingWindow(
        windowOptions({
          since: DateTime.makeUnsafe("2026-09-12T01:46:53.354Z"),
          until: DateTime.makeUnsafe("2026-09-19T01:46:53.354Z"),
        })
      );

      strictEqual(report.contextCount, 17);
      deepStrictEqual(report.populationChanges, []);
      assertFalse(A.some(commands, Str.endsWith("/history/48600030")));
    }).pipe(Effect.provideService(CiLaneTimingGithubClient, windowGithubClient(commands)));
  });

  it.effect("renders an added context in the first known ruleset version without inventing a predecessor", () =>
    Effect.gen(function* () {
      const report = yield* buildCiLaneTimingWindowReport(REQUIRED_CONTEXTS, []);
      const change = CiRulesetPopulationChange.make({
        addedContexts: ["Lint Policy"],
        previousVersion: O.none(),
        removedContexts: [],
        version: historyVersion(49000001, "2026-09-09T00:00:00Z"),
      });
      const changed = { ...report, populationChanges: [change] };
      const clause = "version 49000001 effective 2026-09-09T00:00:00.000Z (no earlier version) added Lint Policy";

      expect(renderCiLaneTimingWindowMarkdown(changed)).toContain(clause);
      expect(renderCiLaneTimingWindowSummary(changed)).toContain(clause);
      expect(renderCiLaneTimingWindowTsv(changed)).toContain(clause);
      deepStrictEqual(assessCiLaneTimingWindowPopulation(changed.populationChanges), ["population-change"]);
    })
  );

  it("judges only a version that added or removed a required context as a population change", () => {
    const edit = CiRulesetPopulationChange.make({
      addedContexts: [],
      previousVersion: O.some(historyVersion(48600030, "2026-09-03T17:12:53.589Z")),
      removedContexts: [],
      version: historyVersion(49000000, "2026-09-08T00:00:00Z"),
    });
    const addition = CiRulesetPopulationChange.make({
      addedContexts: ["Lint Policy"],
      previousVersion: O.none(),
      removedContexts: [],
      version: historyVersion(49000001, "2026-09-09T00:00:00Z"),
    });

    deepStrictEqual(assessCiLaneTimingWindowPopulation([]), []);
    deepStrictEqual(assessCiLaneTimingWindowPopulation([edit]), []);
    deepStrictEqual(assessCiLaneTimingWindowPopulation([edit, addition]), ["population-change"]);
  });

  it.layer(laneTimingsCommandLayer, { timeout: "30 seconds" })((it) => {
    it.effect("refuses a straddled CLI census and banners its preview with the population change", () => {
      const commands = A.empty<string>();
      return Effect.gen(function* () {
        yield* pinLaneTimingsClock(AFTER_CENSUS_WINDOW);
        const exit = yield* Effect.exit(
          runLaneTimingsCommand(["--window", "--since", STRADDLING_SINCE, "--until", STRADDLING_UNTIL])
        );

        assertTrue(exit._tag === "Failure");
        assertTrue(
          Str.includes("required contexts changed inside the window: ruleset 10240248 version 49479116")(
            Exit.isFailure(exit) ? exit.cause.toString() : ""
          )
        );
        assertFalse(A.some(commands, Str.includes("/actions/")));

        yield* runLaneTimingsCommand([
          "--window",
          "--since",
          STRADDLING_SINCE,
          "--until",
          STRADDLING_UNTIL,
          "--markdown",
          "--preview",
        ]);
        const markdown = yield* lastLaneTimingsLog();

        assertTrue(
          Str.startsWith(
            "> **Preview, not an admission census.** Window 2026-09-08T00:00:00.000Z → 2026-09-15T00:00:00.000Z: required contexts changed inside the window."
          )(markdown)
        );
        assertTrue(
          Str.includes(`> **Required contexts changed inside the window.** ${COVERAGE_REMOVAL_STAMP}`)(markdown)
        );
      }).pipe(withWindowCommandGithub(commands));
    });
  });
});
