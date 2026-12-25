import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { GitHubClient } from "@beep/github/GitHubClient";
import { Repo, RepoRef } from "@beep/github/Repo";
import { ActionOutputs } from "@beep/github-actions/ActionOutputs";
import {
  CiRerunRunnerLossInput,
  CiWorkflowJob,
  ciRerunRunnerLossCommand,
  DependencyReview,
  DependencyReviewLive,
  DependencyReviewRequest,
  decideRunnerLossRerun,
  GithubPolicyClient,
  GithubPolicyClientLive,
  RunnerLossFailedJob,
  RunnerLossHead,
  RunnerLossJobEvidence,
  RunnerLossRerunDecision,
  RunnerLossRerunInput,
  RunnerLossRerunReason,
  RunnerLossRerunReport,
  RunnerLossRun,
  renderRunnerLossRerunSummary,
  runCiRerunRunnerLoss,
  runnerLossCopiedFrom,
  runnerLossFailedJob,
  runnerLossJobHistory,
  runnerLossJobReruns,
} from "@beep/repo-cli/commands/Ci";
import {
  classifyNormalizedLog,
  detectYeetMonitorFlakeClass,
  FailedJobLogStep,
  GithubJobRecord,
  GithubJobStepRecord,
  GithubTransportFetch,
  githubJobHasFailedStep,
  isolateFailedJobLogSteps,
  jobLogRulesOutFlake,
  MonitorRerunWorkflow,
  monitorRerunWorkflowSupported,
} from "@beep/repo-cli/test/SharedInternals";
import { findRepoRoot } from "@beep/repo-utils/Root";
import { provideScopedLayer } from "@beep/test-utils";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { assertNone, assertSome, deepStrictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { flow, pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as Redacted from "effect/Redacted";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as TestConsole from "effect/testing/TestConsole";
import { githubFetch, reply, unreachable } from "./support/GithubFetch.ts";
import { provideSpawner } from "./support/ScriptedProcess.ts";
import { parseWorkflowYaml, yamlAt } from "./support/WorkflowYaml.ts";
import type { GithubFetchCall } from "./support/GithubFetch.ts";

const encodeJson = flow(S.encodeUnknownResult(S.fromJsonString(S.Unknown)), Result.getOrThrow);
const LOST_MESSAGE =
  "The self-hosted runner lost communication with the server. Verify the machine is running and has a healthy network connection.";
const SHA = "c81bbe770a2898edc2f6c62921ee14bfa339315c";
const NEWER_SHA = "d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1";

const run = (values: Partial<RunnerLossRun> = {}) =>
  RunnerLossRun.make({
    id: 36763005302,
    name: "Check",
    event: "pull_request",
    status: "completed",
    conclusion: "failure",
    run_attempt: 1,
    head_sha: SHA,
    head_branch: "refactor/literal-kit-trim",
    head_owner: "beep-effect",
    pull_requests: [1338],
    ...values,
  });
const lost = (id: number, name: string, reruns = 0) =>
  RunnerLossFailedJob.make({ id, name, runnerName: `beep-ci-i-${id}`, runnerLoss: true, reruns });
const red = (id: number, name: string) => RunnerLossFailedJob.make({ id, name, runnerName: null, runnerLoss: false });
const input = (values: Partial<RunnerLossRerunInput> = {}) =>
  RunnerLossRerunInput.make({
    run: run(),
    attempt: 1,
    failedJobs: [lost(11, "Heavy / Lint Policy")],
    head: RunnerLossHead.make({ status: "current" }),
    ...values,
  });
const step = (name: string, conclusion: string | null) => ({ name, conclusion, started_at: null, completed_at: null });
const restJob = (id: number, conclusion: string | null, steps: ReadonlyArray<ReturnType<typeof step>>) =>
  CiWorkflowJob.make({
    completed_at: "2026-09-30T20:01:54Z",
    conclusion,
    created_at: "2026-09-30T19:37:00Z",
    id,
    name: `Heavy / Job ${id}`,
    run_attempt: 1,
    run_id: 36763005302,
    runner_name: `beep-ci-i-${id}`,
    started_at: "2026-09-30T19:38:28Z",
    status: "completed",
    steps,
  });
const lostSteps = [step("Set up job", "success"), step("Run verification lane", null)];
const failedSteps = [step("Set up job", "success"), step("Run verification lane", "failure")];

const evidence = (annotations: ReadonlyArray<string>, reruns = 0) =>
  RunnerLossJobEvidence.make({ annotations, reruns });
const report = (decision: RunnerLossRerunDecision, dryRun = false) =>
  renderRunnerLossRerunSummary(RunnerLossRerunReport.make({ decision, dryRun }));
// One job of a given attempt; `startedAt` tells a job that ran apart from a copy.
const attemptJob = (
  id: number,
  name: string,
  attempt: number,
  startedAt: string,
  conclusion: string | null = "failure"
) =>
  CiWorkflowJob.make({
    ...restJob(id, conclusion, conclusion === "failure" ? lostSteps : [step("Set up job", "success")]),
    name,
    run_attempt: attempt,
    started_at: startedAt,
    completed_at: startedAt,
  });

describe("monitor workflow policy and hard bounds", () => {
  it("admits exactly the PR workflows and safe push subset while refusing unsafe event types", () => {
    expect(MonitorRerunWorkflow.literals).toHaveLength(6);
    for (const name of MonitorRerunWorkflow.literals) {
      expect(monitorRerunWorkflowSupported(name, "pull_request")).toBe(true);
      for (const event of ["workflow_dispatch", "workflow_run", "schedule", "pull_request_target"]) {
        expect(monitorRerunWorkflowSupported(name, event)).toBe(false);
      }
    }
    expect(monitorRerunWorkflowSupported("Vercel Deploy", "push")).toBe(false);
    expect(monitorRerunWorkflowSupported("Deploy CI runners", "push")).toBe(false);
    expect(monitorRerunWorkflowSupported("Heavy", "pull_request")).toBe(false);
    expect(monitorRerunWorkflowSupported("Check", "push")).toBe(true);
  });

  it("cannot enlarge either hard cap or evaluate a future attempt", () => {
    expect(decideRunnerLossRerun(input({ maxJobReruns: 99, failedJobs: [lost(11, "Check", 1)] })).reason).toBe(
      "job-reruns-exhausted"
    );
    expect(decideRunnerLossRerun(input({ maxAttempt: 99, attempt: 8, run: run({ run_attempt: 8 }) })).reason).toBe(
      "attempt-cap"
    );
    expect(decideRunnerLossRerun(input({ attempt: 2 })).reason).toBe("attempt-already-rerun");
  });
});

describe("proven retry history", () => {
  it("rejects invalid attempts and a current job whose execution differs from the retained row", () => {
    const job = attemptJob(11, "Check", 1, "2026-09-30T20:00:00Z");
    for (const invalidRunAttempt of [0, 1.5]) {
      const invalid = CiWorkflowJob.make({ ...job, run_attempt: invalidRunAttempt });
      assertNone(runnerLossJobHistory(invalid, [invalid]));
    }
    const changed = CiWorkflowJob.make({ ...job, completed_at: "2026-09-30T20:01:00Z" });
    assertNone(runnerLossJobHistory(changed, [job]));
  });

  it("distinguishes copies, actual executions and first work after a skipped attempt", () => {
    const first = attemptJob(11, "Check", 1, "2026-09-30T20:00:00Z");
    const copy = CiWorkflowJob.make({ ...first, id: 21, run_attempt: 2 });
    const retry = CiWorkflowJob.make({
      ...first,
      id: 22,
      run_attempt: 2,
      started_at: "2026-09-30T21:00:00Z",
      completed_at: "2026-09-30T21:01:00Z",
    });
    assertSome(
      O.map(runnerLossJobHistory(copy, [first, copy]), (history) => history.reruns),
      0
    );
    assertSome(
      O.flatMap(runnerLossJobHistory(copy, [first, copy]), (history) => history.origin),
      first
    );
    assertSome(
      O.map(runnerLossJobHistory(retry, [first, retry]), (history) => history.reruns),
      1
    );
    const skipped = CiWorkflowJob.make({ ...first, conclusion: "skipped", started_at: null, completed_at: null });
    assertSome(
      O.map(runnerLossJobHistory(retry, [skipped, retry]), (history) => history.reruns),
      0
    );
  });

  it("refuses missing, duplicate, reversed, changed or foreign execution evidence", () => {
    const first = attemptJob(11, "Check", 1, "2026-09-30T20:00:00Z");
    const current = CiWorkflowJob.make({
      ...first,
      id: 21,
      run_attempt: 2,
      started_at: "2026-09-30T21:00:00Z",
      completed_at: "2026-09-30T21:01:00Z",
    });
    for (const history of [
      [current],
      [first, first, current],
      [CiWorkflowJob.make({ ...first, started_at: null }), current],
      [first, CiWorkflowJob.make({ ...current, completed_at: "2026-09-30T20:00:00Z" })],
      [CiWorkflowJob.make({ ...first, run_id: 99 }), current],
      [
        first,
        CiWorkflowJob.make({
          ...current,
          started_at: first.started_at,
          completed_at: first.completed_at,
          conclusion: "success",
        }),
      ],
    ])
      assertNone(runnerLossJobHistory(current, history));
  });
});

describe("runner-loss job detection", () => {
  it("counts a failed job as lost only with the annotation and no failed step", () => {
    expect(runnerLossFailedJob(restJob(1, "failure", lostSteps), evidence([LOST_MESSAGE])).runnerLoss).toBe(true);
    expect(runnerLossFailedJob(restJob(2, "failure", failedSteps), evidence([LOST_MESSAGE])).runnerLoss).toBe(false);
    expect(
      runnerLossFailedJob(restJob(3, "failure", lostSteps), evidence(["Process completed with exit code 1."]))
        .runnerLoss
    ).toBe(false);
    expect(runnerLossFailedJob(restJob(4, "cancelled", lostSteps), evidence([LOST_MESSAGE])).runnerLoss).toBe(false);
    const hosted = "The hosted runner: GitHub Actions 12 lost communication with the server.";
    deepStrictEqual(
      runnerLossFailedJob(evidence([hosted], 2))(restJob(5, "FAILURE", lostSteps)),
      RunnerLossFailedJob.make({
        id: 5,
        name: "Heavy / Job 5",
        runnerName: "beep-ci-i-5",
        runnerLoss: true,
        flakeClass: O.some("runner-loss"),
        reruns: 2,
      })
    );
  });

  it("reads a failed step from a job record", () => {
    const record = (conclusion: string | null) =>
      GithubJobRecord.make({
        conclusion: "failure",
        databaseId: 1,
        name: "Heavy / Check",
        status: "completed",
        steps: [GithubJobStepRecord.make({ name: "Run verification lane", conclusion })],
      });
    expect(githubJobHasFailedStep(record("failure"))).toBe(true);
    expect(githubJobHasFailedStep(record("success"))).toBe(false);
    expect(githubJobHasFailedStep(record(null))).toBe(false);
  });
});

describe("runner-loss job lineage", () => {
  const docgen = "Heavy / Docgen";
  it("traces a copied job with blank annotations to the earliest attempt it came from", () => {
    const original = attemptJob(10, docgen, 1, "2026-09-30T20:00:00Z");
    const copies = [
      attemptJob(20, docgen, 2, "2026-09-30T20:00:00Z"),
      attemptJob(30, docgen, 3, "2026-09-30T20:00:00Z"),
    ];
    const runJobs = [copies[1]!, copies[0]!, original];
    deepStrictEqual(
      O.map(runnerLossCopiedFrom(copies[1]!, runJobs), (job) => job.id),
      O.some(10)
    );
    assertNone(runnerLossCopiedFrom(runJobs)(original));
    assertNone(runnerLossCopiedFrom(attemptJob(40, docgen, 4, "2026-09-30T23:00:00Z"), runJobs));
    const unstarted = CiWorkflowJob.make({ ...attemptJob(50, docgen, 2, "2026-09-30T20:00:00Z"), started_at: null });
    assertNone(runnerLossCopiedFrom(unstarted, [CiWorkflowJob.make({ ...original, started_at: null })]));
  });

  it("counts the attempts after the first in which a job actually ran", () => {
    const runJobs = [
      attemptJob(10, docgen, 1, "2026-09-30T20:00:00Z"),
      attemptJob(20, docgen, 2, "2026-09-30T21:00:00Z"),
      attemptJob(30, docgen, 3, "2026-09-30T21:00:00Z"),
      attemptJob(40, docgen, 4, "2026-09-30T22:00:00Z"),
      attemptJob(41, "Heavy / Check", 4, "2026-09-30T22:00:00Z"),
    ];
    expect(runnerLossJobReruns(runJobs[0]!, runJobs)).toBe(0);
    expect(runnerLossJobReruns(runJobs[2]!, runJobs)).toBe(1);
    expect(runnerLossJobReruns(runJobs)(runJobs[3]!)).toBe(2);
  });
});

describe("runner-loss rerun decision", () => {
  it("does nothing for a run that is still running or did not fail", () => {
    const running = decideRunnerLossRerun(input({ run: run({ status: "in_progress", conclusion: null }) }));
    expect(running.reason).toBe("run-not-completed");
    const green = decideRunnerLossRerun(input({ run: run({ conclusion: "success" }), failedJobs: [] }));
    expect(green.rerun).toBe(false);
    expect(green.reason).toBe("run-not-failed");
    assertNone(green.rerunJob);
  });

  it("skips a failed run without a lost job and names its red", () => {
    const decision = decideRunnerLossRerun(input({ failedJobs: [red(12, "Heavy / Check")] }));
    expect(decision.reason).toBe("no-runner-loss");
    assertNone(decision.rerunJob);
    const summary = report(decision);
    expect(summary).toContain(
      "- Not chosen, failed for another reason (runs again only if it needs the re-run job): Heavy / Check"
    );
    expect(summary).toContain("| Heavy / Check | `12` | unknown | failed | 0 | not chosen: not runner loss |");
  });

  it("escapes a pipe in a job name so the summary table keeps its columns", () => {
    const summary = report(decideRunnerLossRerun(input({ failedJobs: [red(15, "Test (node | bun)")] })));
    expect(summary).toContain("| Test (node \\| bun) | `15` | unknown | failed | 0 | not chosen: not runner loss |");
    expect(summary).not.toContain("| Test (node | bun) |");
  });

  it("renders a newline in a job name as <br> so the summary row stays on one line", () => {
    const summary = report(decideRunnerLossRerun(input({ failedJobs: [red(16, "Test\nnode")] })));
    expect(summary).toContain("| Test<br>node | `16` | unknown | failed | 0 | not chosen: not runner loss |");
  });

  it("re-runs only one lost job and leaves the real failure red and named", () => {
    const decision = decideRunnerLossRerun(
      input({ failedJobs: [lost(11, "Heavy / Lint Policy"), red(12, "Check"), lost(13, "Heavy / Docgen")] })
    );
    expect(decision.reason).toBe("runner-loss");
    assertSome(
      O.map(decision.rerunJob, (job) => job.id),
      11
    );
    const summary = report(decision);
    expect(summary).toContain("re-ran Heavy / Lint Policy with `gh run rerun --job 11`");
    expect(summary).toContain(
      "- Not chosen, failed for another reason (runs again only if it needs the re-run job): Check"
    );
    expect(summary).toContain("| Heavy / Lint Policy | `11` | beep-ci-i-11 | runner lost | 0 | re-run requested |");
    expect(summary).toContain(
      "| Heavy / Docgen | `13` | beep-ci-i-13 | runner lost | 0 | waits for the next attempt |"
    );
    expect(summary).toContain("| Check | `12` | unknown | failed | 0 | not chosen: not runner loss |");
    expect(summary).not.toContain("--failed");
    expect(report(decision, true)).toContain(
      "| Heavy / Lint Policy | `11` | beep-ci-i-11 | runner lost | 0 | would re-run |"
    );
  });

  it("re-runs the lost job with the fewest reruns and stops a job at its bound", () => {
    const decision = decideRunnerLossRerun(
      input({
        run: run({ run_attempt: 4 }),
        attempt: 4,
        failedJobs: [lost(11, "Heavy / Lint Policy", 3), lost(13, "Heavy / Docgen", 2), lost(14, "Heavy / Check", 0)],
      })
    );
    assertSome(
      O.map(decision.rerunJob, (job) => job.id),
      14
    );
    const summary = report(decision);
    expect(summary).toContain("- Left red, re-run 1 times already: Heavy / Lint Policy");
    expect(summary).toContain(
      "| Heavy / Lint Policy | `11` | beep-ci-i-11 | runner lost | 3 | left red: re-run 3 times already |"
    );
    const exhausted = decideRunnerLossRerun(
      input({ run: run({ run_attempt: 4 }), attempt: 4, failedJobs: [lost(11, "Heavy / Lint Policy", 3)] })
    );
    expect(exhausted.reason).toBe("job-reruns-exhausted");
    expect(report(exhausted)).toContain("every lost job was already re-run 1 times");
  });

  it("skips an attempt that was already re-run and stops every job at the run ceiling", () => {
    expect(decideRunnerLossRerun(input({ run: run({ run_attempt: 2 }), attempt: 1 })).reason).toBe(
      "attempt-already-rerun"
    );
    expect(decideRunnerLossRerun(input({ run: run({ run_attempt: 7 }), attempt: 7 })).rerun).toBe(true);
    const ceiling = decideRunnerLossRerun(
      input({
        run: run({ run_attempt: 8 }),
        attempt: 8,
        failedJobs: [lost(11, "Heavy / Lint Policy", 0), lost(13, "Heavy / Docgen", 3)],
      })
    );
    expect(ceiling.reason).toBe("attempt-cap");
    const summary = report(ceiling);
    expect(summary).toContain("- Left red, run ceiling reached: Heavy / Lint Policy");
    expect(summary).toContain("- Left red, re-run 1 times already: Heavy / Docgen");
    expect(summary).toContain("the run reached attempt 8, the run ceiling");
  });

  it("never re-runs a superseded, closed, unsupported, or unread head", () => {
    const superseded = decideRunnerLossRerun(
      input({ head: RunnerLossHead.make({ status: "superseded", currentSha: O.some(NEWER_SHA) }) })
    );
    expect(superseded.reason).toBe("superseded-head");
    assertNone(superseded.rerunJob);
    const summary = report(superseded);
    expect(summary).toContain(`- Current head: \`${NEWER_SHA}\``);
    expect(summary).toContain("| Heavy / Lint Policy | `11` | beep-ci-i-11 | runner lost | 0 | not re-run |");
    const reasons = A.map(["no-open-pull-request", "unsupported-event", "unchecked"] as const, (status) =>
      decideRunnerLossRerun(input({ head: RunnerLossHead.make({ status }) }))
    );
    deepStrictEqual(
      A.map(reasons, (decision) => decision.reason),
      ["no-open-pull-request", "unsupported-event", "head-unchecked"]
    );
    expect(A.every(reasons, (decision) => !decision.rerun)).toBe(true);
  });

  it("explains every reason in the summary", () => {
    const sentences = A.map(RunnerLossRerunReason.literals, (reason) =>
      report(
        RunnerLossRerunDecision.make({
          rerun: false,
          reason,
          runId: 1,
          attempt: 8,
          maxAttempt: 8,
          maxJobReruns: 3,
          lostJobs: [],
          otherFailedJobs: [],
        })
      )
    );
    expect(A.every(sentences, (summary) => Str.includes("- Verdict: skipped (")(summary))).toBe(true);
    expect(A.length(A.dedupe(sentences))).toBe(A.length(RunnerLossRerunReason.literals));
  });

  it("renders a skip without a job table", () => {
    const summary = report(decideRunnerLossRerun(input({ run: run({ conclusion: "success" }), failedJobs: [] })));
    expect(summary).toBe(
      "## Runner-loss rerun\n\n- Run: `36763005302`, attempt 1 (run ceiling 8, 1 reruns per job)\n- Verdict: skipped (`run-not-failed`): the run did not fail\n"
    );
  });
});

// One scripted GitHub answer, keyed as the `gh` call it replaces: a REST read by its
// `repos/{owner}/{repo}/...` endpoint, the job rerun by `run rerun --job <id>`. Exit 0 answers the output as
// JSON, exit 1 a refusal (HTTP 403), and a negative exit a request that never reaches GitHub.
type GhReply = readonly [key: string, exitCode: number, output: string];
const REPO_PATH = "/repos/beep-effect/beep-effect";
const RERUN_PATH = /^\/repos\/beep-effect\/beep-effect\/actions\/jobs\/(\d+)\/rerun$/u;
const decodeOutput = S.decodeResult(S.fromJsonString(S.Unknown));
const argvOf = (call: GithubFetchCall): ReadonlyArray<string> =>
  pipe(
    O.fromNullishOr(RERUN_PATH.exec(call.url.pathname)),
    O.filter(() => call.method === "POST"),
    O.match({
      onNone: () => [
        "api",
        `repos/{owner}/{repo}${Str.slice(Str.length(REPO_PATH))(call.url.pathname)}${call.url.search}`,
      ],
      onSome: (match) => ["run", "rerun", "--job", match[1] ?? ""],
    })
  );
const keyOf = (argv: ReadonlyArray<string>) => (argv[0] === "api" ? (argv[1] ?? "") : A.join(argv, " "));
const answer = (replies: ReadonlyArray<GhReply>) => (call: GithubFetchCall) => {
  const key = keyOf(argvOf(call));
  return O.match(
    A.findFirst(replies, ([candidate]) => candidate === key),
    {
      onNone: () => reply(404)({ message: `unscripted ${key}` }),
      onSome: ([, exitCode, output]) =>
        exitCode < 0
          ? unreachable(output)
          : exitCode === 0
            ? Result.getOrElse(decodeOutput(output), () => ({}))
            : reply(403)({ message: output }),
    }
  );
};
// The command resolves its own client from `gh auth token` and `GH_REPO`; the direct runs take this one.
const ghAuthToken = ScriptedSpawner.make((command, args) =>
  A.join([command, ...args], " ") === "gh auth token"
    ? { stdout: "ghs_fixture\n" }
    : { exit: 1, stderr: "rerun-runner-loss spawns only gh auth token" }
);
const withGh =
  (
    replies: ReadonlyArray<GhReply>,
    commands: Ref.Ref<ReadonlyArray<ReadonlyArray<string>>>,
    responseOverride?: (call: GithubFetchCall) => unknown
  ) =>
  <A, E, R>(program: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      const api = githubFetch(
        responseOverride ??
          answer([
            ...replies,
            [
              `repos/{owner}/{repo}/actions/runs?head_sha=${SHA}&per_page=100&page=1`,
              0,
              encodeJson({ total_count: 1, workflow_runs: [{ id: 36763005302 }] }),
            ],
          ])
      );
      const github = yield* Layer.build(
        Layer.mergeAll(
          GitHubClient.layerFromToken({ token: Redacted.make("ghs_fixture"), retry: "off", fetch: api.fetch }),
          Repo.layer(RepoRef.make({ owner: "beep-effect", repo: "beep-effect" }))
        )
      );
      return yield* program.pipe(
        Effect.provideContext(github),
        Effect.provideService(GithubTransportFetch, O.some(api.fetch)),
        provideSpawner(ghAuthToken),
        Effect.ensuring(Effect.suspend(() => Ref.update(commands, A.appendAll(A.map(api.calls, argvOf)))))
      );
    }).pipe(Effect.scoped);
const withEnv = Effect.provideService(
  ConfigProvider.ConfigProvider,
  ConfigProvider.fromUnknown({ GITHUB_STEP_SUMMARY: "", GH_REPO: "beep-effect/beep-effect" })
);

const RUN_ENDPOINT = "repos/{owner}/{repo}/actions/runs/36763005302";
const jobsEndpoint = (page: number) =>
  `repos/{owner}/{repo}/actions/runs/36763005302/attempts/1/jobs?per_page=30&page=${page}`;
const annotationsEndpoint = (id: number, page = 1) =>
  `repos/{owner}/{repo}/check-runs/${id}/annotations?per_page=100&page=${page}`;
// The REST shapes, built from the fields the decision reads.
const ownerRepository = (login: unknown) => (login === null ? null : { owner: { login } });
const runJson = (values: Record<string, unknown> = {}) => {
  const { head_owner, pull_requests, ...fields } = {
    id: 36763005302,
    name: "Check",
    event: "pull_request",
    status: "completed",
    conclusion: "failure",
    run_attempt: 1,
    head_sha: SHA,
    head_branch: "refactor/literal-kit-trim",
    head_owner: "beep-effect" as unknown,
    pull_requests: [1338] as ReadonlyArray<number>,
    ...values,
  };
  return encodeJson({
    ...fields,
    head_repository: ownerRepository(head_owner),
    pull_requests: A.map(pull_requests, (number) => ({ number })),
  });
};
const pullRest = (pull: { number: number; state: string; head_sha: string; head_ref: string; head_owner: string }) => ({
  number: pull.number,
  state: pull.state,
  head: { sha: pull.head_sha, ref: pull.head_ref, repo: ownerRepository(pull.head_owner) },
});
const annotationsJson = (messages: ReadonlyArray<string>) => encodeJson(A.map(messages, (message) => ({ message })));
const jobsJson = (totalCount: number, jobs: ReadonlyArray<CiWorkflowJob>) =>
  encodeJson({ total_count: totalCount, jobs });
const pullJson = (state: string, headSha: string, number = 1338, headRef = "refactor/literal-kit-trim") =>
  encodeJson(pullRest({ number, state, head_sha: headSha, head_ref: headRef, head_owner: "beep-effect" }));
// Page 1 holds a lost job and a genuine red; page 2 a green job.
const failedAttemptReplies: ReadonlyArray<GhReply> = [
  [jobsEndpoint(1), 0, jobsJson(3, [restJob(11, "failure", lostSteps), restJob(12, "failure", failedSteps)])],
  [jobsEndpoint(2), 0, jobsJson(3, [restJob(13, "success", [step("Set up job", "success")])])],
  [annotationsEndpoint(11), 0, annotationsJson([LOST_MESSAGE])],
  [annotationsEndpoint(12), 0, annotationsJson(["Process completed with exit code 1."])],
  [
    "repos/{owner}/{repo}/actions/jobs/12/logs",
    0,
    encodeJson("##[group]Run check\nerror TS2322: code failure\n##[error]Process completed with exit code 1."),
  ],
];

// The suite's runner outputs: only the step-summary test publishes through it.
const rerunOutputs = ActionOutputs.recording();
const platform = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, TestConsole.layer, rerunOutputs.layer);
const logs = TestConsole.logLines.pipe(Effect.map(A.map(String)), Effect.map(A.join("\n")));
const errors = TestConsole.errorLines.pipe(Effect.map(A.map(String)), Effect.map(A.join("\n")));
const decideRun = (runInput: CiRerunRunnerLossInput) =>
  runCiRerunRunnerLoss(runInput).pipe(
    Effect.map((outcome) => outcome.decision),
    provideScopedLayer(ActionOutputs.recording().layer)
  );
