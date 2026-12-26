import { StrictSpoolError } from "@beep/observability/strict";
import { it } from "@beep/test-runner";
import { describe } from "@effect/vitest";
import { assertFalse, assertTrue } from "@effect/vitest/utils";
import * as S from "effect/Schema";

const expectDeclaredEquivalence = <A>(schema: S.Schema<A>, a: A, b: A, different: A, differentCause: A): void => {
  const same = S.toEquivalence(schema);

  assertTrue(same(a, b));
  assertFalse(same(a, different));
  assertTrue(same(a, differentCause));
};

describe("observability declared-field equivalence", () => {
  it("compares StrictSpoolError by stable fields and ignores cause", () => {
    const a = StrictSpoolError.make({ cause: "same cause", message: "same", operation: "append" });
    const b = StrictSpoolError.make({ cause: "same cause", message: "same", operation: "append" });
    const different = StrictSpoolError.make({ cause: "same cause", message: "same", operation: "replay" });
    const differentCause = StrictSpoolError.make({ cause: "different cause", message: "same", operation: "append" });

    expectDeclaredEquivalence(StrictSpoolError, a, b, different, differentCause);
  });
});
