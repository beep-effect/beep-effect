import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { GitHubClient } from "@beep/github/GitHubClient";
import { GitHubError } from "@beep/github/GitHubError";
import { Repo, RepoRef } from "@beep/github/Repo";
import {
  CiCommandError,
  CiWorkflowJob,
  CiWorkflowJobsClient,
  ciMedianOf,
  ciTimestampSpanSeconds,
  collectCiWorkflowRunAttemptJobs,
  ghApiJson,
  githubStatusSuffix,
  withCiGithub,
} from "@beep/repo-cli/commands/Ci";
import { A, Str } from "@beep/utils";
import { describe, expect, it } from "@effect/vitest";
import { assertExitSuccess, assertNone, assertSome, assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as TestClock from "effect/testing/TestClock";
import { githubFetch, reply, unreachable } from "./support/GithubFetch.ts";
import { provideSpawner } from "./support/ScriptedProcess.ts";

interface ScriptedGithubFailure {
  readonly reason: string;
  readonly status?: number;
}

const failureReply = (failure: ScriptedGithubFailure) =>
  failure.status === undefined ? unreachable(failure.reason) : reply(failure.status)({ message: failure.reason });

const githubFailingFirst = (failures: ReadonlyArray<ScriptedGithubFailure>) => {
  const pending = A.copy(failures);
  const state = { requests: 0 };
  const api = githubFetch(() => {
    state.requests += 1;
    const scripted = pending.shift();
    return scripted === undefined ? { id: 42 } : failureReply(scripted);
  });
  return { fetch: api.fetch, state };
};

const githubLayer = (fetch: typeof globalThis.fetch) =>
  Layer.mergeAll(
    GitHubClient.layerFromToken({ token: Redacted.make("ghs_fixture"), retry: "off", fetch }),
    Repo.layer(RepoRef.make({ owner: "beep-effect", repo: "beep-effect" }))
  );

const forkRead = Effect.fn("TestCiWorkflowJobs.forkRead")((fetch: typeof globalThis.fetch) =>
  Effect.flatMap(Layer.build(githubLayer(fetch)), (context) =>
    Effect.provideContext(ghApiJson("repos/{owner}/{repo}/actions/runs/42"), context)
  ).pipe(Effect.scoped, Effect.exit, Effect.forkChild)
);

const passSeconds = (seconds: number) =>
  Effect.forEach(A.range(1, seconds), () => TestClock.adjust("1 second"), { concurrency: 1, discard: true });

const readPastEveryBackoff = Effect.fn("TestCiWorkflowJobs.readPastEveryBackoff")(function* (
  fetch: typeof globalThis.fetch
) {
  const fiber = yield* forkRead(fetch);
  yield* passSeconds(1_200);
  return yield* Fiber.join(fiber);
});

const renderedFailure = <A, E>(exit: Exit.Exit<A, E>): string => (Exit.isFailure(exit) ? exit.cause.toString() : "");

const BAD_RECORD_MAC: ScriptedGithubFailure = {
  reason: 'Post "https://api.github.com/graphql": local error: tls: bad record MAC',
};

describe("ci GitHub reads", () => {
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
        provideSpawner(ScriptedSpawner.make(() => ({ exit: 1, stderr: "no process is expected" }))),
        Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_GH_APP_ID: "1" }))
      );
      expect(message).toContain("a GitHub App identity needs BEEP_GH_APP_ID");
    })
  );

  it.effect("retries transport, 5xx gateway, and secondary-rate-limit failures with backoff", () =>
    Effect.gen(function* () {
      const github = githubFailingFirst([
        BAD_RECORD_MAC,
        { reason: "read tcp 10.0.0.2:51234->140.82.112.6:443: read: connection reset by peer" },
        { status: 502, reason: "Bad Gateway" },
        { status: 429, reason: "secondary rate limit reached, retry later" },
      ]);
      const exit = yield* readPastEveryBackoff(github.fetch);
      assertExitSuccess(exit, { id: 42 });
      expect(github.state.requests).toBe(5);
    })
  );

  it.effect("fails a 404 API error immediately without retrying", () =>
    Effect.gen(function* () {
      const github = githubFailingFirst([{ status: 404, reason: "Not Found" }]);
      const exit = yield* readPastEveryBackoff(github.fetch);
      expect(renderedFailure(exit)).toContain(
        "GitHub API repos/{owner}/{repo}/actions/runs/42 failed (HTTP 404): Not Found"
      );
      expect(github.state.requests).toBe(1);
    })
  );

  it.effect("does not retry a 500 GitHub answered itself", () =>
    Effect.gen(function* () {
      const github = githubFailingFirst([{ status: 500, reason: "Internal Server Error" }]);
      const exit = yield* readPastEveryBackoff(github.fetch);
      expect(renderedFailure(exit)).toContain("(HTTP 500)");
      expect(github.state.requests).toBe(1);
    })
  );

  it.effect("does not treat the rate-limit phrase as transient under any other status", () =>
    Effect.gen(function* () {
      const github = githubFailingFirst([
        { status: 422, reason: "Validation Failed: secondary rate limit mentioned in a message" },
      ]);
      const exit = yield* readPastEveryBackoff(github.fetch);
      expect(renderedFailure(exit)).toContain("(HTTP 422)");
      expect(github.state.requests).toBe(1);
    })
  );

  it.effect("waits at least a minute before retrying a secondary rate limit", () =>
    Effect.gen(function* () {
      const github = githubFailingFirst([
        {
          status: 403,
          reason: "You have exceeded a secondary rate limit. Please wait a few minutes before you try again.",
        },
      ]);
      const fiber = yield* forkRead(github.fetch);

      yield* passSeconds(59);
      expect(github.state.requests).toBe(1);
      yield* passSeconds(180);
      const exit = yield* Fiber.join(fiber);
      assertExitSuccess(exit, { id: 42 });
      expect(github.state.requests).toBe(2);
    })
  );

  it.effect("gives up after five transient attempts and reports the last failure", () =>
    Effect.gen(function* () {
      const github = githubFailingFirst(A.replicate(BAD_RECORD_MAC, 6));
      const exit = yield* readPastEveryBackoff(github.fetch);
      const rendered = renderedFailure(exit);
      expect(rendered).toContain("on every one of 5 attempts");
      expect(rendered).toContain("bad record MAC");
      expect(github.state.requests).toBe(5);
    })
  );
});