const runCommand = Command.runWith(ciRerunRunnerLossCommand, { version: "0.0.0" });
const endpoints = (commands: ReadonlyArray<ReadonlyArray<string>>) =>
  A.map(commands, (args) => (args[0] === "api" ? (args[1] ?? "") : A.join(args, " ")));

it.layer(platform, { timeout: "30 seconds" })("ci rerun-runner-loss", (layerIt) => {
  layerIt.effect("re-runs the lost job of a current pull-request head and writes the step summary", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "ci-rerun-runner-loss-" });
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      const replies: ReadonlyArray<GhReply> = [
        [RUN_ENDPOINT, 0, runJson()],
        ...failedAttemptReplies,
        ["repos/{owner}/{repo}/pulls/1338", 0, pullJson("open", SHA)],
        ["run rerun --job 11", 0, "✓ Requested rerun of job 11"],
      ];
      const outcome = yield* runCiRerunRunnerLoss(
        CiRerunRunnerLossInput.make({ runId: 36763005302, stepSummary: true, cwd: root })
      ).pipe(withGh(replies, commands));
      expect(outcome.decision.reason).toBe("runner-loss");
      expect(outcome.dryRun).toBe(false);
      const got = yield* Ref.get(commands);
      deepStrictEqual(endpoints(got), [
        RUN_ENDPOINT,
        jobsEndpoint(1),
        jobsEndpoint(2),
        `repos/{owner}/{repo}/actions/runs?head_sha=${SHA}&per_page=100&page=1`,
        annotationsEndpoint(11),
        annotationsEndpoint(12),
        "repos/{owner}/{repo}/actions/jobs/12/logs",
        "repos/{owner}/{repo}/pulls/1338",
        RUN_ENDPOINT,
        "repos/{owner}/{repo}/pulls/1338",
        `repos/{owner}/{repo}/actions/runs?head_sha=${SHA}&per_page=100&page=1`,
        RUN_ENDPOINT,
        "repos/{owner}/{repo}/pulls/1338",
        "run rerun --job 11",
      ]);
      // Parity: the summary appended is exactly the report printed, the bytes the
      // command wrote to $GITHUB_STEP_SUMMARY before the append moved to `ActionOutputs`.
      const summaries = A.filter(rerunOutputs.entries(), (entry) => entry.member === "summary");
      expect(A.map(summaries, (entry) => entry.value)).toEqual([renderRunnerLossRerunSummary(outcome)]);
      const summary = summaries[0]?.value ?? "";
      expect(summary).toContain("re-ran Heavy / Job 11 with `gh run rerun --job 11`");
      expect(summary).toContain("| Heavy / Job 12 | `12` | beep-ci-i-12 | failed | 0 | not chosen: not runner loss |");
      const logs1 = yield* logs;
      expect(logs1).toContain("## Runner-loss rerun");
    })
  );

  layerIt.effect("reads the head only after every earlier gate passed", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      const green = yield* decideRun(CiRerunRunnerLossInput.make({ runId: 36763005302, cwd: "." })).pipe(
        withGh([[RUN_ENDPOINT, 0, runJson({ conclusion: "success" })]], commands)
      );
      expect(green.reason).toBe("run-not-failed");
      const got2 = yield* Ref.get(commands);
      deepStrictEqual(endpoints(got2), [RUN_ENDPOINT]);

      yield* Ref.set(commands, []);
      const capped = yield* decideRun(
        CiRerunRunnerLossInput.make({ runId: 36763005302, attempt: O.some(1), maxAttempt: 1, cwd: "." })
      ).pipe(withGh([[RUN_ENDPOINT, 0, runJson()], ...failedAttemptReplies], commands));
      expect(capped.reason).toBe("attempt-cap");
      const got3 = yield* Ref.get(commands);
      expect(A.contains(endpoints(got3), "repos/{owner}/{repo}/pulls/1338")).toBe(false);
    })
  );

  layerIt.effect("skips superseded and closed pull-request heads without requesting a rerun", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      const decide = (replies: ReadonlyArray<GhReply>) =>
        decideRun(CiRerunRunnerLossInput.make({ runId: 36763005302, cwd: "." })).pipe(
          withGh([[RUN_ENDPOINT, 0, runJson()], ...failedAttemptReplies, ...replies], commands)
        );
      const superseded = yield* decide([["repos/{owner}/{repo}/pulls/1338", 0, pullJson("open", NEWER_SHA)]]);
      expect(superseded.reason).toBe("superseded-head");
      assertSome(
        O.flatMap(superseded.head, (head) => head.currentSha),
        NEWER_SHA
      );
      const closed = yield* decide([["repos/{owner}/{repo}/pulls/1338", 0, pullJson("closed", SHA)]]);
      expect(closed.reason).toBe("no-open-pull-request");
      const got4 = yield* Ref.get(commands);
      expect(A.some(got4, (args) => args[0] === "run")).toBe(false);
    })
  );

  layerIt.effect("judges a run only by the pull request whose branch it ran on", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      // PR 1338 (branch refactor/literal-kit-trim) advanced; PR 1339 (branch
      // other/branch) still points at the run's SHA.
      const pulls: ReadonlyArray<GhReply> = [
        ["repos/{owner}/{repo}/pulls/1338", 0, pullJson("open", NEWER_SHA)],
        ["repos/{owner}/{repo}/pulls/1339", 0, pullJson("open", SHA, 1339, "other/branch")],
      ];
      const decide = (runValues: Record<string, unknown>) =>
        decideRun(CiRerunRunnerLossInput.make({ runId: 36763005302, cwd: "." })).pipe(
          withGh(
            [
              [RUN_ENDPOINT, 0, runJson({ pull_requests: [1339, 1338], ...runValues })],
              ...failedAttemptReplies,
              ...pulls,
              ["run rerun --job 11", 0, "✓ Requested"],
            ],
            commands
          )
        );
      const runOfA = yield* decide({});
      expect(runOfA.reason).toBe("superseded-head");
      const got5 = yield* Ref.get(commands);
      expect(A.some(got5, (args) => args[0] === "run")).toBe(false);
      const runOfB = yield* decide({ head_branch: "other/branch" });
      expect(runOfB.reason).toBe("runner-loss");
      const got6 = yield* Ref.get(commands);
      expect(A.contains(endpoints(got6), "run rerun --job 11")).toBe(true);
    })
  );

  layerIt.effect("reads every annotation page before judging a job", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      const noise = A.makeBy(100, (index) => `warning ${index}`);
      const decision = yield* decideRun(
        CiRerunRunnerLossInput.make({ runId: 36763005302, dryRun: true, cwd: "." })
      ).pipe(
        withGh(
          [
            [RUN_ENDPOINT, 0, runJson()],
            [jobsEndpoint(1), 0, jobsJson(1, [restJob(11, "failure", lostSteps)])],
            [annotationsEndpoint(11, 1), 0, annotationsJson(noise)],
            [annotationsEndpoint(11, 2), 0, annotationsJson([LOST_MESSAGE])],
            ["repos/{owner}/{repo}/pulls/1338", 0, pullJson("open", SHA)],
          ],
          commands
        )
      );
      expect(decision.reason).toBe("runner-loss");
      const got7 = yield* Ref.get(commands);
      expect(A.contains(endpoints(got7), annotationsEndpoint(11, 2))).toBe(true);
    })
  );

  layerIt.effect("finds a fork pull request by its head label", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      const forkLookup = `repos/{owner}/{repo}/pulls?state=open&per_page=10&head=${encodeURIComponent("contributor:refactor/literal-kit-trim")}`;
      const decide = (runValues: Record<string, unknown>, replies: ReadonlyArray<GhReply>) =>
        decideRun(CiRerunRunnerLossInput.make({ runId: 36763005302, dryRun: true, cwd: "." })).pipe(
          withGh([[RUN_ENDPOINT, 0, runJson(runValues)], ...failedAttemptReplies, ...replies], commands)
        );
      const fork = yield* decide({ pull_requests: [], head_owner: "contributor" }, [
        [
          forkLookup,
          0,
          encodeJson(
            A.map(
              [
                {
                  number: 7,
                  state: "open",
                  head_sha: SHA,
                  head_ref: "refactor/literal-kit-trim",
                  head_owner: "contributor",
                },
                { number: 8, state: "open", head_sha: NEWER_SHA, head_ref: "other/branch", head_owner: "contributor" },
              ],
              pullRest
            )
          ),
        ],
      ]);
      expect(fork.reason).toBe("runner-loss");
      const got8 = yield* Ref.get(commands);
      expect(A.contains(endpoints(got8), forkLookup)).toBe(true);
      const movedFork = yield* decide({ pull_requests: [], head_owner: "contributor" }, [
        [
          forkLookup,
          0,
          encodeJson(
            A.map(
              [
                {
                  number: 7,
                  state: "open",
                  head_sha: NEWER_SHA,
                  head_ref: "refactor/literal-kit-trim",
                  head_owner: "contributor",
                },
              ],
              pullRest
            )
          ),
        ],
      ]);
      expect(movedFork.reason).toBe("superseded-head");
      assertSome(
        O.flatMap(movedFork.head, (head) => head.currentSha),
        NEWER_SHA
      );
      const ownerless = yield* decide({ pull_requests: [], head_owner: null }, []);
      expect(ownerless.reason).toBe("no-open-pull-request");
    })
  );

  layerIt.effect("re-runs a fork pull request's lost job and fails visibly when GitHub cannot be reached", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      const forkLookup = `repos/{owner}/{repo}/pulls?state=open&per_page=10&head=${encodeURIComponent("contributor:refactor/literal-kit-trim")}`;
      const forkPull = encodeJson([
        pullRest({
          number: 7,
          state: "open",
          head_sha: SHA,
          head_ref: "refactor/literal-kit-trim",
          head_owner: "contributor",
        }),
      ]);
      const rerun = (rerunReply: GhReply) =>
        decideRun(CiRerunRunnerLossInput.make({ runId: 36763005302, cwd: "." })).pipe(
          withGh(
            [
              [RUN_ENDPOINT, 0, runJson({ pull_requests: [], head_owner: "contributor" })],
              ...failedAttemptReplies,
              [forkLookup, 0, forkPull],
              rerunReply,
            ],
            commands
          )
        );
      const requested = yield* rerun(["run rerun --job 11", 0, "✓ Requested"]);
      expect(requested.reason).toBe("runner-loss");
      const got9 = yield* Ref.get(commands);
      expect(A.contains(endpoints(got9), "run rerun --job 11")).toBe(true);
      const unreached = yield* rerun(["run rerun --job 11", -1, "fetch failed"]).pipe(Effect.flip);
      // octokit reports a request that never reached GitHub as status 500.
      expect(unreached.message).toBe("GitHub API rerun of job 11 failed (HTTP 500): fetch failed");
    })
  );

  layerIt.effect("compares a push run with its branch tip and refuses other events", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      const decide = (runValues: Record<string, unknown>, replies: ReadonlyArray<GhReply>) =>
        decideRun(CiRerunRunnerLossInput.make({ runId: 36763005302, dryRun: true, cwd: "." })).pipe(
          withGh([[RUN_ENDPOINT, 0, runJson(runValues)], ...failedAttemptReplies, ...replies], commands)
        );
      const push = { event: "push", head_branch: "main", pull_requests: [] };
      const tip = "repos/{owner}/{repo}/git/ref/heads/main";
      const current = yield* decide(push, [[tip, 0, encodeJson({ object: { sha: SHA } })]]);
      expect(current.reason).toBe("runner-loss");
      const moved = yield* decide(push, [[tip, 0, encodeJson({ object: { sha: NEWER_SHA } })]]);
      expect(moved.reason).toBe("superseded-head");
      const scheduled = yield* decide({ event: "schedule" }, []);
      expect(scheduled.reason).toBe("unsupported-event");
      const branchless = yield* decide({ event: "push", head_branch: null }, []);
      expect(branchless.reason).toBe("unsupported-event");
      const got10 = yield* Ref.get(commands);
      expect(A.some(got10, (args) => args[0] === "run")).toBe(false);
    })
  );

  layerIt.effect("fails on unreadable GitHub state and on a refused rerun", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      const decide = (replies: ReadonlyArray<GhReply>) =>
        decideRun(CiRerunRunnerLossInput.make({ runId: 36763005302, cwd: "." })).pipe(
          withGh(replies, commands),
          Effect.flip
        );
      const missing = yield* decide([]);
      expect(missing.message).toContain("HTTP 404");
      const garbled = yield* decide([[RUN_ENDPOINT, 0, "{}"]]);
      expect(garbled.message).toContain("Failed to decode workflow run 36763005302.");
      const refused = yield* decide([
        [RUN_ENDPOINT, 0, runJson()],
        ...failedAttemptReplies,
        ["repos/{owner}/{repo}/pulls/1338", 0, pullJson("open", SHA)],
        ["run rerun --job 11", 1, "run 36763005302 cannot be rerun; its workflow is already running"],
      ]);
      expect(refused.message).toContain("GitHub API rerun of job 11 failed (HTTP 403)");
    })
  );

  // Drives the command through successive attempts of one run. Each attempt
  // lists its jobs; a job that was not re-run is a copy with the original's
  // timestamps and blank annotations, exactly as GitHub reports it.
  const evaluate = (
    attempts: ReadonlyArray<ReadonlyArray<CiWorkflowJob>>,
    lostIds: ReadonlyArray<number>,
    commands: Ref.Ref<ReadonlyArray<ReadonlyArray<string>>>
  ) => {
    const attempt = A.length(attempts);
    const replies: ReadonlyArray<GhReply> = [
      [RUN_ENDPOINT, 0, runJson({ run_attempt: attempt })],
      ...A.map(
        attempts,
        (jobs, index): GhReply => [
          `repos/{owner}/{repo}/actions/runs/36763005302/attempts/${index + 1}/jobs?per_page=30&page=1`,
          0,
          jobsJson(A.length(jobs), jobs),
        ]
      ),
      ...A.map(
        A.flatten(attempts),
        (job): GhReply => [
          annotationsEndpoint(job.id),
          0,
          annotationsJson(A.contains(lostIds, job.id) ? [LOST_MESSAGE] : []),
        ]
      ),
      ["repos/{owner}/{repo}/pulls/1338", 0, pullJson("open", SHA)],
      ...A.map(A.flatten(attempts), (job): GhReply => [`run rerun --job ${job.id}`, 0, "✓ Requested"]),
    ];
    return decideRun(CiRerunRunnerLossInput.make({ runId: 36763005302, attempt: O.some(attempt), cwd: "." })).pipe(
      withGh(replies, commands)
    );
  };
  const reruns = (commands: ReadonlyArray<ReadonlyArray<string>>) =>
    A.filter(endpoints(commands), (entry) => Str.startsWith("run rerun")(entry));
  const LINT = "Heavy / Lint Policy";
  const COVERAGE = "Heavy / Coverage Regression";
  const DOCGEN = "Heavy / Docgen";
  const T1 = "2026-09-30T20:00:00Z";

  layerIt.effect("review: preserves tabbed compiler diagnostics through the CI endpoint path", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      const decision = yield* decideRun(
        CiRerunRunnerLossInput.make({ runId: 36763005302, dryRun: true, cwd: "." })
      ).pipe(
        withGh(
          [
            [RUN_ENDPOINT, 0, runJson()],
            [jobsEndpoint(1), 0, jobsJson(1, [restJob(11, "failure", failedSteps)])],
            [annotationsEndpoint(11), 0, annotationsJson([])],
            [
              "repos/{owner}/{repo}/actions/jobs/11/logs",
              0,
              encodeJson(
                "##[group]Run check\nerror TS2322: bad\tx\ty\nTest timed out in 5000ms\n##[error]Process completed with exit code 1."
              ),
            ],
            ["repos/{owner}/{repo}/pulls/1338", 0, pullJson("open", SHA)],
          ],
          commands
        )
      );
      expect(decision.reason).toBe("no-runner-loss");
      expect(decision.rerun).toBe(false);
    })
  );

  layerIt.effect("review: an earlier failed code step cannot be hidden by a later cleanup timeout", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      const job = restJob(11, "failure", [step("Run check", "failure"), step("Run cleanup", "failure")]);
      const decision = yield* decideRun(
        CiRerunRunnerLossInput.make({ runId: 36763005302, dryRun: true, cwd: "." })
      ).pipe(
        withGh(
          [
            [RUN_ENDPOINT, 0, runJson()],
            [jobsEndpoint(1), 0, jobsJson(1, [job])],
            [annotationsEndpoint(11), 0, annotationsJson([])],
            [
              "repos/{owner}/{repo}/actions/jobs/11/logs",
              0,
              encodeJson(
                "##[group]Run check\nerror TS2322: real code failure\n##[error]Process completed with exit code 1.\n##[group]Run cleanup\nTest timed out in 5000ms\n##[error]Process completed with exit code 1."
              ),
            ],
            ["repos/{owner}/{repo}/pulls/1338", 0, pullJson("open", SHA)],
          ],
          commands
        )
      );
      expect(decision.reason).toBe("no-runner-loss");
      expect(decision.rerun).toBe(false);
    })
  );

  layerIt.effect("review: missing step boundaries require explicit manual attention with no log body", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      const error = yield* decideRun(CiRerunRunnerLossInput.make({ runId: 36763005302, dryRun: true, cwd: "." })).pipe(
        withGh(
          [
            [RUN_ENDPOINT, 0, runJson()],
            [jobsEndpoint(1), 0, jobsJson(1, [restJob(11, "failure", failedSteps)])],
            [annotationsEndpoint(11), 0, annotationsJson([])],
            ["repos/{owner}/{repo}/actions/jobs/11/logs", 0, encodeJson("Test timed out in 5000ms")],
          ],
          commands
        ),
        Effect.flip
      );
      expect(error.message).toContain("Manual attention required");
      expect(error.message).toContain("step boundaries");
      expect(error.message).not.toContain("Test timed out");
    })
  );

  const headPage = (page: number, total: number, ids: ReadonlyArray<number>): GhReply => [
    `repos/{owner}/{repo}/actions/runs?head_sha=${SHA}&per_page=100&page=${page}`,
    0,
    encodeJson({ total_count: total, workflow_runs: A.map(ids, (id) => ({ id })) }),
  ];
  const otherRunEndpoint = "repos/{owner}/{repo}/actions/runs/99";
  const otherPage = (page: number, total: number, jobs: ReadonlyArray<CiWorkflowJob>): GhReply => [
    `${otherRunEndpoint}/jobs?filter=all&per_page=30&page=${page}`,
    0,
    jobsJson(total, jobs),
  ];
  const matchingJob = CiWorkflowJob.make({ ...restJob(21, "failure", lostSteps), run_id: 99, name: "Heavy / Job 11" });
  const expectHistoryRefusal = Effect.fnUntraced(function* (
    message: string,
    inventory: ReadonlyArray<GhReply>,
    changedAttempt?: number
  ) {
    const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
    const replies: ReadonlyArray<GhReply> = [
      [RUN_ENDPOINT, 0, runJson()],
      [jobsEndpoint(1), 0, jobsJson(1, [restJob(11, "failure", lostSteps)])],
      ...inventory,
    ];
    const respond = answer(replies);
    let reads = 0;
    const error = yield* decideRun(CiRerunRunnerLossInput.make({ runId: 36763005302, cwd: "." })).pipe(
      withGh(replies, commands, (call) => {
        if (keyOf(argvOf(call)) === otherRunEndpoint) {
          reads += 1;
          if (reads === 2 && changedAttempt !== undefined)
            return answer([[otherRunEndpoint, 0, runJson({ id: 99, run_attempt: changedAttempt })]])(call);
        }
        return respond(call);
      }),
      Effect.flip
    );
    expect(error.message).toContain(message);
    const recorded = yield* Ref.get(commands);
    expect(reruns(recorded)).toEqual([]);
  });

  layerIt.effect("refuses changing, duplicate, truncated or missing head runs before spending a retry", () =>
    Effect.gen(function* () {
      const first = headPage(1, 2, [36763005302]);
      yield* expectHistoryRefusal("head run history changed", [first, headPage(2, 3, [99])]);
      yield* expectHistoryRefusal("duplicate or inconsistent", [first, headPage(2, 2, [36763005302])]);
      yield* expectHistoryRefusal("Head run inventory incomplete", [first, headPage(2, 2, [])]);
      yield* expectHistoryRefusal("current run absent", [headPage(1, 1, [99])]);
    })
  );

  layerIt.effect("refuses another run that changes head, job count or attempt during inspection", () =>
    Effect.gen(function* () {
      const runs = headPage(1, 2, [36763005302, 99]);
      const other: GhReply = [otherRunEndpoint, 0, runJson({ id: 99 })];
      yield* expectHistoryRefusal("other head run history changed", [
        runs,
        [otherRunEndpoint, 0, runJson({ id: 99, head_sha: NEWER_SHA })],
      ]);
      yield* expectHistoryRefusal("other head history changed during pagination", [
        runs,
        other,
        otherPage(1, 2, [matchingJob]),
        otherPage(2, 1, []),
      ]);
      yield* expectHistoryRefusal("equivalent head history changed", [runs, other, otherPage(1, 1, [matchingJob])], 2);
    })
  );

  layerIt.effect("refuses ambiguous names and missing earlier attempts in another matching run", () =>
    Effect.gen(function* () {
      const runs = headPage(1, 2, [36763005302, 99]);
      const second = CiWorkflowJob.make({ ...matchingJob, id: 22 });
      yield* expectHistoryRefusal("equivalent head history is ambiguous", [
        runs,
        [otherRunEndpoint, 0, runJson({ id: 99 })],
        otherPage(1, 2, [matchingJob, second]),
      ]);
      yield* expectHistoryRefusal("cannot establish a retry allowance", [
        runs,
        [otherRunEndpoint, 0, runJson({ id: 99, run_attempt: 2 })],
        otherPage(1, 1, [CiWorkflowJob.make({ ...second, run_attempt: 2 })]),
      ]);
    })
  );

  layerIt.effect("withholds a retry even with runner loss evidence when the last allowed annotation page is full", () =>
    Effect.gen(function* () {
      const full = annotationsJson(A.makeBy(100, () => LOST_MESSAGE));
      yield* expectHistoryRefusal("Annotation inventory incomplete", [
        headPage(1, 1, [36763005302]),
        ...A.map(A.range(1, 10), (page): GhReply => [annotationsEndpoint(11, page), 0, full]),
      ]);
    })
  );

  layerIt.effect("review2: matching unbounded or incomplete unrelated histories require explicit attention", () =>
    Effect.forEach(
      ["matching", "incomplete", "inconsistent"],
      Effect.fnUntraced(function* (mode) {
        const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const otherJobs = A.map(A.range(1, 9), (attempt) =>
          CiWorkflowJob.make({
            ...restJob(20 + attempt, "success", []),
            name: mode === "matching" ? "Heavy / Job 11" : "Docs",
            run_id: mode === "inconsistent" ? 100 : 99,
            run_attempt: attempt,
          })
        );
        const error = yield* decideRun(
          CiRerunRunnerLossInput.make({ runId: 36763005302, dryRun: true, cwd: "." })
        ).pipe(
          withGh(
            [
              [RUN_ENDPOINT, 0, runJson()],
              [jobsEndpoint(1), 0, jobsJson(1, [restJob(11, "failure", lostSteps)])],
              [
                `repos/{owner}/{repo}/actions/runs?head_sha=${SHA}&per_page=100&page=1`,
                0,
                encodeJson({ total_count: 2, workflow_runs: [{ id: 36763005302 }, { id: 99 }] }),
              ],
              ["repos/{owner}/{repo}/actions/runs/99", 0, runJson({ id: 99, name: "Docs", run_attempt: 9 })],
              [
                "repos/{owner}/{repo}/actions/runs/99/jobs?filter=all&per_page=30&page=1",
                0,
                jobsJson(mode === "incomplete" ? 10 : 9, otherJobs),
              ],
              ["repos/{owner}/{repo}/actions/runs/99/jobs?filter=all&per_page=30&page=2", 0, jobsJson(10, [])],
            ],
            commands
          ),
          Effect.flip
        );
        expect(error.message).toContain("Manual attention required");
        expect(error.message).toContain(
          mode === "matching"
            ? "matching head history exceeds"
            : mode === "incomplete"
              ? "incomplete head job history"
              : "inconsistent other head job history"
        );
        const recorded = yield* Ref.get(commands);
        expect(reruns(recorded)).toEqual([]);
      }),
      { concurrency: 1 }
    ).pipe(Effect.asVoid)
  );

  layerIt.effect("review2: unrelated attempt nine does not block an eligible first recovery", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      const otherJobs = A.map(A.range(1, 9), (attempt) =>
        CiWorkflowJob.make({ ...restJob(20 + attempt, "success", []), name: "Docs", run_id: 99, run_attempt: attempt })
      );
      const decision = yield* decideRun(
        CiRerunRunnerLossInput.make({ runId: 36763005302, dryRun: true, cwd: "." })
      ).pipe(
        withGh(
          [
            [RUN_ENDPOINT, 0, runJson()],
            [jobsEndpoint(1), 0, jobsJson(1, [restJob(11, "failure", lostSteps)])],
            [annotationsEndpoint(11), 0, annotationsJson([LOST_MESSAGE])],
            [
              `repos/{owner}/{repo}/actions/runs?head_sha=${SHA}&per_page=100&page=1`,
              0,
              encodeJson({ total_count: 2, workflow_runs: [{ id: 36763005302 }, { id: 99 }] }),
            ],
            ["repos/{owner}/{repo}/actions/runs/99", 0, runJson({ id: 99, name: "Docs", run_attempt: 9 })],
            ["repos/{owner}/{repo}/actions/runs/99/jobs?filter=all&per_page=30&page=1", 0, jobsJson(9, otherJobs)],
            ["repos/{owner}/{repo}/pulls/1338", 0, pullJson("open", SHA)],
          ],
          commands
        )
      );
      expect(decision.reason).toBe("runner-loss");
      expect(decision.rerun).toBe(true);
      const recorded = yield* Ref.get(commands);
      expect(reruns(recorded)).toEqual([]);
    })
  );

  layerIt.effect("review3: incomplete null outcomes cannot disappear behind cleanup timeout authority", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      const job = restJob(11, "failure", [
        step("Set up job", "success"),
        step("Run check", null),
        step("Run cleanup", "failure"),
      ]);
      const error = yield* decideRun(CiRerunRunnerLossInput.make({ runId: 36763005302, dryRun: false, cwd: "." })).pipe(
        withGh(
          [
            [RUN_ENDPOINT, 0, runJson()],
            [jobsEndpoint(1), 0, jobsJson(1, [job])],
            [annotationsEndpoint(11), 0, annotationsJson([])],
            [
              "repos/{owner}/{repo}/actions/jobs/11/logs",
              0,
              encodeJson(
                "##[group]Run check\nchecking stopped\n##[group]Run cleanup\nTest timed out in 5000ms\n##[error]Process completed with exit code 1."
              ),
            ],
            ["repos/{owner}/{repo}/pulls/1338", 0, pullJson("open", SHA)],
            ["run rerun --job 11", 0, "Requested"],
          ],
          commands
        ),
        Effect.flip
      );
      expect(error.message).toContain("Manual attention required");
      expect(error.message).not.toContain("checking stopped");
      const recorded = yield* Ref.get(commands);
      expect(reruns(recorded)).toEqual([]);
    })
  );

  layerIt.effect("review3: partially timestamped contradictory regions cannot authorize a retry", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      const job = CiWorkflowJob.make({
        ...restJob(11, "failure", []),
        steps: [
          {
            name: "Run check",
            conclusion: "failure",
            started_at: "2026-12-21T12:00:00Z",
            completed_at: "2026-12-21T12:01:00Z",
          },
        ],
      });
      const error = yield* decideRun(CiRerunRunnerLossInput.make({ runId: 36763005302, dryRun: false, cwd: "." })).pipe(
        withGh(
          [
            [RUN_ENDPOINT, 0, runJson()],
            [jobsEndpoint(1), 0, jobsJson(1, [job])],
            [annotationsEndpoint(11), 0, annotationsJson([])],
            [
              "repos/{owner}/{repo}/actions/jobs/11/logs",
              0,
              encodeJson(
                "2026-12-21T13:00:01.000Z ##[group]Run check\nTest timed out in 5000ms\n2026-12-21T13:00:03.000Z ##[error]Process completed with exit code 1."
              ),
            ],
            ["repos/{owner}/{repo}/pulls/1338", 0, pullJson("open", SHA)],
            ["run rerun --job 11", 0, "Requested"],
          ],
          commands
        ),
        Effect.flip
      );
      expect(error.message).toContain("Manual attention required");
      expect(error.message).not.toContain("Test timed out");
      const recorded = yield* Ref.get(commands);
      expect(reruns(recorded)).toEqual([]);
    })
  );

  layerIt.effect("review2: cancelled steps without error markers cannot disappear behind cleanup timeouts", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      const job = restJob(11, "failure", [
        step("Set up job", "success"),
        step("Run check", "cancelled"),
        step("Run cleanup", "failure"),
      ]);
      const error = yield* decideRun(CiRerunRunnerLossInput.make({ runId: 36763005302, dryRun: true, cwd: "." })).pipe(
        withGh(
          [
            [RUN_ENDPOINT, 0, runJson()],
            [jobsEndpoint(1), 0, jobsJson(1, [job])],
            [annotationsEndpoint(11), 0, annotationsJson([])],
            [
              "repos/{owner}/{repo}/actions/jobs/11/logs",
              0,
              encodeJson(
                "##[group]Run check\nchecking stopped\n##[group]Run cleanup\nTest timed out in 5000ms\n##[error]Process completed with exit code 1."
              ),
            ],
            ["repos/{owner}/{repo}/pulls/1338", 0, pullJson("open", SHA)],
          ],
          commands
        ),
        Effect.flip
      );
      expect(error.message).toContain("Manual attention required");
      expect(error.message).not.toContain("checking stopped");
      const recorded = yield* Ref.get(commands);
      expect(reruns(recorded)).toEqual([]);
    })
  );

  layerIt.effect("review: another run's first skipped or successful job is not a spent retry", () =>
    Effect.gen(function* () {
      for (const conclusion of ["skipped", "success"]) {
        const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const other = CiWorkflowJob.make({ ...restJob(21, conclusion, []), name: "Heavy / Job 11", run_id: 99 });
        const decision = yield* decideRun(
          CiRerunRunnerLossInput.make({ runId: 36763005302, dryRun: true, cwd: "." })
        ).pipe(
          withGh(
            [
              [RUN_ENDPOINT, 0, runJson()],
              [jobsEndpoint(1), 0, jobsJson(1, [restJob(11, "failure", lostSteps)])],
              [annotationsEndpoint(11), 0, annotationsJson([LOST_MESSAGE])],
              [
                `repos/{owner}/{repo}/actions/runs?head_sha=${SHA}&per_page=100&page=1`,
                0,
                encodeJson({ total_count: 2, workflow_runs: [{ id: 36763005302 }, { id: 99 }] }),
              ],
              ["repos/{owner}/{repo}/actions/runs/99", 0, runJson({ id: 99 })],
              ["repos/{owner}/{repo}/actions/runs/99/jobs?filter=all&per_page=30&page=1", 0, jobsJson(1, [other])],
              ["repos/{owner}/{repo}/pulls/1338", 0, pullJson("open", SHA)],
            ],
            commands
          )
        );
        expect(decision.reason).toBe("runner-loss");
        expect(A.map(decision.lostJobs, (job) => job.reruns)).toEqual([0]);
      }
    })
  );

  layerIt.effect("review: equivalent first failures are competing recovery owners, not proof of a spent retry", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      const other = CiWorkflowJob.make({ ...restJob(21, "failure", lostSteps), name: "Heavy / Job 11", run_id: 99 });
      const error = yield* decideRun(CiRerunRunnerLossInput.make({ runId: 36763005302, dryRun: true, cwd: "." })).pipe(
        withGh(
          [
            [RUN_ENDPOINT, 0, runJson()],
            [jobsEndpoint(1), 0, jobsJson(1, [restJob(11, "failure", lostSteps)])],
            [annotationsEndpoint(11), 0, annotationsJson([LOST_MESSAGE])],
            [
              `repos/{owner}/{repo}/actions/runs?head_sha=${SHA}&per_page=100&page=1`,
              0,
              encodeJson({ total_count: 2, workflow_runs: [{ id: 36763005302 }, { id: 99 }] }),
            ],
            ["repos/{owner}/{repo}/actions/runs/99", 0, runJson({ id: 99 })],
            ["repos/{owner}/{repo}/actions/runs/99/jobs?filter=all&per_page=30&page=1", 0, jobsJson(1, [other])],
          ],
          commands
        ),
        Effect.flip
      );
      expect(error.message).toContain("Manual attention required");
      expect(error.message).toContain("competing");
      expect(error.message).not.toContain("already re-run");
    })
  );

  layerIt.effect("review: missing execution timestamps cannot establish retry history", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      const first = restJob(11, "failure", lostSteps);
      const second = CiWorkflowJob.make({ ...first, id: 21, run_attempt: 2, started_at: null, completed_at: null });
      const error = yield* decideRun(CiRerunRunnerLossInput.make({ runId: 36763005302, dryRun: true, cwd: "." })).pipe(
        withGh(
          [
            [RUN_ENDPOINT, 0, runJson({ run_attempt: 2 })],
            [jobsEndpoint(1), 0, jobsJson(1, [first])],
            [
              "repos/{owner}/{repo}/actions/runs/36763005302/attempts/2/jobs?per_page=30&page=1",
              0,
              jobsJson(1, [second]),
            ],
            [annotationsEndpoint(21), 0, annotationsJson([LOST_MESSAGE])],
          ],
          commands
        ),
        Effect.flip
      );
      expect(error.message).toContain("Manual attention required");
      expect(error.message).toContain("history");
    })
  );

  layerIt.effect("review: every failed step needs an admitted signature before a job can rerun", () =>
    Effect.gen(function* () {
      for (const [firstFailure, expected] of [
        ["Test timed out in 5000ms", "runner-loss"],
        ["error TS2322: real code failure", "no-runner-loss"],
        ["plain code failure", "no-runner-loss"],
      ]) {
        const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const job = restJob(11, "failure", [step("Run check", "failure"), step("Run cleanup", "failure")]);
        const decision = yield* decideRun(
          CiRerunRunnerLossInput.make({ runId: 36763005302, dryRun: true, cwd: "." })
        ).pipe(
          withGh(
            [
              [RUN_ENDPOINT, 0, runJson()],
              [jobsEndpoint(1), 0, jobsJson(1, [job])],
              [annotationsEndpoint(11), 0, annotationsJson([])],
              [
                "repos/{owner}/{repo}/actions/jobs/11/logs",
                0,
                encodeJson(
                  `##[group]Run check\n${firstFailure}\n##[error]Process completed with exit code 1.\n##[group]Run cleanup\nTest timed out in 5000ms\n##[error]Process completed with exit code 1.`
                ),
              ],
              ["repos/{owner}/{repo}/pulls/1338", 0, pullJson("open", SHA)],
            ],
            commands
          )
        );
        expect(decision.reason).toBe(expected);
      }
    })
  );

  layerIt.effect("review: only API-proven passed steps may discard continue-on-error diagnostics", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      const job = restJob(11, "failure", [step("Run tolerated", "success"), step("Run check", "failure")]);
      const decision = yield* decideRun(
        CiRerunRunnerLossInput.make({ runId: 36763005302, dryRun: true, cwd: "." })
      ).pipe(
        withGh(
          [
            [RUN_ENDPOINT, 0, runJson()],
            [jobsEndpoint(1), 0, jobsJson(1, [job])],
            [annotationsEndpoint(11), 0, annotationsJson([])],
            [
              "repos/{owner}/{repo}/actions/jobs/11/logs",
              0,
              encodeJson(
                "##[group]Run tolerated\nTypeError: tolerated step\n##[error]Process completed with exit code 1.\n##[group]Run check\nTest timed out in 5000ms\n##[error]Process completed with exit code 1."
              ),
            ],
            ["repos/{owner}/{repo}/pulls/1338", 0, pullJson("open", SHA)],
          ],
          commands
        )
      );
      expect(decision.reason).toBe("runner-loss");
      assertSome(
        O.flatMap(decision.rerunJob, (job) => job.flakeClass),
        "ci-timeout"
      );
    })
  );

  layerIt.effect("review: incomplete, reversed or unmappable failed steps require manual attention", () =>
    Effect.gen(function* () {
      for (const log of [
        "##[group]Run cleanup\nTest timed out in 5000ms\n##[error]Process completed with exit code 1.",
        "##[group]Run cleanup\nTest timed out in 5000ms\n##[error]Process completed with exit code 1.\n##[group]Run check\nTest timed out in 5000ms\n##[error]Process completed with exit code 1.",
        "error TS2322: unbounded earlier evidence\n##[group]Run check\nTest timed out in 5000ms\n##[error]Process completed with exit code 1.",
        "##[group]Run unknown\nTypeError: cannot attribute\n##[error]Process completed with exit code 1.\n##[group]Run check\nTest timed out in 5000ms\n##[error]Process completed with exit code 1.",
      ]) {
        const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const job = restJob(11, "failure", [step("Run check", "failure"), step("Run cleanup", "failure")]);
        const error = yield* decideRun(
          CiRerunRunnerLossInput.make({ runId: 36763005302, dryRun: true, cwd: "." })
        ).pipe(
          withGh(
            [
              [RUN_ENDPOINT, 0, runJson()],
              [jobsEndpoint(1), 0, jobsJson(1, [job])],
              [annotationsEndpoint(11), 0, annotationsJson([])],
              ["repos/{owner}/{repo}/actions/jobs/11/logs", 0, encodeJson(log)],
            ],
            commands
          ),
          Effect.flip
        );
        expect(error.message).toContain("Manual attention required");
        expect(error.message).toContain("step boundaries");
        expect(error.message).not.toContain("TypeError");
      }
    })
  );

  layerIt.effect("review: unique API time intervals can attribute custom step labels", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      const job = CiWorkflowJob.make({
        ...restJob(11, "failure", []),
        created_at: "2026-09-30T11:59:00Z",
        started_at: "2026-09-30T12:00:00Z",
        completed_at: "2026-09-30T12:00:06Z",
        steps: [
          {
            ...step("Custom tolerated name", "success"),
            started_at: "2026-09-30T12:00:00Z",
            completed_at: "2026-09-30T12:00:01Z",
          },
          {
            ...step("Custom checked name", "failure"),
            started_at: "2026-09-30T12:00:03Z",
            completed_at: "2026-09-30T12:00:05Z",
          },
        ],
      });
      const log =
        "2026-09-30T12:00:00.100Z ##[group]Run command-one\n2026-09-30T12:00:00.200Z TypeError: tolerated\n2026-09-30T12:00:00.300Z ##[error]Process completed with exit code 1.\n2026-09-30T12:00:03.100Z ##[group]Run command-two\n2026-09-30T12:00:04.100Z Test timed out in 5000ms\n2026-09-30T12:00:04.200Z ##[error]Process completed with exit code 1.";
      const decision = yield* decideRun(
        CiRerunRunnerLossInput.make({ runId: 36763005302, dryRun: true, cwd: "." })
      ).pipe(
        withGh(
          [
            [RUN_ENDPOINT, 0, runJson()],
            [jobsEndpoint(1), 0, jobsJson(1, [job])],
            [annotationsEndpoint(11), 0, annotationsJson([])],
            ["repos/{owner}/{repo}/actions/jobs/11/logs", 0, encodeJson(log)],
            ["repos/{owner}/{repo}/pulls/1338", 0, pullJson("open", SHA)],
          ],
          commands
        )
      );
      expect(decision.reason).toBe("runner-loss");
    })
  );

  layerIt.effect("review: copied jobs retain the original execution's failed-step evidence", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      const first = restJob(11, "failure", failedSteps);
      const copied = CiWorkflowJob.make({ ...first, id: 21, run_attempt: 2, steps: [step("Set up job", null)] });
      const decision = yield* decideRun(
        CiRerunRunnerLossInput.make({ runId: 36763005302, dryRun: true, cwd: "." })
      ).pipe(
        withGh(
          [
            [RUN_ENDPOINT, 0, runJson({ run_attempt: 2 })],
            [jobsEndpoint(1), 0, jobsJson(1, [first])],
            [
              "repos/{owner}/{repo}/actions/runs/36763005302/attempts/2/jobs?per_page=30&page=1",
              0,
              jobsJson(1, [copied]),
            ],
            [annotationsEndpoint(11), 0, annotationsJson([LOST_MESSAGE])],
            [
              "repos/{owner}/{repo}/actions/jobs/11/logs",
              0,
              encodeJson(
                "##[group]Run check\nerror TS2322: original code failure\n##[error]Process completed with exit code 1."
              ),
            ],
            ["repos/{owner}/{repo}/pulls/1338", 0, pullJson("open", SHA)],
          ],
          commands
        )
      );
      expect(decision.reason).toBe("no-runner-loss");
      const rawCalls = yield* Ref.get(commands);
      const calls = endpoints(rawCalls);
      expect(A.contains(calls, annotationsEndpoint(11))).toBe(true);
      expect(A.contains(calls, annotationsEndpoint(21))).toBe(false);
    })
  );

  layerIt.effect("review: another run consuming the allowance before POST prevents the write", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      const inventory = `repos/{owner}/{repo}/actions/runs?head_sha=${SHA}&per_page=100&page=1`;
      let inventories = 0;
      const other = CiWorkflowJob.make({ ...restJob(21, "failure", lostSteps), run_id: 99, name: "Heavy / Job 11" });
      const retry = CiWorkflowJob.make({
        ...other,
        id: 22,
        run_attempt: 2,
        started_at: "2026-09-30T21:00:00Z",
        completed_at: "2026-09-30T21:01:00Z",
      });
      const replies: ReadonlyArray<GhReply> = [
        [RUN_ENDPOINT, 0, runJson()],
        [jobsEndpoint(1), 0, jobsJson(1, [restJob(11, "failure", lostSteps)])],
        [annotationsEndpoint(11), 0, annotationsJson([LOST_MESSAGE])],
        ["repos/{owner}/{repo}/pulls/1338", 0, pullJson("open", SHA)],
        ["repos/{owner}/{repo}/actions/runs/99", 0, runJson({ id: 99, run_attempt: 2 })],
        ["repos/{owner}/{repo}/actions/runs/99/jobs?filter=all&per_page=30&page=1", 0, jobsJson(2, [other, retry])],
      ];
      const base = answer(replies);
      const response = (call: GithubFetchCall) => {
        if (keyOf(argvOf(call)) !== inventory) return base(call);
        inventories += 1;
        return {
          total_count: inventories > 1 ? 2 : 1,
          workflow_runs: inventories > 1 ? [{ id: 36763005302 }, { id: 99 }] : [{ id: 36763005302 }],
        };
      };
      const error = yield* decideRun(CiRerunRunnerLossInput.make({ runId: 36763005302, cwd: "." })).pipe(
        withGh(replies, commands, response),
        Effect.flip
      );
      expect(error.message).toContain("consumed this retry before the write");
      const calls = yield* Ref.get(commands);
      expect(A.some(endpoints(calls), Str.startsWith("run rerun"))).toBe(false);
    })
  );

  layerIt.effect("review: duplicate pages or changing totals cannot prove complete retry history", () =>
    Effect.gen(function* () {
      const job = restJob(11, "failure", lostSteps);
      const noise = restJob(12, "success", []);
      for (const pages of [
        [[jobsEndpoint(1), 0, jobsJson(3, [job, noise, noise])]],
        [
          [jobsEndpoint(1), 0, jobsJson(2, [job])],
          [jobsEndpoint(2), 0, jobsJson(3, [noise, restJob(13, "success", [])])],
        ],
      ] satisfies ReadonlyArray<ReadonlyArray<GhReply>>) {
        const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const error = yield* decideRun(
          CiRerunRunnerLossInput.make({ runId: 36763005302, dryRun: true, cwd: "." })
        ).pipe(
          withGh(
            [
              [RUN_ENDPOINT, 0, runJson()],
              ...pages,
              [annotationsEndpoint(11), 0, annotationsJson([LOST_MESSAGE])],
              ["repos/{owner}/{repo}/pulls/1338", 0, pullJson("open", SHA)],
            ],
            commands
          ),
          Effect.flip
        );
        expect(error.message).toContain("Manual attention required");
        expect(error.message).toContain("history");
      }
    })
  );

  layerIt.effect(
    "review: later negative copied-step evidence cannot be overridden by an earlier runner-loss shape",
    () =>
      Effect.gen(function* () {
        const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const first = restJob(11, "failure", [step("Set up job", null)]);
        const copied = CiWorkflowJob.make({ ...first, id: 21, run_attempt: 2, steps: failedSteps });
        const error = yield* decideRun(
          CiRerunRunnerLossInput.make({ runId: 36763005302, dryRun: true, cwd: "." })
        ).pipe(
          withGh(
            [
              [RUN_ENDPOINT, 0, runJson({ run_attempt: 2 })],
              [jobsEndpoint(1), 0, jobsJson(1, [first])],
              [
                "repos/{owner}/{repo}/actions/runs/36763005302/attempts/2/jobs?per_page=30&page=1",
                0,
                jobsJson(1, [copied]),
              ],
              [annotationsEndpoint(11), 0, annotationsJson([LOST_MESSAGE])],
              ["repos/{owner}/{repo}/pulls/1338", 0, pullJson("open", SHA)],
            ],
            commands
          ),
          Effect.flip
        );
        expect(error.message).toContain("Manual attention required");
        expect(error.message).toContain("negative step evidence");
      })
  );

  layerIt.effect("review: a later repository step named Set up job is not implicit setup loss", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      const job = restJob(11, "failure", [step("Set up job", "success"), step("Set up job", "failure")]);
      const decision = yield* decideRun(
        CiRerunRunnerLossInput.make({ runId: 36763005302, dryRun: true, cwd: "." })
      ).pipe(
        withGh(
          [
            [RUN_ENDPOINT, 0, runJson()],
            [jobsEndpoint(1), 0, jobsJson(1, [job])],
            [annotationsEndpoint(11), 0, annotationsJson([])],
            [
              "repos/{owner}/{repo}/actions/jobs/11/logs",
              0,
              encodeJson(
                "##[group]Run check\nerror TS2322: repository command failed\n##[error]Process completed with exit code 1."
              ),
            ],
            ["repos/{owner}/{repo}/pulls/1338", 0, pullJson("open", SHA)],
          ],
          commands
        )
      );
      expect(decision.reason).toBe("no-runner-loss");
    })
  );

  layerIt.effect("review: a runner annotation cannot hide a timed-out step's code failure", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      const job = restJob(11, "failure", [step("Run check", "timed_out")]);
      const decision = yield* decideRun(
        CiRerunRunnerLossInput.make({ runId: 36763005302, dryRun: true, cwd: "." })
      ).pipe(
        withGh(
          [
            [RUN_ENDPOINT, 0, runJson()],
            [jobsEndpoint(1), 0, jobsJson(1, [job])],
            [annotationsEndpoint(11), 0, annotationsJson([LOST_MESSAGE])],
            [
              "repos/{owner}/{repo}/actions/jobs/11/logs",
              0,
              encodeJson(
                "##[group]Run check\nerror TS2322: code failure before timeout\n##[error]Process completed with exit code 1."
              ),
            ],
            ["repos/{owner}/{repo}/pulls/1338", 0, pullJson("open", SHA)],
          ],
          commands
        )
      );
      expect(decision.reason).toBe("no-runner-loss");
    })
  );

  layerIt.effect("review: unknown cancelled step outcomes cannot be relabeled runner loss", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      const job = restJob(11, "failure", [step("Run check", "cancelled")]);
      const error = yield* decideRun(CiRerunRunnerLossInput.make({ runId: 36763005302, dryRun: true, cwd: "." })).pipe(
        withGh(
          [
            [RUN_ENDPOINT, 0, runJson()],
            [jobsEndpoint(1), 0, jobsJson(1, [job])],
            [annotationsEndpoint(11), 0, annotationsJson([LOST_MESSAGE])],
            [
              "repos/{owner}/{repo}/actions/jobs/11/logs",
              0,
              encodeJson("##[group]Run check\nTest timed out in 5000ms\n##[error]Process completed with exit code 1."),
            ],
            ["repos/{owner}/{repo}/pulls/1338", 0, pullJson("open", SHA)],
          ],
          commands
        ),
        Effect.flip
      );
      expect(error.message).toContain("Manual attention required");
    })
  );

  layerIt.effect("classifies all five monitor fingerprints and reads logs only for unclassified failed jobs", () =>
    Effect.gen(function* () {
      const cases = [
        { expected: "setup-5xx", steps: [step("Set up job", "failure")], log: O.none<string>() },
        { expected: "runner-loss", steps: [step("Set up job", null)], log: O.none<string>() },
        {
          expected: "install-failure",
          steps: [step("Install dependencies", "failure"), step("Run verification lane", "skipped")],
          log: O.none<string>(),
        },
        { expected: "ci-timeout", steps: failedSteps, log: O.some("Test timed out in 5000ms") },
        {
          expected: "ts2589-no-location",
          steps: failedSteps,
          log: O.some(
            "@beep/box:check: error TS2589: Type instantiation is excessively deep and possibly infinite.\nFailed: @beep/box#check"
          ),
        },
      ];
      for (const entry of cases) {
        const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const job = restJob(11, "failure", entry.steps);
        const replies: ReadonlyArray<GhReply> = [
          [RUN_ENDPOINT, 0, runJson()],
          [jobsEndpoint(1), 0, jobsJson(2, [job, restJob(12, "success", failedSteps)])],
          [annotationsEndpoint(11), 0, annotationsJson([])],
          ["repos/{owner}/{repo}/pulls/1338", 0, pullJson("open", SHA)],
          ...O.toArray(
            O.map(
              entry.log,
              (log): GhReply => [
                "repos/{owner}/{repo}/actions/jobs/11/logs",
                0,
                encodeJson(`##[group]Run check\n${log}\n##[error]Process completed with exit code 1.`),
              ]
            )
          ),
        ];
        const decision = yield* decideRun(
          CiRerunRunnerLossInput.make({ runId: 36763005302, dryRun: true, cwd: "." })
        ).pipe(withGh(replies, commands));
        assertSome(
          O.flatMap(decision.rerunJob, (job) => job.flakeClass),
          entry.expected
        );
        const calls = yield* Ref.get(commands);
        const called = endpoints(calls);
        expect(A.filter(called, Str.endsWith("/logs"))).toEqual(
          O.toArray(O.map(entry.log, () => "repos/{owner}/{repo}/actions/jobs/11/logs"))
        );
        expect(A.some(called, Str.startsWith("run rerun"))).toBe(false);
      }
    })
  );

  layerIt.effect("refuses located diagnostics, mixed compiler failures and successful-step timeout chatter", () =>
    Effect.gen(function* () {
      for (const log of [
        "##[group]Run check\nsrc/a.ts(1,2): error TS2589: depth\n##[error]Process completed with exit code 1.",
        "##[group]Run check\n@beep/box:check: error TS2589: depth\nerror TS2322: real red\nFailed: @beep/box#check\n##[error]Process completed with exit code 1.",
        "##[group]Run install\nrequest timed out after 5 seconds\n##[group]Run check\nerror TS2322: real red\n##[error]Process completed with exit code 1.",
      ]) {
        const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const decision = yield* decideRun(
          CiRerunRunnerLossInput.make({ runId: 36763005302, dryRun: true, cwd: "." })
        ).pipe(
          withGh(
            [
              [RUN_ENDPOINT, 0, runJson()],
              [
                jobsEndpoint(1),
                0,
                jobsJson(1, [
                  restJob(
                    11,
                    "failure",
                    Str.includes("##[group]Run install")(log)
                      ? [step("Run install", "success"), step("Run check", "failure")]
                      : failedSteps
                  ),
                ]),
              ],
              [annotationsEndpoint(11), 0, annotationsJson([])],
              ["repos/{owner}/{repo}/actions/jobs/11/logs", 0, encodeJson(log)],
            ],
            commands
          )
        );
        expect(decision.reason).toBe("no-runner-loss");
        expect(decision.rerun).toBe(false);
      }
    })
  );

  layerIt.effect("fails visibly with log bodies withheld on unreadable or oversized logs", () =>
    Effect.gen(function* () {
      for (const [status, log] of [
        [1, "sensitive-log-marker"],
        [0, encodeJson(Str.repeat(4_000_001)("x"))],
      ] satisfies ReadonlyArray<readonly [number, string]>) {
        const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const error = yield* decideRun(CiRerunRunnerLossInput.make({ runId: 36763005302, cwd: "." })).pipe(
          withGh(
            [
              [RUN_ENDPOINT, 0, runJson()],
              [jobsEndpoint(1), 0, jobsJson(1, [restJob(11, "failure", failedSteps)])],
              [annotationsEndpoint(11), 0, annotationsJson([])],
              ["repos/{owner}/{repo}/actions/jobs/11/logs", status, log],
            ],
            commands
          ),
          Effect.flip
        );
        expect(error.message).toContain("body withheld");
        expect(error.message).not.toContain("sensitive-log-marker");
        const calls = yield* Ref.get(commands);
        expect(A.some(endpoints(calls), Str.startsWith("run rerun"))).toBe(false);
      }
    })
  );

  layerIt.effect(
    "re-runs a lost job beside a red whose steps cannot be told apart, unless that log holds a timeout",
    () =>
      Effect.gen(function* () {
        const decide = Effect.fnUntraced(function* (printed: string) {
          const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
          return yield* decideRun(CiRerunRunnerLossInput.make({ runId: 36763005302, dryRun: true, cwd: "." })).pipe(
            withGh(
              [
                [RUN_ENDPOINT, 0, runJson()],
                [
                  jobsEndpoint(1),
                  0,
                  jobsJson(2, [
                    restJob(11, "failure", lostSteps),
                    restJob(12, "failure", [step("Probe", "success"), step("Verify", "failure")]),
                  ]),
                ],
                [annotationsEndpoint(11), 0, annotationsJson([LOST_MESSAGE])],
                [annotationsEndpoint(12), 0, annotationsJson([])],
                [
                  "repos/{owner}/{repo}/actions/jobs/12/logs",
                  0,
                  encodeJson(
                    `##[group]Run probe\n${printed}\n##[error]Process completed with exit code 1.\n##[group]Run verify\nlint error\n##[error]Process completed with exit code 1.\nCleaning up orphan processes`
                  ),
                ],
                ["repos/{owner}/{repo}/pulls/1338", 0, pullJson("open", SHA)],
              ],
              commands
            )
          );
        });
        const decision = yield* decide("probe failed");
        expect(decision.reason).toBe("runner-loss");
        assertSome(
          O.map(decision.rerunJob, (job) => job.id),
          11
        );
        const refused = yield* decide("Test timed out in 5000ms").pipe(Effect.flip);
        expect(refused.message).toContain("Manual attention required for job 12");
      })
  );

  layerIt.effect("requires actual execution history before reporting another run's retry as spent", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      const decision = yield* decideRun(CiRerunRunnerLossInput.make({ runId: 36763005302, cwd: "." })).pipe(
        withGh(
          [
            [RUN_ENDPOINT, 0, runJson()],
            [jobsEndpoint(1), 0, jobsJson(1, [restJob(11, "failure", lostSteps)])],
            [annotationsEndpoint(11), 0, annotationsJson([LOST_MESSAGE])],
            [
              `repos/{owner}/{repo}/actions/runs?head_sha=${SHA}&per_page=100&page=1`,
              0,
              encodeJson({ total_count: 2, workflow_runs: [{ id: 36763005302 }, { id: 99 }] }),
            ],
            ["repos/{owner}/{repo}/actions/runs/99", 0, runJson({ id: 99, run_attempt: 2 })],
            [
              "repos/{owner}/{repo}/actions/runs/99/jobs?filter=all&per_page=30&page=1",
              0,
              jobsJson(2, [
                CiWorkflowJob.make({ ...restJob(21, "failure", lostSteps), run_id: 99, name: "Heavy / Job 11" }),
                CiWorkflowJob.make({
                  ...restJob(22, "failure", lostSteps),
                  run_id: 99,
                  run_attempt: 2,
                  name: "Heavy / Job 11",
                  started_at: "2026-09-30T21:00:00Z",
                  completed_at: "2026-09-30T21:01:00Z",
                }),
              ]),
            ],
          ],
          commands
        )
      );
      expect(decision.reason).toBe("job-reruns-exhausted");
      const calls = yield* Ref.get(commands);
      expect(A.some(endpoints(calls), Str.startsWith("run rerun"))).toBe(false);
    })
  );

  layerIt.effect("still classifies an exhausted log fingerprint while refusing another rerun", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      const first = restJob(11, "failure", failedSteps);
      const second = CiWorkflowJob.make({
        ...first,
        id: 21,
        run_attempt: 2,
        started_at: "2026-09-30T21:00:00Z",
        completed_at: "2026-09-30T21:01:00Z",
      });
      const decision = yield* decideRun(CiRerunRunnerLossInput.make({ runId: 36763005302, cwd: "." })).pipe(
        withGh(
          [
            [RUN_ENDPOINT, 0, runJson({ run_attempt: 2 })],
            [jobsEndpoint(1), 0, jobsJson(1, [first])],
            [
              "repos/{owner}/{repo}/actions/runs/36763005302/attempts/2/jobs?per_page=30&page=1",
              0,
              jobsJson(1, [second]),
            ],
            [annotationsEndpoint(21), 0, annotationsJson([])],
            [
              "repos/{owner}/{repo}/actions/jobs/21/logs",
              0,
              encodeJson("##[group]Run tests\nTest timed out in 5000ms\n##[error]Process completed with exit code 1."),
            ],
          ],
          commands
        )
      );
      expect(decision.reason).toBe("job-reruns-exhausted");
      expect(decision.lostJobs).toHaveLength(1);
      assertSome(
        O.flatMap(A.head(decision.lostJobs), (job) => job.flakeClass),
        "ci-timeout"
      );
      const calls = yield* Ref.get(commands);
      expect(A.some(endpoints(calls), Str.startsWith("run rerun"))).toBe(false);
    })
  );

  layerIt.effect("fails visibly when a job inventory cannot prove the allowance", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      const error = yield* decideRun(CiRerunRunnerLossInput.make({ runId: 36763005302, cwd: "." })).pipe(
        withGh(
          [
            [RUN_ENDPOINT, 0, runJson()],
            [jobsEndpoint(1), 0, jobsJson(2, [])],
          ],
          commands
        ),
        Effect.flip
      );
      expect(error.message).toBe("Attempt job inventory incomplete; no rerun issued.");
      const calls = yield* Ref.get(commands);
      expect(A.some(endpoints(calls), Str.startsWith("run rerun"))).toBe(false);
    })
  );

  layerIt.effect("refuses a changed attempt or head immediately before the rerun write", () =>
    Effect.gen(function* () {
      for (const change of [{ run_attempt: 2 }, { head_sha: NEWER_SHA }]) {
        const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        let runReads = 0;
        const replies: ReadonlyArray<GhReply> = [
          [RUN_ENDPOINT, 0, runJson()],
          ...failedAttemptReplies,
          [
            `repos/{owner}/{repo}/actions/runs?head_sha=${SHA}&per_page=100&page=1`,
            0,
            encodeJson({ total_count: 1, workflow_runs: [{ id: 36763005302 }] }),
          ],
          ["repos/{owner}/{repo}/pulls/1338", 0, pullJson("open", SHA)],
        ];
        const base = answer(replies);
        const response = (call: GithubFetchCall) => {
          if (keyOf(argvOf(call)) !== RUN_ENDPOINT) return base(call);
          runReads += 1;
          return Result.getOrThrow(decodeOutput(runJson(runReads > 1 ? change : {})));
        };
        const error = yield* decideRun(CiRerunRunnerLossInput.make({ runId: 36763005302, cwd: "." })).pipe(
          withGh(replies, commands, response),
          Effect.flip
        );
        expect(error.message).toBe("Run attempt or head changed before rerun; no write issued.");
        const calls = yield* Ref.get(commands);
        expect(A.some(endpoints(calls), Str.startsWith("run rerun"))).toBe(false);
      }
    })
  );

  layerIt.effect("refuses a push or run change during the final retry history scan", () =>
    Effect.forEach(
      [
        { run: {}, liveSha: NEWER_SHA },
        { run: { run_attempt: 2 }, liveSha: SHA },
        { run: { head_sha: NEWER_SHA }, liveSha: SHA },
        { run: { status: "in_progress" }, liveSha: SHA },
        { run: { conclusion: "success" }, liveSha: SHA },
      ],
      Effect.fnUntraced(function* ({ run, liveSha }) {
        const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
        const inventory = `repos/{owner}/{repo}/actions/runs?head_sha=${SHA}&per_page=100&page=1`;
        const pull = "repos/{owner}/{repo}/pulls/1338";
        const replies: ReadonlyArray<GhReply> = [
          [RUN_ENDPOINT, 0, runJson()],
          ...failedAttemptReplies,
          [inventory, 0, encodeJson({ total_count: 1, workflow_runs: [{ id: 36763005302 }] })],
          [pull, 0, pullJson("open", SHA)],
          ["run rerun --job 11", 0, "Requested"],
        ];
        const base = answer(replies);
        let scans = 0;
        const response = (call: GithubFetchCall) => {
          const endpoint = keyOf(argvOf(call));
          if (endpoint === inventory) scans += 1;
          if (scans < 2) return base(call);
          if (endpoint === RUN_ENDPOINT) return Result.getOrThrow(decodeOutput(runJson(run)));
          if (endpoint === pull) return Result.getOrThrow(decodeOutput(pullJson("open", liveSha)));
          return base(call);
        };
        const error = yield* decideRun(CiRerunRunnerLossInput.make({ runId: 36763005302, cwd: "." })).pipe(
          withGh(replies, commands, response),
          Effect.flip
        );
        expect(error.message).toBe("Run attempt or head changed before rerun; no write issued.");
        expect(scans).toBe(2);
        const calls = yield* Ref.get(commands);
        expect(reruns(calls)).toEqual([]);
      }),
      { concurrency: 1 }
    ).pipe(Effect.asVoid)
  );

  layerIt.effect("neutralizes untrusted job names before writing console output", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      const job = CiWorkflowJob.make({
        ...restJob(11, "failure", [step("Set up job", "failure")]),
        name: "job\n::error::untrusted\n##[warning]untrusted",
      });
      yield* decideRun(CiRerunRunnerLossInput.make({ runId: 36763005302, dryRun: true, cwd: "." })).pipe(
        withGh(
          [
            [RUN_ENDPOINT, 0, runJson()],
            [jobsEndpoint(1), 0, jobsJson(1, [job])],
            [annotationsEndpoint(11), 0, annotationsJson([])],
            ["repos/{owner}/{repo}/pulls/1338", 0, pullJson("open", SHA)],
          ],
          commands
        )
      );
      const output = yield* logs;
      expect(output).not.toContain("\n::error::untrusted");
      expect(output).not.toContain("\n##[warning]untrusted");
      expect(output).toContain("\u200b::error::untrusted");
    })
  );

  layerIt.effect("retries three jobs lost in one attempt one at a time across attempts 2 to 4", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      const attempt1 = [attemptJob(11, LINT, 1, T1), attemptJob(12, COVERAGE, 1, T1), attemptJob(13, DOCGEN, 1, T1)];
      const lostIds = [11, 12, 13];
      const first = yield* evaluate([attempt1], lostIds, commands);
      assertSome(
        O.map(first.rerunJob, (job) => job.id),
        11
      );
      // Attempt 2 re-ran Lint Policy (green); the other two are copies whose
      // own annotations are blank, so their verdict comes from attempt 1.
      const attempt2 = [
        attemptJob(21, LINT, 2, "2026-09-30T21:00:00Z", "success"),
        attemptJob(22, COVERAGE, 2, T1),
        attemptJob(23, DOCGEN, 2, T1),
      ];
      const second = yield* evaluate([attempt1, attempt2], lostIds, commands);
      deepStrictEqual(
        A.map(second.lostJobs, (job) => job.id),
        [22, 23]
      );
      assertSome(
        O.map(second.rerunJob, (job) => job.id),
        22
      );
      const attempt3 = [
        attemptJob(31, LINT, 3, "2026-09-30T21:00:00Z", "success"),
        attemptJob(32, COVERAGE, 3, "2026-09-30T22:00:00Z", "success"),
        attemptJob(33, DOCGEN, 3, T1),
      ];
      const third = yield* evaluate([attempt1, attempt2, attempt3], lostIds, commands);
      assertSome(
        O.map(third.rerunJob, (job) => job.id),
        33
      );
      const got11 = yield* Ref.get(commands);
      deepStrictEqual(reruns(got11), ["run rerun --job 11", "run rerun --job 22", "run rerun --job 33"]);
      const got12 = yield* Ref.get(commands);
      const called = endpoints(got12);
      expect(A.contains(called, annotationsEndpoint(13))).toBe(true);
    })
  );

  layerIt.effect("stops the same job after one rerun even when attempts and job ids change", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      const attempts = [
        [attemptJob(11, LINT, 1, "2026-09-30T20:00:00Z")],
        [attemptJob(21, LINT, 2, "2026-09-30T21:00:00Z")],
        [attemptJob(31, LINT, 3, "2026-09-30T22:00:00Z")],
        [attemptJob(41, LINT, 4, "2026-09-30T23:00:00Z")],
      ];
      const first = yield* evaluate(A.take(attempts, 1), [11, 21, 31, 41], commands);
      expect(first.reason).toBe("runner-loss");
      const second = yield* evaluate(A.take(attempts, 2), [11, 21, 31, 41], commands);
      expect(second.reason).toBe("job-reruns-exhausted");
      expect(A.map(second.lostJobs, (job) => job.reruns)).toEqual([1]);
      const fourth = yield* evaluate(attempts, [11, 21, 31, 41], commands);
      expect(fourth.reason).toBe("job-reruns-exhausted");
      const got13 = yield* Ref.get(commands);
      deepStrictEqual(reruns(got13), ["run rerun --job 11"]);
    })
  );

  layerIt.effect("stops every job at the run ceiling", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      const attempts = A.makeBy(8, (index) => [
        attemptJob(10 * (index + 1) + 1, index === 7 ? DOCGEN : LINT, index + 1, `2026-09-30T1${index}:00:00Z`),
      ]);
      const capped = yield* evaluate(
        attempts,
        A.map(A.flatten(attempts), (job) => job.id),
        commands
      );
      expect(capped.reason).toBe("attempt-cap");
      const got14 = yield* Ref.get(commands);
      deepStrictEqual(reruns(got14), []);
    })
  );

  layerIt.effect("runs through the command with flags and fails visibly on errors", () =>
    Effect.gen(function* () {
      const commands = yield* Ref.make<ReadonlyArray<ReadonlyArray<string>>>([]);
      yield* runCommand(["--run-id", "36763005302", "--attempt", "1", "--max-attempt", "2", "--dry-run"]).pipe(
        withGh(
          [
            [RUN_ENDPOINT, 0, runJson()],
            ...failedAttemptReplies,
            ["repos/{owner}/{repo}/pulls/1338", 0, pullJson("open", SHA)],
          ],
          commands
        ),
        withEnv
      );
      const logs15 = yield* logs;
      expect(logs15).toContain("attempt 1 (run ceiling 2, 1 reruns per job)");
      const got16 = yield* Ref.get(commands);
      expect(A.some(got16, (args) => args[0] === "run")).toBe(false);

      const exit = yield* runCommand(["--run-id", "1"]).pipe(withGh([], commands), withEnv, Effect.exit);
      expect(exit._tag).toBe("Failure");
      const errors17 = yield* errors;
      expect(errors17).toContain("[ci] GitHub API repos/{owner}/{repo}/actions/runs/1 failed (HTTP 404)");
    })
  );
  // The workflow runs on `workflow_run`, whose token can write Actions state
  // for any run. It must stay on a hosted runner, read the triggering run only
  // through the API, never check out or execute pull-request code, and
  // receive no secrets.
  layerIt.effect("keeps the workflow on default-branch code with least privilege", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      const readYaml = (relative: string) =>
        fs
          .readFileString(path.join(repoRoot, relative))
          .pipe(Effect.map((text) => ({ text, value: parseWorkflowYaml(text) })));
      const workflow = yield* readYaml(".github/workflows/rerun-runner-loss.yml");
      const check = yield* readYaml(".github/workflows/check.yml");
      const heavyAdmit = yield* readYaml(".github/workflows/heavy-admit.yml");
      expect(yamlAt(workflow.value, ["on"])).toEqual({
        workflow_run: {
          workflows: [
            yamlAt(check.value, ["name"]),
            yamlAt(heavyAdmit.value, ["name"]),
            "Vercel Deploy",
            "Job Context Contract PR",
            "Hub pipe security",
            "Skills Update Train",
          ],
          types: ["completed"],
        },
      });
      expect(yamlAt(workflow.value, ["permissions"])).toEqual({});
      expect(yamlAt(workflow.value, ["concurrency", "cancel-in-progress"])).toBe(false);
      const job = (path: ReadonlyArray<string | number>) => yamlAt(workflow.value, ["jobs", "rerun", ...path]);
      expect(job(["runs-on"])).toBe("ubuntu-24.04");
      expect(job(["if"])).toContain("github.event.workflow_run.conclusion == 'failure'");
      expect(job(["if"])).toContain("vars.BEEP_RERUN_RUNNER_LOSS != 'false'");
      expect(job(["permissions"])).toEqual({
        actions: "write",
        checks: "read",
        contents: "read",
        "pull-requests": "read",
      });
      expect(job(["steps", 0, "with"])).toEqual({
        ref: "${{ github.event.repository.default_branch }}",
        "persist-credentials": false,
      });
      // A GitHub-API command needs Bun and a script-free install, not the
      // monorepo setup (quality audit M15).
      expect(job(["steps", 1, "uses"])).toBe("./.github/actions/setup-bun");
      expect(job(["steps", 2, "run"])).toBe("bun install --frozen-lockfile --ignore-scripts");
      expect(workflow.text).not.toContain("setup-monorepo-ci");
      expect(job(["steps", 3, "run"])).toBe(
        'bun run beep ci rerun-runner-loss --run-id "$RUN_ID" --attempt "$RUN_ATTEMPT"'
      );
      const code = pipe(
        Str.split(workflow.text, "\n"),
        A.filter((line) => !Str.startsWith("#")(Str.trim(line))),
        A.join("\n")
      );
      expect(code).not.toContain("secrets.");
      expect(job(["steps", 0, "with", "ref"])).not.toContain("workflow_run.head_");
      expect(yamlAt(workflow.value, ["concurrency", "group"])).toBe(
        "rerun-runner-loss-${{ github.event.workflow_run.id }}"
      );
      expect(code).not.toContain("beep-fleet-heavy");
      expect(code).not.toContain("beep-ec2-heavy");
    })
  );
});

