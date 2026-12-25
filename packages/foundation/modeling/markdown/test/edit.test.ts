import { MarkdownRange } from "@beep/markdown/MarkdownEdit";
import { assert, describe, it } from "@effect/vitest";
import * as Equal from "effect/Equal";

describe("MarkdownRange", () => {
  it("constructs via make with offset and length", () => {
    const range = MarkdownRange.make({ offset: 4, length: 10 });
    assert.strictEqual(range.offset, 4);
    assert.strictEqual(range.length, 10);
  });

  it("is structurally equal for identical fields", () => {
    assert.isTrue(
      Equal.equals(MarkdownRange.make({ offset: 1, length: 2 }), MarkdownRange.make({ offset: 1, length: 2 }))
    );
  });
});
