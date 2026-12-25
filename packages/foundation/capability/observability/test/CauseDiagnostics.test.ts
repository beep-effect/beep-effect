import { classifyCause, fingerprintCause, renderObservedCause, summarizeCause } from "@beep/observability";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as Cause from "effect/Cause";
import * as S from "effect/Schema";

class TestCauseError extends S.TaggedError<TestCauseError, { readonly brand: unique symbol }>()("TestCauseError", {
  message: S.String,
}) {}

describe("CauseDiagnostics", () => {
  it("classifies failure, defect, and mixed causes", () => {
    expect(classifyCause(Cause.fail(TestCauseError.make({ message: "boom" })))).toBe("failure");
    expect(classifyCause(Cause.die("kapow"))).toBe("defect");
    expect(classifyCause(Cause.combine(Cause.fail(TestCauseError.make({ message: "boom" })), Cause.die("kapow")))).toBe(
      "mixed"
    );
  });

  it("creates stable fingerprints and summaries", () => {
    const cause = Cause.fail(TestCauseError.make({ message: "boom" }));
    const fingerprint = fingerprintCause(cause);
    const summary = summarizeCause(cause);

    expect(fingerprint.value).toContain("failure");
    const equivalent = TestCauseError.make({ message: "boom" }).pipe(Cause.fail, fingerprintCause);
    const differentMessage = TestCauseError.make({ message: "kapow" }).pipe(Cause.fail, fingerprintCause);
    const differentClassification = TestCauseError.make({ message: "boom" }).pipe(Cause.die, fingerprintCause);
    expect(equivalent.value).toBe(fingerprint.value);
    expect(differentMessage.value).not.toBe(fingerprint.value);
    expect(differentClassification.value).not.toBe(fingerprint.value);
    expect(summary.primaryMessage).toBe("boom");
    expect(summarizeCause(Cause.die("kapow")).classification).toBe("defect");
    expect(renderObservedCause(cause)).toContain(fingerprint.value);
  });

  it("summarizes empty, interrupted, and mixed causes", () => {
    const boom = TestCauseError.make({ message: "boom" });

    expect(summarizeCause(Cause.empty)).toStrictEqual({
      classification: "empty",
      fingerprint: { value: "empty::0:" },
      reasonCount: 0,
      errorCount: 0,
      defectCount: 0,
      interruptCount: 0,
      primaryMessage: "",
      pretty: "",
    });
    expect(summarizeCause(Cause.interrupt(1))).toMatchObject({
      classification: "interrupted",
      reasonCount: 1,
      errorCount: 0,
      defectCount: 0,
      interruptCount: 1,
    });
    expect(summarizeCause(Cause.combine(Cause.fail(boom), Cause.die("kapow")))).toMatchObject({
      classification: "mixed",
      reasonCount: 2,
      errorCount: 1,
      defectCount: 1,
      interruptCount: 0,
      primaryMessage: "boom",
    });
  });
});