// #1882: the dependency review's live layers run `gh api` through the shared
// GithubPolicyClient. The scripted gh answers exact argument lists only, so the
// test proves the argument lists, the raw reply for a failed call, and a spawn
// failure reported as unknown, without reaching GitHub.
const REVIEW_SHA = SHA;
const SPAWN_FAILURE_SHA = "d1f3330135e21c9646685097f1d6c8c8b09c77de";
const reviewRow = {
  change_type: "added",
  manifest: "packages/tooling/tool/cli/python/photo-face/uv.lock",
  ecosystem: "pip",
  name: "urllib3",
  version: "2.7.0",
  package_url: "pkg:pypi/urllib3@2.7.0",
  license: "MIT",
  source_repository_url: null,
  scope: "runtime",
  vulnerabilities: [
    {
      severity: "high",
      advisory_ghsa_id: "GHSA-8988-9cw3-xx77",
      advisory_summary: "urllib3 advisory",
      advisory_url: "https://github.com/advisories/GHSA-8988-9cw3-xx77",
    },
  ],
};
const reviewReplies = HashMap.make(
  [`api --jq .sha repos/{owner}/{repo}/commits/${REVIEW_SHA}`, { stdout: `${REVIEW_SHA}\n` }],
  [
    `api -i repos/{owner}/{repo}/dependency-graph/compare/${REVIEW_SHA}...${REVIEW_SHA}?per_page=1&page=1`,
    { stdout: `HTTP/2.0 200 OK\r\nContent-Type: application/json; charset=utf-8\r\n\r\n${encodeJson([reviewRow])}` },
  ]
);
const reviewSpawner = ScriptedSpawner.make((command, args) => {
  const key = A.join(args, " ");
  return key === `api --jq .sha repos/{owner}/{repo}/commits/${SPAWN_FAILURE_SHA}`
    ? ScriptedSpawner.notFound(command)
    : O.getOrElse(HashMap.get(reviewReplies, key), () => ({ exit: 1, stdout: `gh: unscripted ${key} (HTTP 404)` }));
});
const reviewPlatform = Layer.merge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer), reviewSpawner.layer);

