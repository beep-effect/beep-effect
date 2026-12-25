import { PracticeKgProjectionError } from "@beep/law-practice-server";
import { it } from "@beep/test-runner";
import { describe } from "@effect/vitest";
import { assertFalse, assertTrue } from "@effect/vitest/utils";
import { pipe } from "effect/Function";
import * as S from "effect/Schema";

const expectDeclaredEquivalence = <A>(same: (self: A, that: A) => boolean, first: A, second: A, different: A) => {
  pipe(same(first, second), assertTrue);
  pipe(same(first, different), assertFalse);
};

describe("law-practice server tagged-error declared equivalence", () => {
  it("ignores PracticeKgProjectionError cause and compares diagnostic fields", () => {
    const same = S.toEquivalence(PracticeKgProjectionError);
    const first = PracticeKgProjectionError.new({ diagnostic: "first" }, "Projection failed.");
    const second = PracticeKgProjectionError.new({ diagnostic: "second" }, "Projection failed.");
    const different = PracticeKgProjectionError.new({ diagnostic: "first" }, "Projection timed out.");

    expectDeclaredEquivalence(same, first, second, different);
  });
});
