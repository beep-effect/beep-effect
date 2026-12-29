import {
  detectGithubJobShapeClass,
  GithubJobRecord,
  GithubJobStepRecord,
  isolateYeetMonitorJobLogFailure,
} from "@beep/repo-cli/test/SharedInternals";
import { describe, it } from "@effect/vitest";
import { assertNone, assertSome } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Str from "effect/String";

const jobStep = (name: string, conclusion: string | null) => GithubJobStepRecord.make({ name, conclusion });

const jobRecord = (
  conclusion: string | null,
  steps: ReadonlyArray<GithubJobStepRecord>,
  name = "Test Unit",
  databaseId = 991
) => GithubJobRecord.make({ conclusion, databaseId, name, status: "completed", steps });

describe("GitHub job shapes", () => {
  it("recognizes a control-plane setup failure from the job record alone", () => {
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
    const job = jobRecord("failure", [jobStep("Set up job", "success"), jobStep("Run bun run test", "failure")]);

    assertNone(detectGithubJobShapeClass(job));
  });

  it("refuses a job with no steps rather than reading absent evidence as runner loss", () => {
    assertNone(detectGithubJobShapeClass(jobRecord("failure", [])));
  });

  it("refuses a cancelled job, whose steps are null for a reason that is not runner loss", () => {
    const job = jobRecord("cancelled", [jobStep("Set up job", null), jobStep("Run bun run test", null)]);

    assertNone(detectGithubJobShapeClass(job));
  });

  it("refuses a job that has not concluded at all", () => {
    assertNone(detectGithubJobShapeClass(jobRecord(null, [jobStep("Set up job", null)])));
  });

  it("prefers the setup class when a failed setup step coexists with unconcluded steps", () => {
    const job = jobRecord("failure", [jobStep("Set up job", "failure"), jobStep("Complete job", null)]);

    assertSome(detectGithubJobShapeClass(job), "setup-5xx");
  });

  it("recognizes an install step that failed before any lane ran", () => {
    const job = jobRecord("failure", [
      jobStep("Set up job", "success"),
      jobStep("Install dependencies", "failure"),
      jobStep("Run bun run codegen", null),
    ]);

    assertSome(detectGithubJobShapeClass(job), "install-failure");
  });

  it("still recognizes an install failure past GitHub's own cleanup steps", () => {
    const job = jobRecord("failure", [
      jobStep("Install dependencies", "failure"),
      jobStep("Run bun run codegen", "skipped"),
      jobStep("Post Set up job", "success"),
      jobStep("Complete job", "success"),
    ]);

    assertSome(detectGithubJobShapeClass(job), "install-failure");
  });

  it("refuses an install failure when a lane afterwards actually ran", () => {
    const job = jobRecord("failure", [
      jobStep("Install dependencies", "failure"),
      jobStep("Run bun run codegen", "failure"),
    ]);

    assertNone(detectGithubJobShapeClass(job));
  });

  it("prefers the setup class over the install class when setup is what failed", () => {
    const job = jobRecord("failure", [jobStep("Set up job", "failure"), jobStep("Install dependencies", null)]);

    assertSome(detectGithubJobShapeClass(job), "setup-5xx");
  });
});
const stampedLog = (lines: ReadonlyArray<string>): string =>
  A.join(
    A.map(lines, (line, index) => `2026-10-01T12:00:${Str.padStart(2, "0")(`${index}`)}.1234567Z ${line}`),
    "\n"
  );

const annotatedThenTimedOutLog = stampedLog([
  "##[group]Run bun run lint",
  "##[error]src/Box.ts: prefer HashMap",
  "lint finished with annotations",
  "##[group]Run bun run test",
  "Error: Test timed out in 30000ms.",
  "##[error]Process completed with exit code 1.",
  "Post job cleanup.",
]);

const actionStepFailureLog = stampedLog([
  "##[group]Run bun install --frozen-lockfile",
  "registry request timed out after 5 seconds, retrying",
  "##[group]Run actions/cache/restore@v4",
  "##[error]Cache service responded with 503",
  "##[start-action display=Save cache;id=__self.cache]",
]);

describe("isolateYeetMonitorJobLogFailure", () => {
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