it.layer(Layer.provideMerge(Layer.provideMerge(DependencyReviewLive, GithubPolicyClientLive), reviewPlatform), {
  timeout: "30 seconds",
})("dependency review over the live gh client", (layerIt) => {
  layerIt.effect("runs the exact gh api calls and fails closed when gh cannot start", () =>
    Effect.gen(function* () {
      const service = yield* DependencyReview;
      const verdict = yield* service.review(DependencyReviewRequest.make({ base: REVIEW_SHA, head: REVIEW_SHA }));
      expect(verdict._tag === "fail" && A.map(verdict.findings, (finding) => finding.name)).toEqual(["urllib3"]);
      const client = yield* GithubPolicyClient;
      const request18 = yield* client.request(["repos/{owner}/{repo}/license"]);
      expect(request18).toEqual({
        exitCode: 1,
        output: "gh: unscripted api repos/{owner}/{repo}/license (HTTP 404)",
        truncated: false,
      });
      const unknown = yield* service.review(
        DependencyReviewRequest.make({ base: SPAWN_FAILURE_SHA, head: REVIEW_SHA })
      );
      expect(unknown._tag === "unknown" && unknown.reason).toBe("request-failed");
      expect(A.map(reviewSpawner.spawns, (spawn) => A.join([spawn.command, ...spawn.args], " "))).toEqual([
        `gh api --jq .sha repos/{owner}/{repo}/commits/${REVIEW_SHA}`,
        `gh api --jq .sha repos/{owner}/{repo}/commits/${REVIEW_SHA}`,
        `gh api -i repos/{owner}/{repo}/dependency-graph/compare/${REVIEW_SHA}...${REVIEW_SHA}?per_page=1&page=1`,
        "gh api repos/{owner}/{repo}/license",
        `gh api --jq .sha repos/{owner}/{repo}/commits/${SPAWN_FAILURE_SHA}`,
      ]);
    })
  );
});

