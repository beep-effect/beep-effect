import { CorpusCommandError } from "@beep/corpus-restore";
import { describe, expect, it } from "@effect/vitest";
import * as S from "effect/Schema";

const isSameError = S.toEquivalence(CorpusCommandError);

describe("corpus restore tagged error", () => {
  it("compares CorpusCommandError by declared fields", () => {
    const first = CorpusCommandError.make({ message: "same", cause: "cause-a" });
    const second = CorpusCommandError.make({ message: "same", cause: "cause-b" });
    const different = CorpusCommandError.make({ message: "different", cause: "cause-a" });

    expect(isSameError(first, second)).toBe(true);
    expect(isSameError(first, different)).toBe(false);
  });
});
