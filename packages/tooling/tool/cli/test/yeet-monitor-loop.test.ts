import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import {
  classifyNormalizedLog,
  detectGithubJobShapeClass,
  GithubJobRecord,
  GithubJobShapeClass,
  GithubJobStepRecord,
  githubJobShapeEvidence,
} from "@beep/repo-cli/test/SharedInternals";
import {
  applyYeetMonitorJobDecision,
  collectYeetMonitorFailedJobs,
  detectYeetMonitorFlakeClass,
  emptyYeetMonitorRerunBudget,
  isolateYeetMonitorJobLogFailure,
  planYeetMonitorReruns,
  RepoRunContext,
  renderYeetMonitorJobDecision,
  stripYeetMonitorLogDecoration,
  YeetMonitorFailedJob,
  YeetMonitorFlakeClass,
  yeetMonitorRerunCommand,
  yeetMonitorRerunKey,
  yeetMonitorTerminalState,
} from "@beep/repo-cli/test/Yeet";
import { A } from "@beep/utils";
import * as BunCrypto from "@effect/platform-bun/BunCrypto";
import { describe, expect, it } from "@effect/vitest";
import { assertNone, assertSome, deepStrictEqual } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import { flow, pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as HashSet from "effect/HashSet";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as PlatformError from "effect/PlatformError";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as TestConsole from "effect/testing/TestConsole";
import { provideSpawner } from "./support/ScriptedProcess.ts";
import { provideLegacyGh } from "./support/YeetGithub.ts";
import type { ScriptResult } from "@beep/commands/ScriptedSpawner";

const encodeJson = flow(S.encodeUnknownResult(S.fromJsonString(S.Unknown)), Result.getOrThrow);

// `gh run view --job <id> --log-failed` emits `<job>\t<step>\t<timestamp> <line>`
// and sometimes an `##[error]` workflow-command marker. These fixtures keep that
// decoration so the detectors are exercised on the shape they actually receive.

const ghLog = (jobName: string, stepName: string, lines: ReadonlyArray<string>): string =>
  A.join(
    A.map(
      lines,
      (line, index) => `${jobName}\t${stepName}\t2026-08-04T12:00:${Str.padStart(2, "0")(`${index}`)}.1234567Z ${line}`
    ),
    "\n"
  );

const ts2589FlakeLog = ghLog("Check", "Run bun run check", [
  "##[group]Run bun run check",
  "@beep/box:build: error TS2589: Type instantiation is excessively deep and possibly infinite.",
  "Failed:    @beep/box#build",
  "##[error]Process completed with exit code 1.",
]);

const locatedTs2589Log = ghLog("Check", "Run bun run check", [
  "@beep/box:build: src/Box.ts(12,3): error TS2589: Type instantiation is excessively deep and possibly infinite.",
  "Failed:    @beep/box#build",
]);

const genuineTypeErrorLog = ghLog("Check", "Run bun run check", [
  "@beep/ui:check: src/Panel.tsx(3,5): error TS2322: Type 'string' is not assignable to type 'number'.",
  "Failed:    @beep/ui#check",
  "##[error]Process completed with exit code 1.",
]);

const suiteTimeoutLog = ghLog("Test Unit", "Run vitest", [
  "FAIL packages/ontology/use-cases/test/SchemaParity.test.ts",
  "Error: Test timed out in 30000ms.",
]);

const jobTimeoutLog = ghLog("Test Unit", "Complete job", [
  "##[error]The job running on runner ubuntu-latest has exceeded the maximum execution time of 60 minutes.",
]);

const cancelledSiblingLog = ghLog("Test Unit", "Run vitest", ["##[error]The operation was canceled."]);

// Mirrors main Build job 95216658480 (2026-08-16): the torn cross-package read
// that existed while tsc -b/tsgo -b subgraph builds could rewrite a sibling's
// dist. The single-project emit law removed every cross-package writer, so
// this signature must classify as needs-code-fix, not as a rerunnable flake.
const ts2306TornReadLog = ghLog("Build", "Run bun run beep ci lane build", [
  "##[error]../../foundation/modeling/schema/src/Cuid.ts(10,27): error TS2306: File '/opt/actions-runner/_work/beep-effect/beep-effect/packages/foundation/modeling/utils/src/DateTime.ts' is not a module.",
  "##[error]../../foundation/modeling/schema/src/Cuid.ts(187,19): error TS377030: This has unknown in the requirements channel and unknown in the error channel which is not recommended.",
  "##[error]command (/opt/actions-runner/_work/beep-effect/beep-effect/packages/ontology/config) /home/ec2-user/.bun/bin/bun run build exited (2)",
  "Failed:    @beep/ontology-config#build",
]);

// The per-job logs endpoint (`gh api --allow-escape-sequences
// repos/{owner}/{repo}/actions/jobs/<id>/logs`) serves the whole job: a BOM on
// the first line, `<timestamp> <line>` with no job/step prefix, colour escapes
// intact, and every step. The install step's retry chatter would read as a
// `ci-timeout` if the failing step were not isolated.
const endpointLog = (failingStepLines: ReadonlyArray<string>): string =>
  A.join(
    A.map(
      [
        "Current runner version: '2.330.0'",
        "##[group]Run bun install --frozen-lockfile",
        "bun install --frozen-lockfile",
        "##[endgroup]",
        "registry request timed out after 5 seconds, retrying",
        "##[group]Run bun run check",
        "bun run check",
        "##[endgroup]",
        ...failingStepLines,
        "##[error]Process completed with exit code 1.",
        "Post job cleanup.",
        "Cleaning up orphan processes",
      ],
      (line, index) =>
        `${index === 0 ? "\uFEFF" : ""}2026-10-01T12:00:${Str.padStart(2, "0")(`${index}`)}.1234567Z ${line}`
    ),
    "\n"
  );

const ts2589EndpointLog = endpointLog([
  "\u001B[31m@beep/box:build: error TS2589: Type instantiation is excessively deep and possibly infinite.\u001B[0m",
  "\u001B[1mFailed:    @beep/box#build\u001B[0m",
]);

const genuineEndpointLog = endpointLog([
  "\u001B[31m@beep/ui:check: src/Panel.tsx(3,5): error TS2322: Type 'string' is not assignable to type 'number'.\u001B[0m",
  "Failed:    @beep/ui#check",
]);

const ghRunInProgress = {
  exitCode: 1,
  output: "run 7 is still in progress; logs will be available when it is complete",
};

const failedJob = (
  databaseId: number,
  name: string,
  flakeClass: O.Option<YeetMonitorFlakeClass>,
  runCompleted = true
) => YeetMonitorFailedJob.make({ databaseId, name, flakeClass, runCompleted, automaticRerunSupported: true });

// `gh run view --json jobs` reports every step of a job, and a step that never
// reached a terminal state carries `conclusion: null`. These fixtures keep the
// nulls so the shape detectors see the record they actually receive.
const jobStep = (name: string, conclusion: string | null) => GithubJobStepRecord.make({ name, conclusion });

const jobRecord = (
  conclusion: string | null,
  steps: ReadonlyArray<GithubJobStepRecord>,
  name = "Test Unit",
  databaseId = 991
) => GithubJobRecord.make({ conclusion, databaseId, name, status: "completed", steps });

describe("yeet monitor flake fingerprints", () => {
  it("strips the job, step, timestamp, and workflow-command decoration from a log line", () => {
    expect(stripYeetMonitorLogDecoration("Check\tRun bun\t2026-08-04T12:00:00.1234567Z ##[error]boom")).toBe("boom");
  });

  it("recognizes the no-location TS2589 signature through GitHub log decoration", () => {
    assertSome(detectYeetMonitorFlakeClass(ts2589FlakeLog), "ts2589-no-location");
  });

  it("refuses a TS2589 that carries a file location", () => {
    // A located TS2589 is a real depth problem in a real file, not the
    // scheduling-dependent instantiation-count flake.
    assertNone(detectYeetMonitorFlakeClass(locatedTs2589Log));
  });

  it("refuses an ordinary type error", () => {
    assertNone(detectYeetMonitorFlakeClass(genuineTypeErrorLog));
  });

  it("recognizes both suite-level and job-level timeouts", () => {
    assertSome(detectYeetMonitorFlakeClass(suiteTimeoutLog), "ci-timeout");
    assertSome(detectYeetMonitorFlakeClass(jobTimeoutLog), "ci-timeout");
  });

  it("refuses a bare cancellation", () => {
    // A job cancelled because a sibling failed carries no timeout evidence;
    // classifying it would spend a rerun on a fail-fast side effect.
    assertNone(detectYeetMonitorFlakeClass(cancelledSiblingLog));
  });

  it("refuses a fixture a passing test printed, and keeps a timeout of the run itself", () => {
    const run = (printed: ReadonlyArray<string>, failure: string) =>
      ghLog("Test Unit", "Run vitest", [
        "\u001B[1m\u001B[46m RUN \u001B[49m\u001B[22m v5.1.0 /repo",
        "stderr | test/quality-tasks.test.ts > prints a fixture",
        ...printed,
        " ✓ test/quality-tasks.test.ts (421 tests) 58009ms",
        "⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯",
        " FAIL  test/index.test.ts > matches",
        failure,
        "   Duration  249.03s",
      ]);
    const depth = ["@beep/box:build: error TS2589: excessively deep", "Failed:    @beep/box#build"];
    assertNone(detectYeetMonitorFlakeClass(run(depth, "EffectIdiomsError: stale")));
    assertNone(detectYeetMonitorFlakeClass(run(["Test timed out in 5ms"], "EffectIdiomsError: stale")));
    assertSome(detectYeetMonitorFlakeClass(run([], "Error: Test timed out in 30000ms.")), "ci-timeout");
  });

  it("refuses a fixture a Turbo test task printed, and keeps a timeout of its run", () => {
    const inTask = (printed: string, failure: string) =>
      ghLog("Check", "Run bun run test", [
        ...A.map(
          [
            " RUN  v5.1.0 /repo",
            "stderr | test/quality-tasks.test.ts > prints a fixture",
            printed,
            " ✓ test/quality-tasks.test.ts (421 tests) 58009ms",
            "⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯",
            " FAIL  test/index.test.ts > matches",
            failure,
            "   Duration  249.03s",
          ],
          (line) => `@beep/box:test: ${line}`
        ),
        " Failed:    @beep/box#test",
      ]);
    assertNone(detectYeetMonitorFlakeClass(inTask("error TS2589: excessively deep", "EffectIdiomsError: stale")));
    assertNone(detectYeetMonitorFlakeClass(inTask("Test timed out in 5ms", "EffectIdiomsError: stale")));
    assertSome(detectYeetMonitorFlakeClass(inTask("ok", "Error: Test timed out in 30000ms.")), "ci-timeout");
  });

  it("keeps a failed test's timeout in a run cut short, which has no failure section to name it", () => {
    const reported = [
      " RUN  v5.1.0 /repo",
      " ❯ test/slow.test.ts (2 tests | 1 failed) 30012ms",
      "   × reads the whole ledger 30001ms",
      "     → Test timed out in 30000ms.",
      " ✓ test/quick.test.ts (1 test) 5ms",
    ];
    assertSome(classifyNormalizedLog(A.join(reported, "\n")), "ci-timeout");
    assertNone(classifyNormalizedLog(A.join([...reported, "   Duration  31.02s"], "\n")));
  });

  it("refuses the retired torn-read TS2306 signature", () => {
    // Retired with the single-project emit law: no build can tear a sibling's
    // dist anymore, so a TS2306 is a genuine defect and must not buy a rerun.
    assertNone(detectYeetMonitorFlakeClass(ts2306TornReadLog));
  });
});

describe("yeet monitor job-shape fingerprints", () => {
  it("recognizes a control-plane setup failure from the job record alone", () => {
    // "Set up job" is GitHub's implicit setup step. When it concludes failure,
    // action download info never resolved and zero repo commands ran, so a
    // rerun cannot paper over branch state.
    const job = jobRecord("failure", [jobStep("Set up job", "failure"), jobStep("Run bun run test", null)]);

    assertSome(detectGithubJobShapeClass(job), "setup-5xx");
  });

  it("recognizes the setup failure under the runner-setup step name too", () => {
    assertSome(detectGithubJobShapeClass(jobRecord("failure", [jobStep("Set up runner", "failure")])), "setup-5xx");
  });

  it("recognizes runner loss when the job failed and no step ever concluded", () => {
    const job = jobRecord("failure", [jobStep("Set up job", null), jobStep("Run bun run test", null)]);

    assertSome(detectGithubJobShapeClass(job), "runner-loss");
  });

  it("refuses runner loss when any step reached a conclusion", () => {
    // A job whose setup succeeded and whose lane then failed is an ordinary
    // red: the runner was present for the whole job.
    const job = jobRecord("failure", [jobStep("Set up job", "success"), jobStep("Run bun run test", "failure")]);

    assertNone(detectGithubJobShapeClass(job));
  });

  it("refuses a job with no steps rather than reading absent evidence as runner loss", () => {
    // An empty `steps` list is missing evidence, not evidence of absence.
    assertNone(detectGithubJobShapeClass(jobRecord("failure", [])));
  });

  it("refuses a cancelled job, whose steps are null for a reason that is not runner loss", () => {
    // Fail-fast cancellation leaves exactly the runner-loss step shape, so the
    // job-level conclusion is what separates them.
    const job = jobRecord("cancelled", [jobStep("Set up job", null), jobStep("Run bun run test", null)]);

    assertNone(detectGithubJobShapeClass(job));
  });

  it("refuses a job that has not concluded at all", () => {
    assertNone(detectGithubJobShapeClass(jobRecord(null, [jobStep("Set up job", null)])));
  });

  it("prefers the setup class when a failed setup step coexists with unconcluded steps", () => {
    // Both shapes are present; the setup step is the more specific evidence and
    // names the actual remedy in the operator line.
    const job = jobRecord("failure", [jobStep("Set up job", "failure"), jobStep("Complete job", null)]);

    assertSome(detectGithubJobShapeClass(job), "setup-5xx");
  });

  it("recognizes an install step that failed before any lane ran", () => {
    // Live instance: keytar's prebuild download timed out, node-gyp took over,
    // and the source build died on absent libsecret-1-dev headers. The trigger
    // is a network flake; the environment gap only converts it to red.
    const job = jobRecord("failure", [
      jobStep("Set up job", "success"),
      jobStep("Install dependencies", "failure"),
      jobStep("Run bun run codegen", null),
    ]);

    assertSome(detectGithubJobShapeClass(job), "install-failure");
  });

  it("still recognizes an install failure past GitHub's own cleanup steps", () => {
    // `Post <action>` unwinds and `Complete job` conclude success even on a job
    // that died at install, so treating them as "a later step ran" would refuse
    // every real install failure.
    const job = jobRecord("failure", [
      jobStep("Install dependencies", "failure"),
      jobStep("Run bun run codegen", "skipped"),
      jobStep("Post Set up job", "success"),
      jobStep("Complete job", "success"),
    ]);

    assertSome(detectGithubJobShapeClass(job), "install-failure");
  });

  it("refuses an install failure when a lane afterwards actually ran", () => {
    // If a lane concluded after the install step, the job got past install and
    // the red belongs to that lane, not to the installer.
    const job = jobRecord("failure", [
      jobStep("Install dependencies", "failure"),
      jobStep("Run bun run codegen", "failure"),
    ]);

    assertNone(detectGithubJobShapeClass(job));
  });

  it("prefers the setup class over the install class when setup is what failed", () => {
    // A setup failure leaves install null, so an unordered check would let the
    // vaguer class shadow the precise one.
    const job = jobRecord("failure", [jobStep("Set up job", "failure"), jobStep("Install dependencies", null)]);

    assertSome(detectGithubJobShapeClass(job), "setup-5xx");
  });

  it("carries every shape class into the rerun plan with its evidence", () => {
    const plan = planYeetMonitorReruns(emptyYeetMonitorRerunBudget, "abc123", [
      failedJob(991, "Test Unit", O.some("setup-5xx")),
      failedJob(992, "Check", O.some("runner-loss")),
      failedJob(993, "Codegen Drift", O.some("install-failure")),
    ]);
    const rendered = A.map(plan.decisions, renderYeetMonitorJobDecision);

    expect(A.map(plan.decisions, (decision) => decision.status)).toStrictEqual(["rerun", "rerun", "rerun"]);
    expect(rendered[0]).toContain("setup-5xx flake fingerprint matched");
    expect(rendered[1]).toContain("runner-loss flake fingerprint matched");
    expect(rendered[2]).toContain("install-failure flake fingerprint matched");
    // Shape classes carry the observed mechanism, because the class name alone
    // does not tell an operator whether to investigate or wait out the rerun.
    expect(rendered[2]).toContain("keytar prebuild download timeout");
    expect(githubJobShapeEvidence("runner-loss")).toContain("stopped reporting");
  });

  it("leaves a log fingerprint's operator line free of shape evidence", () => {
    const plan = planYeetMonitorReruns(emptyYeetMonitorRerunBudget, "abc123", [
      failedJob(991, "Check", O.some("ts2589-no-location")),
    ]);

    expect(renderYeetMonitorJobDecision(plan.decisions[0]!)).toBe(
      "[yeet] Check: ts2589-no-location flake fingerprint matched; owned by Rerun Runner Loss only if that workflow accepts the job; recovery is not verified; monitor is read-only"
    );
  });

  it("keeps every fingerprint the loop knows in one domain", () => {
    expect(YeetMonitorFlakeClass.literals).toStrictEqual([
      "ts2589-no-location",
      "ci-timeout",
      "setup-5xx",
      "runner-loss",
      "install-failure",
    ]);
    // Every shape class the shared detector can return must be a class the loop
    // can act on, or a match would decode into a domain that rejects it.
    expect(A.every(GithubJobShapeClass.literals, (option) => A.contains(YeetMonitorFlakeClass.literals, option))).toBe(
      true
    );
  });
});

describe("yeet monitor rerun budget", () => {
  it("approves the first rerun and refuses the second for the same job at the same SHA", () => {
    const job = failedJob(991, "Check", O.some("ts2589-no-location"));
    const first = planYeetMonitorReruns(emptyYeetMonitorRerunBudget, "abc123", [job]);
    const second = planYeetMonitorReruns(first.budget, "abc123", [job]);

    expect(first.decisions).toHaveLength(1);
    expect(first.decisions[0]?.status).toBe("rerun");
    expect(second.decisions[0]?.status).toBe("rerun-spent");
  });

  it("scopes the rerun command to the job so coexisting genuine reds are never re-executed", () => {
    const plan = planYeetMonitorReruns(emptyYeetMonitorRerunBudget, "abc123", [
      failedJob(991, "Check", O.some("ci-timeout")),
    ]);
    const decision = plan.decisions[0];

    expect(decision?.status).toBe("rerun");
    expect(decision?.status === "rerun" ? decision.command : "").toBe("gh run rerun --job 991");
    expect(decision?.status === "rerun" ? decision.command : "").not.toContain("--failed");
  });

  it("refuses the rerun's own attempt, which reports the same job under a new databaseId", () => {
    // `gh run rerun --job <id>` starts a new workflow-run attempt, and job
    // records are per-attempt: the same logical job comes back with a fresh
    // `databaseId` at the unchanged head SHA. Keyed on the id the budget would
    // miss here and approve reruns forever, so the key is the job name.
    const firstAttempt = failedJob(991, "Check", O.some("ts2589-no-location"));
    const secondAttempt = failedJob(1042, "Check", O.some("ts2589-no-location"));
    const first = planYeetMonitorReruns(emptyYeetMonitorRerunBudget, "abc123", [firstAttempt]);
    const second = planYeetMonitorReruns(first.budget, "abc123", [secondAttempt]);

    expect(first.decisions[0]?.status).toBe("rerun");
    expect(second.decisions[0]?.status).toBe("rerun-spent");
    // The refusal still names the id it saw, so the operator can find the job.
    expect(second.decisions[0]?.databaseId).toBe(1042);
    expect(HashSet.size(second.budget)).toBe(1);
  });

  it("keeps distinct job names on separate allowances across attempts", () => {
    // Name-keying must not over-collapse: a different red job at the same SHA
    // still gets its own single rerun even when its id happens to be adjacent.
    const first = planYeetMonitorReruns(emptyYeetMonitorRerunBudget, "abc123", [
      failedJob(991, "Check", O.some("ts2589-no-location")),
    ]);
    const second = planYeetMonitorReruns(first.budget, "abc123", [failedJob(1042, "Test Unit", O.some("ci-timeout"))]);

    expect(second.decisions[0]?.status).toBe("rerun");
    expect(HashSet.size(second.budget)).toBe(2);
  });

  it("spends one rerun per job rather than one per wave", () => {
    const plan = planYeetMonitorReruns(emptyYeetMonitorRerunBudget, "abc123", [
      failedJob(991, "Check", O.some("ts2589-no-location")),
      failedJob(992, "Test Unit", O.some("ci-timeout")),
    ]);

    expect(A.map(plan.decisions, (decision) => decision.status)).toStrictEqual(["rerun", "rerun"]);
  });

  it("grants a fresh allowance to the same job after a new head SHA lands", () => {
    const job = failedJob(991, "Check", O.some("ci-timeout"));
    const spent = planYeetMonitorReruns(emptyYeetMonitorRerunBudget, "abc123", [job]);
    const afterPush = planYeetMonitorReruns(spent.budget, "def456", [job]);

    expect(afterPush.decisions[0]?.status).toBe("rerun");
  });

  it("reports an unfingerprinted red as needing a code fix and never spends budget on it", () => {
    const job = failedJob(993, "Check", O.none());
    const first = planYeetMonitorReruns(emptyYeetMonitorRerunBudget, "abc123", [job]);
    const second = planYeetMonitorReruns(first.budget, "abc123", [job]);

    expect(first.decisions[0]?.status).toBe("needs-code-fix");
    expect(second.decisions[0]?.status).toBe("needs-code-fix");
    expect(first.budget).toStrictEqual(emptyYeetMonitorRerunBudget);
  });

  it("keys the budget on the SHA and job name while the command stays id-scoped", () => {
    // Idempotency key and execution target are deliberately different
    // identifiers: the name survives a rerun's new attempt, the id is the only
    // thing `gh run rerun --job` accepts.
    expect(yeetMonitorRerunKey("abc123", "Check")).toBe("abc123#Check");
    expect(yeetMonitorRerunKey("abc123", "Check")).not.toContain("991");
    expect(yeetMonitorRerunCommand(991)).toBe("gh run rerun --job 991");
  });
});

describe("awaiting-log classification", () => {
  it("reports a log-pending red as awaiting-log and spends nothing on it", () => {
    const pending = YeetMonitorFailedJob.make({ databaseId: 991, logPending: true, name: "Check" });
    const first = planYeetMonitorReruns(emptyYeetMonitorRerunBudget, "abc123", [pending]);

    expect(first.decisions[0]?.status).toBe("awaiting-log");
    expect(first.budget).toStrictEqual(emptyYeetMonitorRerunBudget);
    expect(renderYeetMonitorJobDecision(first.decisions[0]!)).toContain("log not available yet");

    // Once the log materializes and fingerprints, the job still has its full
    // allowance: awaiting-log asserted nothing and spent nothing.
    const classified = failedJob(991, "Check", O.some("ci-timeout"));
    const second = planYeetMonitorReruns(first.budget, "abc123", [classified]);
    expect(second.decisions[0]?.status).toBe("rerun");
  });

  it("defers a known flake until its parent run completes without spending the allowance", () => {
    const activeRunJob = failedJob(991, "Check", O.some("ts2589-no-location"), false);
    const deferred = planYeetMonitorReruns(emptyYeetMonitorRerunBudget, "abc123", [activeRunJob]);

    expect(deferred.decisions[0]?.status).toBe("awaiting-run");
    expect(deferred.budget).toStrictEqual(emptyYeetMonitorRerunBudget);
    expect(renderYeetMonitorJobDecision(deferred.decisions[0]!)).toContain("parent run is still active");

    const completedRunJob = failedJob(991, "Check", O.some("ts2589-no-location"));
    const completed = planYeetMonitorReruns(deferred.budget, "abc123", [completedRunJob]);
    expect(completed.decisions[0]?.status).toBe("rerun");
    expect(HashSet.size(completed.budget)).toBe(1);
  });
});

const monitorContext = RepoRunContext.make({
  base: "origin/main",
  branch: "feature/monitor",
  cwd: ".",
  head: "HEAD",
  originalArgv: [],
  packetDir: ".beep/yeet",
  repoRoot: ".",
  turbo: { graphHealthStatus: "ok", graphHealthWarnings: [], tasks: [] },
});

// A scripted gh answer as the spawner serves it: the output on stdout, under its exit code.
const served = (exitCode: number, output: string) => ({ stdout: output, exit: exitCode });

const spawnLines = (spawner: ScriptedSpawner) =>
  A.map(spawner.spawns, (spawn) => A.join([spawn.command, ...spawn.args], " "));

interface MonitorGhScript {
  readonly jobLog: { readonly exitCode: number; readonly output: string };
  readonly rerun?: { readonly exitCode: number; readonly output: string };
  readonly runJobs: string;
  readonly runList: string;
}

// Routes the merge loop's gh reads: `run list` for the branch, the REST job
// list of the one candidate run (`actions/runs/7/jobs`, which the kit reads as
// `gh run view 7 --json jobs` did), `--log-failed` for a red job's log (the
// per-job endpoint fallback never has one), and the REST job rerun
// (`actions/jobs/<id>/rerun`) for an executed rerun. Anything else — notably a
// job fetch for a run the selection should have excluded — exits 1 as an
// unexpected invocation.
const monitorSpawner = (script: MonitorGhScript) =>
  ScriptedSpawner.make((command, args) => {
    const line = A.join([command, ...args], " ");
    if (Str.includes("run list")(line)) {
      return served(0, script.runList);
    }
    if (Str.includes("--log-failed")(line)) {
      return served(script.jobLog.exitCode, script.jobLog.output);
    }
    if (Str.includes("actions/jobs/991/logs")(line)) {
      // The per-job endpoint answers like a log that has not materialized,
      // so a refused primary read keeps its pending/conservative reading.
      return served(1, "gh: Not Found (HTTP 404)");
    }
    if (Str.includes("actions/jobs/991/rerun")(line)) {
      const rerun = script.rerun ?? { exitCode: 0, output: "" };
      return served(rerun.exitCode, rerun.output);
    }
    if (Str.includes("actions/runs/7/jobs")(line)) {
      return served(0, script.runJobs);
    }
    return { exit: 1, stderr: `unexpected gh invocation: ${line}` };
  });

const runListJson = (
  runs: ReadonlyArray<{
    readonly conclusion: string | null;
    readonly databaseId: number;
    readonly headSha: string;
    readonly status: string;
  }>
) => encodeJson(A.map(runs, (run) => ({ ...run, name: "Check", event: "pull_request" })));

const runJobsJson = (
  jobs: ReadonlyArray<{
    readonly completed_at?: string;
    readonly conclusion: string | null;
    readonly databaseId: number;
    readonly name: string;
    readonly started?: boolean;
    readonly started_at?: string;
    readonly status: string;
  }>
) =>
  encodeJson({
    total_count: A.length(jobs),
    jobs: A.map(jobs, ({ databaseId, started = true, ...job }) => ({
      ...job,
      id: databaseId,
      steps: started
        ? [
            { name: "Set up job", status: "completed", conclusion: "success", number: 1 },
            { name: "Run lane", status: job.status, conclusion: job.conclusion, number: 2 },
          ]
        : [],
    })),
  });

const stampedLog = (lines: ReadonlyArray<string>): string =>
  A.join(
    A.map(lines, (line, index) => `2026-10-01T12:00:${Str.padStart(2, "0")(`${index}`)}.1234567Z ${line}`),
    "\n"
  );

// An `::error::` annotation in a step that passed, then the step that failed
// the job: the cut must follow the exit-code marker, not the first `##[error]`.
const annotatedThenTimedOutLog = stampedLog([
  "##[group]Run bun run lint",
  "##[error]src/Box.ts: prefer HashMap",
  "lint finished with annotations",
  "##[group]Run bun run test",
  "Error: Test timed out in 30000ms.",
  "##[error]Process completed with exit code 1.",
  "Post job cleanup.",
]);

// A `uses:` step failing on its own message, after a run step whose retry
// chatter would read as a `ci-timeout` if it leaked into the region.
const actionStepFailureLog = stampedLog([
  "##[group]Run bun install --frozen-lockfile",
  "registry request timed out after 5 seconds, retrying",
  "##[group]Run actions/cache/restore@v4",
  "##[error]Cache service responded with 503",
  "##[start-action display=Save cache;id=__self.cache]",
]);

describe("isolateYeetMonitorJobLogFailure", () => {
  it("cuts the failing step out of a whole-job log and strips escapes, timestamps and markers", () => {
    assertSome(
      isolateYeetMonitorJobLogFailure(ts2589EndpointLog),
      A.join(
        [
          "Run bun run check",
          "bun run check",
          "",
          "@beep/box:build: error TS2589: Type instantiation is excessively deep and possibly infinite.",
          "Failed:    @beep/box#build",
          "Process completed with exit code 1.",
        ],
        "\n"
      )
    );
  });

  it("keys the cut on the job-failing exit code, not an earlier annotation", () => {
    assertSome(
      isolateYeetMonitorJobLogFailure(annotatedThenTimedOutLog),
      "Run bun run test\nError: Test timed out in 30000ms.\nProcess completed with exit code 1."
    );
  });

  it("bounds a failing action step between its own header and the next step marker", () => {
    assertSome(
      isolateYeetMonitorJobLogFailure(actionStepFailureLog),
      "Run actions/cache/restore@v4\nCache service responded with 503"
    );
  });

  it("runs to the end of the log when no step follows the failing one", () => {
    assertSome(
      isolateYeetMonitorJobLogFailure(stampedLog(["##[group]Run bun test", "##[error]boom", "tail"])),
      "Run bun test\nboom\ntail"
    );
  });

  it("cannot classify a log without any error marker", () => {
    assertNone(
      isolateYeetMonitorJobLogFailure(
        "\uFEFF2026-10-01T12:00:00.1Z \u001B[33mwarn\u001B[0m\n2026-10-01T12:00:01.1Z done"
      )
    );
  });

  it("cannot classify a failure that no step boundary precedes", () => {
    assertNone(
      isolateYeetMonitorJobLogFailure(
        stampedLog(["request timed out after 5 seconds", "##[error]The job was not acquired by Runner"])
      )
    );
  });
});

// The mid-run selection: an in-progress run's completed red job is collected
// and classified while its sibling still runs; a green completed run and an
// old-head run are never even fetched (the spawner dies on `run view 8/9`).
it.layer(BunCrypto.layer)("collectYeetMonitorFailedJobs", (it) => {
  const midRunList = runListJson([
    { conclusion: null, databaseId: 7, headSha: "abc123", status: "in_progress" },
    { conclusion: "success", databaseId: 8, headSha: "abc123", status: "completed" },
    { conclusion: null, databaseId: 9, headSha: "old999", status: "in_progress" },
  ]);
  const midRunJobs = runJobsJson([
    { conclusion: "failure", databaseId: 991, name: "Check", status: "completed" },
    { conclusion: null, databaseId: 992, name: "Test Unit", status: "in_progress" },
  ]);

  it.effect("classifies a completed red job inside an in-progress run as log-pending when its log is not up yet", () =>
    Effect.gen(function* () {
      const jobs = yield* collectYeetMonitorFailedJobs(monitorContext, "abc123");

      expect(A.map(jobs, (job) => [job.name, job.logPending])).toStrictEqual([["Check", true]]);
      const plan = planYeetMonitorReruns(emptyYeetMonitorRerunBudget, "abc123", jobs);
      expect(plan.decisions[0]?.status).toBe("awaiting-log");
    }).pipe(
      provideLegacyGh,
      provideSpawner(
        monitorSpawner({
          jobLog: { exitCode: 1, output: "job 991 log not found" },
          runJobs: midRunJobs,
          runList: midRunList,
        })
      )
    )
  );

  const killedJob = {
    completed_at: "2026-12-24T12:07:01Z",
    conclusion: "cancelled",
    databaseId: 991,
    name: "Repo Sanity",
    started_at: "2026-12-24T12:00:00Z",
    status: "completed",
  };
  const stoppedJob = { ...killedJob, completed_at: "2026-12-24T12:02:22Z", databaseId: 993, name: "Fallow" };
  const failedJob = { ...stoppedJob, conclusion: "failure", databaseId: 994, name: "Check" };
  const waitingJob = { ...killedJob, databaseId: 992, name: "Lint", started: false };
  const cancelledRun = { conclusion: "cancelled", databaseId: 7, headSha: "abc123", status: "completed" };
  const replacement = { conclusion: "success", databaseId: 8, headSha: "abc123", status: "completed" };

  it.effect.each([
    {
      title: "reports the job of a cancelled run that a kill limit ended",
      jobs: [killedJob],
      names: ["Repo Sanity"],
      runs: [cancelledRun],
    },
    {
      title: "leaves out a job of a cancelled run that was stopped in its third minute",
      jobs: [killedJob, stoppedJob],
      names: ["Repo Sanity"],
      runs: [cancelledRun],
    },
    {
      title: "reports a killed and a failed job of a cancelled run beside one that never got a runner",
      jobs: [killedJob, waitingJob, failedJob],
      names: ["Repo Sanity", "Check"],
      runs: [cancelledRun],
    },
    {
      title: "reports no job of a run that was stopped by hand before any limit",
      jobs: [stoppedJob, waitingJob],
      names: [],
      runs: [cancelledRun],
    },
    {
      title: "ignores a cancelled run that a newer one replaced",
      jobs: [killedJob],
      names: [],
      runs: [replacement, cancelledRun],
    },
    {
      title: "reports only the killed and the failed job of a run that is still being cancelled",
      jobs: [killedJob, stoppedJob, waitingJob, failedJob],
      names: ["Repo Sanity", "Check"],
      runs: [{ ...cancelledRun, conclusion: null, status: "in_progress" }],
    },
    {
      title: "reports every cancelled job of a run that failed",
      jobs: [stoppedJob, failedJob],
      names: ["Fallow", "Check"],
      runs: [{ ...cancelledRun, conclusion: "failure" }],
    },
  ])("$title", ({ jobs, names, runs }) =>
    Effect.gen(function* () {
      const found = yield* collectYeetMonitorFailedJobs(monitorContext, "abc123");

      expect(A.map(found, (job) => job.name)).toStrictEqual(names);
    }).pipe(
      provideLegacyGh,
      provideSpawner(
        monitorSpawner({
          jobLog: { exitCode: 0, output: genuineTypeErrorLog },
          runJobs: runJobsJson(jobs),
          runList: runListJson(runs),
        })
      )
    )
  );

  it.effect("classifies from the log once it materializes, still mid-run", () =>
    Effect.gen(function* () {
      const jobs = yield* collectYeetMonitorFailedJobs(monitorContext, "abc123");

      expect(A.map(jobs, (job) => [job.name, job.logPending, O.getOrNull(job.flakeClass)])).toStrictEqual([
        ["Check", false, null],
      ]);
      const plan = planYeetMonitorReruns(emptyYeetMonitorRerunBudget, "abc123", jobs);
      expect(plan.decisions[0]?.status).toBe("needs-code-fix");
    }).pipe(
      provideLegacyGh,
      provideSpawner(
        monitorSpawner({
          jobLog: { exitCode: 0, output: genuineTypeErrorLog },
          runJobs: midRunJobs,
          runList: midRunList,
        })
      )
    )
  );

  it.effect("defers a materialized flake until the in-progress parent run completes", () =>
    Effect.gen(function* () {
      const jobs = yield* collectYeetMonitorFailedJobs(monitorContext, "abc123");

      expect(A.map(jobs, (job) => [job.name, job.runCompleted, O.getOrNull(job.flakeClass)])).toStrictEqual([
        ["Check", false, "ts2589-no-location"],
      ]);
      const plan = planYeetMonitorReruns(emptyYeetMonitorRerunBudget, "abc123", jobs);
      expect(plan.decisions[0]?.status).toBe("awaiting-run");
      expect(plan.budget).toStrictEqual(emptyYeetMonitorRerunBudget);
    }).pipe(
      provideLegacyGh,
      provideSpawner(
        monitorSpawner({
          jobLog: { exitCode: 0, output: ts2589FlakeLog },
          runJobs: midRunJobs,
          runList: midRunList,
        })
      )
    )
  );

  it.effect("keeps the conservative reading for an unreadable log once the run has concluded", () =>
    Effect.gen(function* () {
      const jobs = yield* collectYeetMonitorFailedJobs(monitorContext, "abc123");

      expect(A.map(jobs, (job) => [job.name, job.logPending])).toStrictEqual([["Check", false]]);
      const plan = planYeetMonitorReruns(emptyYeetMonitorRerunBudget, "abc123", jobs);
      expect(plan.decisions[0]?.status).toBe("needs-code-fix");
    }).pipe(
      provideLegacyGh,
      provideSpawner(
        monitorSpawner({
          jobLog: { exitCode: 1, output: "gh: log expired" },
          runJobs: runJobsJson([{ conclusion: "failure", databaseId: 991, name: "Check", status: "completed" }]),
          runList: runListJson([{ conclusion: "failure", databaseId: 7, headSha: "abc123", status: "completed" }]),
        })
      )
    )
  );
});

const truncatedPrimary = {
  exitCode: 0,
  output: ghLog("Check", "Run bun run check", [Str.repeat(600 * 1024)("x"), "Error: Test timed out in 30000ms."]),
};

const typeErrorThenTimedOutLog = stampedLog([
  "##[group]Run bun run check",
  "@beep/ui:check: src/Panel.tsx(3,5): error TS2322: Type 'string' is not assignable to type 'number'.",
  "##[error]Process completed with exit code 2.",
  "##[group]Run bun run test",
  "Error: Test timed out in 30000ms.",
  "##[error]Process completed with exit code 1.",
  "Post job cleanup.",
]);

type ScriptedGhAnswer = { readonly exitCode: number; readonly output: string } | "spawn-fails";

interface JobLogFallbackScenario {
  readonly endpoint: ScriptedGhAnswer | "unreachable";
  readonly name: string;
  readonly primary: ScriptedGhAnswer;
}

// One red job per fallback scenario inside one in-progress run, keyed by job
// id, so the whole primary-then-endpoint matrix shares a single spawner layer.
// "unreachable" exits 1 if the endpoint is asked after a primary success, and
// the test asserts no such read was spawned.
// Listed in id order, which is the order the run reports its jobs in.
const jobLogFallbackScenarioList: ReadonlyArray<readonly [number, JobLogFallbackScenario]> = [
  [981, { name: "Mid-run TS2589", primary: ghRunInProgress, endpoint: { exitCode: 0, output: ts2589EndpointLog } }],
  [982, { name: "Mid-run genuine", primary: ghRunInProgress, endpoint: { exitCode: 0, output: genuineEndpointLog } }],
  [
    983,
    {
      name: "Mid-run oversized",
      primary: ghRunInProgress,
      endpoint: {
        exitCode: 0,
        output: endpointLog([Str.repeat(600 * 1024)("x"), "Error: Test timed out in 30000ms."]),
      },
    },
  ],
  [
    984,
    {
      name: "Mid-run escape refusal",
      primary: ghRunInProgress,
      endpoint: {
        exitCode: 1,
        output: "the response contains terminal escape sequences; pass --allow-escape-sequences to output it anyway",
      },
    },
  ],
  [985, { name: "Mid-run no gh", primary: "spawn-fails", endpoint: "spawn-fails" }],
  [986, { name: "Primary read", primary: { exitCode: 0, output: genuineTypeErrorLog }, endpoint: "unreachable" }],
  [
    987,
    {
      name: "Primary read quoting gh",
      primary: {
        exitCode: 0,
        output: ghLog("Test Unit", "Run vitest", [
          "fixture: run 12 is still in progress; logs will be available when it is complete",
          "Error: Test timed out in 30000ms.",
          "##[error]Process completed with exit code 1.",
        ]),
      },
      endpoint: "unreachable",
    },
  ],
  [
    988,
    {
      name: "Mid-run annotated",
      primary: ghRunInProgress,
      endpoint: { exitCode: 0, output: annotatedThenTimedOutLog },
    },
  ],
  [
    989,
    { name: "Mid-run action step", primary: ghRunInProgress, endpoint: { exitCode: 0, output: actionStepFailureLog } },
  ],
  [
    990,
    {
      name: "Mid-run unbounded",
      primary: ghRunInProgress,
      endpoint: { exitCode: 0, output: stampedLog(["timed out after 5 seconds", "##[error]boom"]) },
    },
  ],
  [
    991,
    {
      name: "Truncated primary",
      primary: truncatedPrimary,
      endpoint: { exitCode: 0, output: annotatedThenTimedOutLog },
    },
  ],
  [
    992,
    {
      name: "Truncated primary, two failed steps",
      primary: truncatedPrimary,
      endpoint: { exitCode: 0, output: typeErrorThenTimedOutLog },
    },
  ],
  [
    993,
    {
      name: "Unsliced primary, two failed steps",
      primary: { exitCode: 0, output: ghLog("Check", "UNKNOWN STEP", ["Error: Test timed out in 30000ms."]) },
      endpoint: { exitCode: 0, output: typeErrorThenTimedOutLog },
    },
  ],
  [
    994,
    {
      name: "Primary step cut before its error",
      primary: {
        exitCode: 0,
        output: A.join(
          [
            ghLog("Test Unit", "Run vitest", ["[ci] bunx turbo run test --dry-run=json"]),
            ghLog("Test Unit", "Upload evidence", ["##[error]No files were found with the provided path"]),
          ],
          "\n"
        ),
      },
      endpoint: { exitCode: 0, output: annotatedThenTimedOutLog },
    },
  ],
  [
    995,
    {
      name: "Container action without an error line",
      primary: { exitCode: 0, output: ghLog("Scan", "Run scan", ["timed out after 5 seconds"]) },
      endpoint: { exitCode: 0, output: stampedLog(["##[group]Run scan", "timed out after 5 seconds"]) },
    },
  ],
];

const jobLogFallbackScenarios = HashMap.fromIterable(jobLogFallbackScenarioList);

const scriptedGhAnswer = (answer: ScriptedGhAnswer): ScriptResult.Encoded =>
  answer === "spawn-fails"
    ? PlatformError.systemError({
        _tag: "NotFound",
        module: "ChildProcess",
        method: "spawn",
        description: "gh is not installed",
      })
    : served(answer.exitCode, answer.output);

const JOB_LOG_REQUEST_PATTERN = /(?:--job |actions\/jobs\/)(\d+)/u;

const scenarioOf = (line: string) =>
  pipe(
    O.fromNullishOr(JOB_LOG_REQUEST_PATTERN.exec(line)?.[1]),
    O.flatMap((id) => HashMap.get(jobLogFallbackScenarios, Number(id)))
  );

// An endpoint read for a job whose primary read sufficed.
const readsUnreachableEndpoint = (line: string) =>
  !Str.includes("--log-failed")(line) && O.exists(scenarioOf(line), (scenario) => scenario.endpoint === "unreachable");

const jobLogFallbackSpawner = ScriptedSpawner.make((command, args) => {
  const line = A.join([command, ...args], " ");
  if (Str.includes("run list")(line)) {
    return served(0, runListJson([{ conclusion: null, databaseId: 7, headSha: "abc123", status: "in_progress" }]));
  }
  if (Str.includes("actions/runs/7/jobs")(line)) {
    return served(
      0,
      runJobsJson(
        A.map(jobLogFallbackScenarioList, ([databaseId, scenario]) => ({
          conclusion: "failure",
          databaseId,
          name: scenario.name,
          status: "completed",
        }))
      )
    );
  }
  const scenario = scenarioOf(line);
  if (O.isNone(scenario)) {
    return { exit: 1, stderr: `unexpected gh invocation: ${line}` };
  }
  if (Str.includes("--log-failed")(line)) {
    return scriptedGhAnswer(scenario.value.primary);
  }
  return scenario.value.endpoint === "unreachable"
    ? { exit: 1, stderr: `the primary log read should have sufficed: ${line}` }
    : scriptedGhAnswer(scenario.value.endpoint);
});

const jobLogFallbackSpawnerLayer = Layer.mergeAll(BunCrypto.layer, jobLogFallbackSpawner.layer);

// `gh run view --log-failed` refuses while the parent run is in progress, so
// each red job's classification must come from the per-job endpoint instead.
it.layer(jobLogFallbackSpawnerLayer, { timeout: "30 seconds" })("per-job log endpoint fallback", (it) => {
  it.effect("classifies mid-run red jobs through the endpoint and keeps a primary success unchanged", () =>
    Effect.gen(function* () {
      const jobs = yield* collectYeetMonitorFailedJobs(monitorContext, "abc123");

      assertSome(jobs[0]!.flakeClass, "ts2589-no-location");
      assertNone(jobs[1]!.flakeClass);
      deepStrictEqual(
        A.map(jobs, (job) => [job.databaseId, O.getOrNull(job.flakeClass), job.logPending]),
        [
          [981, "ts2589-no-location", false],
          [982, null, false],
          [983, null, false],
          [984, null, true],
          [985, null, true],
          [986, null, false],
          [987, "ci-timeout", false],
          [988, "ci-timeout", false],
          [989, null, false],
          [990, null, true],
          [991, "ci-timeout", false],
          [992, null, false],
          [993, null, false],
          [994, "ci-timeout", false],
          [995, "ci-timeout", false],
        ]
      );
      const plan = planYeetMonitorReruns(emptyYeetMonitorRerunBudget, "abc123", jobs);
      deepStrictEqual(
        A.map(plan.decisions, (decision) => decision.status),
        [
          "awaiting-run",
          "needs-code-fix",
          "needs-code-fix",
          "awaiting-log",
          "awaiting-log",
          "needs-code-fix",
          "awaiting-run",
          "awaiting-run",
          "needs-code-fix",
          "awaiting-log",
          "awaiting-run",
          "needs-code-fix",
          "needs-code-fix",
          "awaiting-run",
          "awaiting-run",
        ]
      );
      expect(A.filter(spawnLines(jobLogFallbackSpawner), readsUnreachableEndpoint)).toStrictEqual([]);
    }).pipe(provideLegacyGh)
  );
});

describe("applyYeetMonitorJobDecision", () => {
  const rerunDecision = () => {
    const plan = planYeetMonitorReruns(emptyYeetMonitorRerunBudget, "abc123", [
      failedJob(991, "Check", O.some("ci-timeout")),
    ]);
    return plan.decisions[0]!;
  };
  const spawner = (rerunExitCode: number) =>
    monitorSpawner({
      jobLog: { exitCode: 1, output: "" },
      rerun: { exitCode: rerunExitCode, output: rerunExitCode === 0 ? "" : "run 7 cannot be rerun" },
      runJobs: runJobsJson([]),
      runList: runListJson([]),
    });

  it.layer(BunCrypto.layer)((it) => {
    it.effect("reports CI ownership without requiring a GitHub client", () =>
      Effect.gen(function* () {
        const result = yield* applyYeetMonitorJobDecision(rerunDecision());

        expect(result).toBeUndefined();
        const result1 = yield* TestConsole.logLines;
        const lines = A.map(result1, String);
        expect(A.some(lines, (line) => Str.includes("owned by Rerun Runner Loss")(line))).toBe(true);
        expect(A.some(lines, (line) => Str.includes("monitor is read-only")(line))).toBe(true);
      }).pipe(provideLegacyGh, provideSpawner(spawner(1)))
    );
  });

  it.layer(BunCrypto.layer)((it) => {
    it.effect("completes without a refund when the rerun is accepted", () =>
      Effect.gen(function* () {
        const result = yield* applyYeetMonitorJobDecision(rerunDecision());

        expect(result).toBeUndefined();
      }).pipe(provideLegacyGh, provideSpawner(spawner(0)))
    );
  });

  it.layer(BunCrypto.layer)((it) => {
    it.effect("prints an awaiting-log decision without executing anything", () => {
      const spawner = monitorSpawner({
        jobLog: { exitCode: 1, output: "" },
        rerun: { exitCode: 1, output: "run 7 cannot be rerun" },
        runJobs: runJobsJson([]),
        runList: runListJson([]),
      });
      return Effect.gen(function* () {
        const plan = planYeetMonitorReruns(emptyYeetMonitorRerunBudget, "abc123", [
          YeetMonitorFailedJob.make({ databaseId: 991, logPending: true, name: "Check" }),
        ]);
        const result = yield* applyYeetMonitorJobDecision(plan.decisions[0]!);

        expect(result).toBeUndefined();
        const result2 = yield* TestConsole.logLines;
        const lines = A.map(result2, String);
        expect(A.some(lines, (line) => Str.includes("reclassifying next poll")(line))).toBe(true);
        expect(spawner.spawns).toEqual([]);
      }).pipe(provideLegacyGh, provideSpawner(spawner));
    });
  });
});

describe("yeet monitor loop control", () => {
  it("reads the terminal state out of a gh pr view state string", () => {
    assertSome(yeetMonitorTerminalState(O.some("MERGED")), "merged");
    assertSome(yeetMonitorTerminalState(O.some("closed")), "closed");
    O.some("OPEN").pipe(yeetMonitorTerminalState, assertNone);
    O.none().pipe(yeetMonitorTerminalState, assertNone);
  });

  it("renders each decision so the operator sees the classification, not a bare exit", () => {
    const plan = planYeetMonitorReruns(emptyYeetMonitorRerunBudget, "abc123", [
      failedJob(991, "Check", O.some("ts2589-no-location")),
      failedJob(993, "Coverage", O.none()),
    ]);
    const rendered = A.map(plan.decisions, renderYeetMonitorJobDecision);

    expect(rendered[0]).toContain("ts2589-no-location flake fingerprint matched");
    expect(rendered[0]).toContain("owned by Rerun Runner Loss");
    expect(rendered[1]).toContain("needs code fix");
  });
});

it.effect("reports every admitted flake without a GitHub client or process spawner", () =>
  Effect.gen(function* () {
    const jobs = A.map(YeetMonitorFlakeClass.literals, (flakeClass, index) =>
      failedJob(index + 1, flakeClass, O.some(flakeClass))
    );
    const plan = planYeetMonitorReruns(emptyYeetMonitorRerunBudget, "abc123", jobs);
    yield* Effect.forEach(plan.decisions, applyYeetMonitorJobDecision, { concurrency: 1 });
    const logged = yield* TestConsole.logLines;
    const lines = A.map(logged, String);
    expect(A.filter(lines, Str.includes("owned by Rerun Runner Loss"))).toHaveLength(5);
  })
);

it("reports manual attention for a matching flake without a supported workflow/event", () => {
  const job = YeetMonitorFailedJob.make({
    databaseId: 1,
    name: "Production deploy",
    flakeClass: O.some("ci-timeout"),
    automaticRerunSupported: false,
  });
  const plan = planYeetMonitorReruns(emptyYeetMonitorRerunBudget, "abc123", [job]);
  expect(A.map(plan.decisions, renderYeetMonitorJobDecision)).toEqual([
    "[yeet] Production deploy: ci-timeout matched; workflow/event/job conclusion has no automatic recovery owner; manual attention required",
  ]);
  const repeated = planYeetMonitorReruns(plan.budget, "abc123", [job]);
  expect(A.map(repeated.decisions, renderYeetMonitorJobDecision)).toEqual(
    A.map(plan.decisions, renderYeetMonitorJobDecision)
  );
});

it.layer(BunCrypto.layer)((layerIt) => {
  layerIt.effect("collects all five flake classes and reports a whole monitor cycle without rerun writes", () => {
    const records = [
      jobRecord("failure", [jobStep("Set up job", "failure")], "Setup", 1001),
      jobRecord("failure", [jobStep("Set up job", null)], "Runner", 1002),
      jobRecord(
        "failure",
        [jobStep("Install dependencies", "failure"), jobStep("Run lane", "skipped")],
        "Install",
        1003
      ),
      jobRecord("failure", [jobStep("Run lane", "failure")], "Compiler", 1004),
      jobRecord("failure", [jobStep("Run lane", "failure")], "Timeout", 1005),
    ];
    const spawner = ScriptedSpawner.make((command, args) => {
      const line = A.join([command, ...args], " ");
      if (Str.includes("run list")(line)) {
        return served(
          0,
          runListJson([{ conclusion: "failure", databaseId: 7, headSha: "abc123", status: "completed" }])
        );
      }
      if (Str.includes("actions/runs/7/jobs")(line)) {
        return served(
          0,
          encodeJson({
            total_count: 5,
            jobs: A.map(records, ({ databaseId, ...job }) => ({ ...job, id: databaseId })),
          })
        );
      }
      if (Str.includes("--job 1004 --log-failed")(line)) {
        return served(0, ts2589FlakeLog);
      }
      if (Str.includes("--job 1005 --log-failed")(line)) {
        return served(0, "Test timed out in 5000ms");
      }
      return { exit: 1, stderr: `unexpected read or write: ${line}` };
    });
    return Effect.gen(function* () {
      const jobs = yield* collectYeetMonitorFailedJobs(monitorContext, "abc123");
      expect(jobs).toHaveLength(5);
      const expected = ["setup-5xx", "runner-loss", "install-failure", "ts2589-no-location", "ci-timeout"];
      for (const [job, flakeClass] of A.zip(jobs, expected)) {
        assertSome(job.flakeClass, flakeClass);
      }
      const plan = planYeetMonitorReruns(emptyYeetMonitorRerunBudget, "abc123", jobs);
      yield* Effect.forEach(plan.decisions, applyYeetMonitorJobDecision, { concurrency: 1 });
      expect(A.some(spawnLines(spawner), Str.includes("/rerun"))).toBe(false);
      expect(A.some(spawnLines(spawner), Str.includes("run rerun"))).toBe(false);
      const lines = yield* TestConsole.logLines;
      expect(A.filter(A.map(lines, String), Str.includes("owned by Rerun Runner Loss"))).toHaveLength(5);
    }).pipe(provideLegacyGh, provideSpawner(spawner));
  });
});

it.layer(BunCrypto.layer)((layerIt) => {
  for (const conclusion of ["timed_out", "cancelled"]) {
    layerIt.effect(`a ${conclusion} job cannot claim failure-only CI recovery ownership`, () => {
      const spawner = monitorSpawner({
        jobLog: { exitCode: 0, output: "Test timed out in 5000ms" },
        runList: runListJson([{ conclusion: "failure", databaseId: 7, headSha: "abc123", status: "completed" }]),
        runJobs: runJobsJson([{ conclusion, databaseId: 991, name: "Check", status: "completed" }]),
      });
      return Effect.gen(function* () {
        const jobs = yield* collectYeetMonitorFailedJobs(monitorContext, "abc123");
        expect(jobs).toHaveLength(1);
        expect(A.map(jobs, (job) => job.automaticRerunSupported)).toEqual([false]);
        const plan = planYeetMonitorReruns(emptyYeetMonitorRerunBudget, "abc123", jobs);
        expect(A.map(plan.decisions, renderYeetMonitorJobDecision)).toEqual([
          "[yeet] Check: ci-timeout matched; workflow/event/job conclusion has no automatic recovery owner; manual attention required",
        ]);
      }).pipe(provideLegacyGh, provideSpawner(spawner));
    });
  }
});