it("does not retry mixed code failures merely because a timeout or TS2589 also appeared", () => {
  assertNone(detectYeetMonitorFlakeClass("Test timed out in 5000ms\nerror TS2322: real red"));
  assertNone(detectYeetMonitorFlakeClass("Test timed out in 5000ms\nAssertionError: expected true to be false"));
  assertNone(
    detectYeetMonitorFlakeClass("@beep/box:check: error TS2589: depth\nFailed: @beep/box#check\nTypeError: real red")
  );
});

it("normalizes a decorated log only once so tabbed code diagnostics remain visible", () => {
  const normalized = "error TS2322: bad\tx\ty\nTest timed out in 5000ms";
  assertNone(classifyNormalizedLog(normalized));
  assertNone(detectYeetMonitorFlakeClass(`Check\tRun check\t2026-10-01T12:00:00.1Z ${normalized}`));
});

describe("complete failed-step log evidence boundaries", () => {
  const apiStep = (
    name: string,
    conclusion: string | null,
    started_at: string | null = null,
    completed_at: string | null = null
  ) => FailedJobLogStep.make({ name, conclusion, started_at, completed_at });
  const timeout = "Test timed out in 5000ms\n##[error]Process completed with exit code 1.";

  it("withholds classification for unknown outcomes even without marked error regions", () => {
    for (const conclusion of ["cancelled", "action_required", "neutral", "unknown"]) {
      assertNone(
        isolateFailedJobLogSteps(`##[group]Run check\nchecking stopped\n##[group]Run cleanup\n${timeout}`, [
          apiStep("Run check", conclusion),
          apiStep("Run cleanup", "failure"),
        ])
      );
      expect(
        runnerLossFailedJob(
          restJob(11, "failure", [step("Set up job", "failure"), step("Run check", conclusion)]),
          evidence([LOST_MESSAGE])
        ).runnerLoss
      ).toBe(false);
    }
  });

  it("rejects runtime errors before groups, empty error coverage and skipped-step failure regions", () => {
    const failed = apiStep("Run check", "failure");
    assertNone(isolateFailedJobLogSteps(`TypeError: startup failed\n##[group]Run check\n${timeout}`, [failed]));
    assertNone(isolateFailedJobLogSteps("##[group]Run check\nchecking stopped", [failed]));
    assertNone(
      isolateFailedJobLogSteps(`##[group]Run skipped\n${timeout}\n##[group]Run check\n${timeout}`, [
        apiStep("Run skipped", "skipped"),
        failed,
      ])
    );
    assertNone(isolateFailedJobLogSteps("", []));
  });

  it("requires step names and timestamps to agree when both provide evidence", () => {
    const start = "2026-12-21T12:00:00Z";
    const end = "2026-12-21T12:01:00Z";
    const lines =
      "2026-12-21T12:00:01.000Z ##[group]Run check\n2026-12-21T12:00:02.000Z Test timed out in 5000ms\n2026-12-21T12:00:03.000Z ##[error]Process completed with exit code 1.";
    const result = isolateFailedJobLogSteps(lines, [apiStep("Run check", "timed_out", start, end)]);
    assertSome(result, ["Run check\nTest timed out in 5000ms\nProcess completed with exit code 1."]);
    assertNone(
      isolateFailedJobLogSteps(lines, [apiStep("Run check", "failure", "2026-12-21T13:00:00Z", "2026-12-21T13:01:00Z")])
    );
  });
  it("refuses incomplete log outcomes while preserving separate runner-loss shape and annotation evidence", () => {
    assertNone(
      isolateFailedJobLogSteps(`##[group]Run check\nchecking stopped\n##[group]Run cleanup\n${timeout}`, [
        apiStep("Run check", null),
        apiStep("Run cleanup", "failure"),
      ])
    );
    expect(runnerLossFailedJob(restJob(11, "failure", [step("Set up job", null)]), evidence([])).runnerLoss).toBe(true);
    expect(runnerLossFailedJob(restJob(11, "failure", lostSteps), evidence([LOST_MESSAGE])).runnerLoss).toBe(true);
  });

  it("refuses contradictory partial times for both name and structural mappings", () => {
    const failed = apiStep("Run check", "failure", "2026-12-21T12:00:00Z", "2026-12-21T12:01:00Z");
    for (const title of ["Run check", "Run unknown"]) {
      for (const time of ["11:59:59.000Z", "12:01:01.000Z", "13:00:01.000Z"]) {
        assertNone(
          isolateFailedJobLogSteps(
            `2026-12-21T${time} ##[group]${title}\nTest timed out in 5000ms\n##[error]Process completed with exit code 1.`,
            [failed]
          )
        );
      }
    }
  });

  it("keeps safe partial, absent-log-time and absent-API-time evidence paths", () => {
    const failed = apiStep("Run check", "failure", "2026-12-21T12:00:00Z", "2026-12-21T12:01:00Z");
    const expected = ["Run check\nTest timed out in 5000ms\nProcess completed with exit code 1."];
    assertSome(isolateFailedJobLogSteps(`2026-12-21T12:00:01.000Z ##[group]Run check\n${timeout}`, [failed]), expected);
    assertSome(isolateFailedJobLogSteps(`##[group]Run check\n${timeout}`, [failed]), expected);
    assertSome(
      isolateFailedJobLogSteps(`2026-12-21T12:00:01.000Z ##[group]Run check\n${timeout}`, [
        apiStep("Run check", "failure", "2026-12-21T12:00:00Z", null),
      ]),
      expected
    );
    assertSome(
      isolateFailedJobLogSteps(`2026-12-21T12:00:01.000Z ##[group]Run check\n${timeout}`, [
        apiStep("Run check", "failure", null, "2026-12-21T12:01:00Z"),
      ]),
      expected
    );
    assertSome(
      isolateFailedJobLogSteps(`2026-12-21T13:00:01.000Z ##[group]Run check\n${timeout}`, [
        apiStep("Run check", "failure"),
      ]),
      expected
    );
  });
  it("honors independently available API bounds and refuses reversed intervals", () => {
    const outside = `2026-12-21T13:00:01.000Z ##[group]Run check\n${timeout}`;
    assertNone(isolateFailedJobLogSteps(outside, [apiStep("Run check", "failure", null, "2026-12-21T12:01:00Z")]));
    assertNone(
      isolateFailedJobLogSteps(`2026-12-21T11:59:59.000Z ##[group]Run check\n${timeout}`, [
        apiStep("Run check", "failure", "2026-12-21T12:00:00Z", null),
      ])
    );
    assertNone(
      isolateFailedJobLogSteps(`##[group]Run check\n${timeout}`, [
        apiStep("Run check", "failure", "2026-12-21T13:00:00Z", "2026-12-21T12:01:00Z"),
      ])
    );
  });
});

