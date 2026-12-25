import { MalformedLine } from "@beep/jsonl/JsonlError";
import { LineSlice } from "@beep/jsonl/LineSlice";
import { assert, describe, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Cause from "effect/Cause";
import { pipe } from "effect/Function";
import * as O from "effect/Option";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as Str from "effect/String";

const slice = LineSlice.make({ offset: 12, end: 20, length: 7, text: '{"a":1}', terminated: true });

describe("D24: error names carry the $JsonlId identity (law:D5)", () => {
  it("MalformedLine renders its identity in name, String and Cause.pretty, keeping the tag", () => {
    const error = MalformedLine.make({ line: slice });
    const identity = "@beep/jsonl/JsonlError/MalformedLine";
    const rendered = `${identity}: JSONL malformed line at byte offset 12`;
    assert.strictEqual(error._tag, "MalformedLine");
    assert.strictEqual(error.name, identity);
    assert.strictEqual(String(error), rendered);
    assert.deepStrictEqual(pipe(Cause.fail(error), Cause.pretty, Str.split("\n"), A.head), O.some(rendered));
  });
});

describe("D25: message is an own field (upstream-bug: Bun prepareStackTrace, probes 25b, 25c, 29)", () => {
  const torn = LineSlice.make({ offset: 12, end: 15, length: 3, text: '{"a', terminated: false });
  const members = [
    {
      tag: "MalformedLine",
      error: MalformedLine.make({ line: slice }),
      message: "JSONL malformed line at byte offset 12",
    },
    {
      tag: "MalformedLine",
      error: MalformedLine.make({ line: torn }),
      message: "JSONL unterminated final line at byte offset 12",
    },
  ];

  it.each(members)("$tag owns its exact message", ({ tag, error, message }) => {
    assert.strictEqual(error._tag, tag);
    assert.isTrue(R.has<"message", string>(error, "message"), "message is an own field, not a prototype getter");
    assert.isTrue(
      P.isUndefined(Object.getOwnPropertyDescriptor(Object.getPrototypeOf(error), "message")),
      "the class declares no message accessor that a stack hook could reach before fields are set"
    );
    assert.strictEqual(error.message, message);
  });
});
