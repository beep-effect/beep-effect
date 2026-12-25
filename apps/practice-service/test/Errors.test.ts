/**
 * Exit code proofs of the command failures. Every value is synthetic.
 */
import { DocketIntakeError, DocketModelAccessError } from "@beep/law-practice-use-cases/DocketIntake";
import { describe, expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Runtime from "effect/Runtime";
import { PracticeServiceCommandError, practiceServiceExitCode } from "@/Errors";

describe("@beep/practice-service command failures", () => {
  it("exits 1 when a command failed, 2 when it was refused, 3 when Graph throttled and 4 when serve has stopped", () => {
    const failures = [
      PracticeServiceCommandError.failed("no run latest in the journal"),
      PracticeServiceCommandError.refused("undo writes; pass --yes"),
      PracticeServiceCommandError.fromIntake(DocketIntakeError.make({ cause: "throttled", stage: "calendar" })),
      PracticeServiceCommandError.fromIntake(DocketIntakeError.make({ cause: "transport", stage: "mailbox" })),
      PracticeServiceCommandError.fromModelAccess(
        DocketModelAccessError.make({ cause: "model:AuthenticationError", problem: "rejected" })
      ),
      PracticeServiceCommandError.stopped("every loop has stopped"),
    ];

    expect(A.map(failures, (failure) => [failure.kind, failure[Runtime.errorExitCode]])).toStrictEqual([
      ["failed", 1],
      ["refused", 2],
      ["throttled", 3],
      ["failed", 1],
      ["failed", 1],
      ["stopped", 4],
    ]);
    expect(A.map(failures, (failure) => failure.message)).toStrictEqual([
      "no run latest in the journal",
      "undo writes; pass --yes",
      "stage calendar: throttled",
      "stage mailbox: transport",
      "model rejected: model:AuthenticationError",
      "every loop has stopped",
    ]);
    expect(practiceServiceExitCode("throttled")).toBe(3);
  });
});