describe("a whole log that rules out a flake", () => {
  const ran = (name: string, conclusion: string) =>
    FailedJobLogStep.make({
      name,
      conclusion,
      started_at: "2026-12-25T12:08:03Z",
      completed_at: "2026-12-25T12:08:03Z",
    });
  const steps = [ran("Set up job", "success"), ran("Probe", "success"), ran("Verify", "failure")];
  const jobLog = (probe: ReadonlyArray<string>, verify: ReadonlyArray<string> = ["lint error: no-floating-promises"]) =>
    A.join(
      A.map(
        [
          "Complete job name: Check",
          "##[group]Run probe",
          ...probe,
          "##[group]Run verify",
          ...verify,
          "##[error]Process completed with exit code 1.",
          "Post job cleanup.",
          "Cleaning up orphan processes",
        ],
        (line) => `2026-12-25T12:08:03.1Z ${line}`
      ),
      "\n"
    );
  const finishedRun = (printed: string) => [" RUN  v5.1.0 /repo", printed, "   Duration  2s"];

  it("gives the answer that unbounded steps withhold", () => {
    const log = jobLog(["error TS2322: tolerated"]);
    assertNone(isolateFailedJobLogSteps(log, steps));
    expect(jobLogRulesOutFlake(log, steps)).toBe(true);
    expect(jobLogRulesOutFlake(steps)(log)).toBe(true);
  });

  it("reads past what the tests of a finished run printed", () => {
    expect(jobLogRulesOutFlake(jobLog(finishedRun("Test timed out in 5000ms")), steps)).toBe(true);
    expect(jobLogRulesOutFlake(jobLog(finishedRun("error TS2589: a fixture")), steps)).toBe(true);
  });

  it("counts the failures a finished run reports itself, a marked error before its tests included", () => {
    const reported = (setUp: string, failure: string) => [
      " RUN  v5.1.0 /repo",
      setUp,
      " ❯ test/box.test.ts (1 test | 1 failed) 5012ms",
      "⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯",
      failure,
      "   Duration  6s",
    ];
    const assertion = "AssertionError: expected 1 to be 2";
    expect(jobLogRulesOutFlake(jobLog(reported("transforming", assertion)), steps)).toBe(true);
    expect(jobLogRulesOutFlake(jobLog(reported("transforming", "Error: Test timed out in 5000ms.")), steps)).toBe(
      false
    );
    expect(
      jobLogRulesOutFlake(jobLog(reported("##[error]Error: request timed out after 5 seconds", assertion)), steps)
    ).toBe(false);
  });

  it("withholds the answer for flake text in any step, whatever code failure stands beside it", () => {
    const code = "error TS2322: real red";
    for (const flake of [
      "Test timed out in 5000ms",
      "Hook timed out in 5000ms",
      "request timed out after 5 seconds",
      "The action 'Probe' has timed out after 7 minutes.",
      "The job has exceeded the maximum execution time",
      "@beep/box:check: error TS2589: Type instantiation is excessively deep and possibly infinite.",
    ]) {
      expect(jobLogRulesOutFlake(jobLog([flake, code]), steps), flake).toBe(false);
      expect(jobLogRulesOutFlake(jobLog([], [code, flake]), steps), flake).toBe(false);
    }
  });

  it("judges each step's test run alone, so a later run's summary cannot finish an earlier one", () => {
    const [start, printed, summary] = finishedRun("Test timed out in 5000ms") as [string, string, string];
    expect(jobLogRulesOutFlake(jobLog([start, printed], [start, summary]), steps)).toBe(false);
  });

  it("withholds the answer when the log is cut short or a test output holds a step header", () => {
    const log = jobLog(["probe failed"]);
    expect(jobLogRulesOutFlake(Str.replace("Cleaning up orphan processes", "")(log), steps)).toBe(false);
    expect(jobLogRulesOutFlake(`${log}\nthe next step printed this`, steps)).toBe(false);
    expect(jobLogRulesOutFlake(jobLog(finishedRun("##[group]Run nested\nTest timed out in 5000ms")), steps)).toBe(
      false
    );
  });

  it("takes the runner's clean-up as the end of a log, with the processes it ended", () => {
    const log = jobLog(["probe failed"]);
    expect(
      jobLogRulesOutFlake(`${log}\n2026-12-25T12:08:04.1Z Terminate orphan process: pid (71) (node)\n`, steps)
    ).toBe(true);
  });

  it("withholds the answer for an uncertain step, a failed set-up and a job without a failed step", () => {
    const log = jobLog(["probe failed"]);
    expect(jobLogRulesOutFlake(log, A.append(steps, ran("Save", "cancelled")))).toBe(false);
    expect(jobLogRulesOutFlake(log, [ran("Set up job", "failure"), ran("Verify", "skipped")])).toBe(false);
    expect(jobLogRulesOutFlake(log, [ran("Set up job", "failure"), ran("Complete job", "failure")])).toBe(false);
    expect(jobLogRulesOutFlake(log, [ran("Set up job", "success"), ran("Verify", "success")])).toBe(false);
  });
});
