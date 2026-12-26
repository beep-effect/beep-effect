// Adapted from effected/packages/jsonl/__test__/JsonlError.test.ts (MIT).

import { LineSlice, MalformedLine } from "@beep/jsonl";
import { assert, describe, it } from "@effect/vitest";

const slice = LineSlice.make({ offset: 12, end: 20, length: 7, text: '{"a":1}', terminated: true });

describe("every error message field renders, since a reporter reads it after something already failed and a throw there hides the failure", () => {
  it("MalformedLine", () => {
    const message = MalformedLine.make({ line: slice }).message;
    assert.include(message, "12");
    assert.include(message, "malformed line", "a terminated line is a hole in the history");
  });

  it("MalformedLine distinguishes an UNTERMINATED tail, which heals when the writer finishes its line, from a terminated hole that never does", () => {
    const torn = LineSlice.make({ offset: 12, end: 12 + 3, length: 3, text: '{"a', terminated: false });
    const message = MalformedLine.make({ line: torn }).message;
    assert.include(message, "unterminated final line");
    assert.include(message, "12");
  });
});