const attemptJob = (id: number, runAttempt: number, name = `Job ${id}`) =>
  CiWorkflowJob.make({
    completed_at: "2026-11-09T16:33:13Z",
    conclusion: "success",
    created_at: "2026-11-09T16:32:00Z",
    id,
    labels: ["ubuntu-24.04"],
    name,
    run_attempt: runAttempt,
    run_id: 7,
    started_at: "2026-11-09T16:32:13Z",
    status: "completed",
  });

const jobsPage = (jobs: ReadonlyArray<CiWorkflowJob>, totalCount = A.length(jobs)) => ({
  jobs: A.map(jobs, (job) => ({ ...job })),
  total_count: totalCount,
});

const jobsClient = (
  reads: Array<string>,
  routes: ReadonlyArray<{ readonly matches: (endpoint: string) => boolean; readonly body: unknown }>
) =>
  CiWorkflowJobsClient.of({
    getJson: Effect.fn("TestCiWorkflowJobsClient.getJson")(
      (endpoint: string): Effect.Effect<unknown, CiCommandError> => {
        A.appendInPlace(reads, endpoint);
        return O.match(
          A.findFirst(routes, (route) => route.matches(endpoint)),
          {
            onNone: () =>
              Effect.fail(CiCommandError.make({ message: `${endpoint} failed (HTTP 502) on every one of 5 attempts` })),
            onSome: (route) => Effect.succeed(route.body),
          }
        );
      }
    ),
  });

describe("ci per-attempt job reads", () => {
  it.effect("unions attempts by (id, run_attempt) and keeps rerun copies as their own rows", () => {
    const reads = A.empty<string>();
    return Effect.gen(function* () {
      const read = yield* collectCiWorkflowRunAttemptJobs(7, 2);

      deepStrictEqual(
        A.map(read.jobs, (job) => [job.id, job.run_attempt]),
        [
          [1, 1],
          [2, 1],
          [3, 2],
        ]
      );
      deepStrictEqual(read.partialReads, []);
      assertTrue(A.every(reads, Str.includes("/actions/runs/7/attempts/")));
    }).pipe(
      Effect.provideService(
        CiWorkflowJobsClient,
        jobsClient(reads, [
          {
            matches: Str.includes("/attempts/1/"),
            body: jobsPage([attemptJob(1, 1), attemptJob(2, 1), attemptJob(2, 1)]),
          },
          { matches: Str.includes("/attempts/2/"), body: jobsPage([attemptJob(3, 2, "Job 1")]) },
        ])
      )
    );
  });

  it.effect("reads every page of an attempt", () => {
    const reads = A.empty<string>();
    return Effect.gen(function* () {
      const read = yield* collectCiWorkflowRunAttemptJobs(7, 1);

      deepStrictEqual(
        A.map(read.jobs, (job) => job.id),
        [1, 2]
      );
      expect(A.length(reads)).toBe(2);
    }).pipe(
      Effect.provideService(
        CiWorkflowJobsClient,
        jobsClient(reads, [
          { matches: Str.endsWith("&page=1"), body: jobsPage([attemptJob(1, 1)], 2) },
          { matches: Str.endsWith("&page=2"), body: jobsPage([attemptJob(2, 1)], 2) },
        ])
      )
    );
  });

  it.effect("re-reads an attempt in pages of 30 when its 100-job pages exhaust their retries", () => {
    const reads = A.empty<string>();
    return Effect.gen(function* () {
      const read = yield* collectCiWorkflowRunAttemptJobs(7, 1);

      deepStrictEqual(
        A.map(read.jobs, (job) => job.id),
        [1]
      );
      deepStrictEqual(read.partialReads, []);
      assertTrue(A.some(reads, Str.includes("per_page=100")));
    }).pipe(
      Effect.provideService(
        CiWorkflowJobsClient,
        jobsClient(reads, [{ matches: Str.includes("per_page=30"), body: jobsPage([attemptJob(1, 1)]) }])
      )
    );
  });

  it.effect("stamps an exhausted attempt as a partial read instead of dropping the run", () => {
    const reads = A.empty<string>();
    return Effect.gen(function* () {
      const read = yield* collectCiWorkflowRunAttemptJobs(7, 3);

      deepStrictEqual(
        A.map(read.jobs, (job) => job.id),
        [1, 3]
      );
      deepStrictEqual(
        A.map(read.partialReads, (partial) => [partial.runId, partial.attempt]),
        [[7, 2]]
      );
      expect(O.getOrThrow(A.head(read.partialReads)).message).toContain("HTTP 502");
    }).pipe(
      Effect.provideService(
        CiWorkflowJobsClient,
        jobsClient(reads, [
          { matches: Str.includes("/attempts/1/"), body: jobsPage([attemptJob(1, 1)]) },
          { matches: Str.includes("/attempts/3/"), body: jobsPage([attemptJob(3, 3)]) },
        ])
      )
    );
  });

  it.effect.each([
    {
      name: "a page that ends before its own total_count",
      body: (endpoint: string) =>
        Str.endsWith("&page=1")(endpoint) ? jobsPage([attemptJob(1, 1)], 2) : jobsPage([], 2),
      message: "ended after 1 of 2 jobs",
    },
    {
      name: "a job without run_attempt",
      body: () => ({
        jobs: [
          {
            completed_at: null,
            conclusion: null,
            created_at: "2026-08-06T12:00:00Z",
            id: 991,
            name: "Test Unit",
            run_id: 7,
            started_at: null,
            status: "queued",
          },
        ],
        total_count: 1,
      }),
      message: "Failed to decode jobs page 1 for run 7.",
    },
  ])("reports $name as a partial read", ({ body, message }) =>
    Effect.gen(function* () {
      const read = yield* collectCiWorkflowRunAttemptJobs(7, 1);

      deepStrictEqual(read.jobs, []);
      expect(O.getOrThrow(A.head(read.partialReads)).message).toContain(message);
    }).pipe(
      Effect.provideService(
        CiWorkflowJobsClient,
        jobsClient(A.empty<string>(), [
          { matches: Str.endsWith("&page=1"), body: body("&page=1") },
          { matches: Str.endsWith("&page=2"), body: body("&page=2") },
        ])
      )
    )
  );
});

describe("ci job times", () => {
  it("takes the midpoint of an even number of samples and no median of none", () => {
    assertSome(ciMedianOf([40, 10, 30, 20]), 25);
    assertSome(ciMedianOf([30, 10, 20]), 20);
    assertNone(ciMedianOf([]));
  });

  it("reads a negative or unfinished span as missing, never as a fast job", () => {
    assertNone(ciTimestampSpanSeconds("2026-08-06T12:10:00Z", "2026-08-06T12:00:00Z"));
    assertNone(ciTimestampSpanSeconds(null, "2026-08-06T12:00:00Z"));
  });
});
