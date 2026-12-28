import { extractGeneratedBlock, generatedBlockBegin, generatedBlockEnd } from "@beep/repo-cli/commands/Models";
import { describe, it } from "@effect/vitest";
import { assertNone, assertSome, strictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";

describe("Models generated block", () => {
  const block = (id: string, lines: ReadonlyArray<string>, eol = "\n") =>
    A.join([generatedBlockBegin(id), ...lines, generatedBlockEnd(id)], eol);

  it("keeps the beep-models marker spelling", () => {
    strictEqual(generatedBlockBegin("volume-pools"), "<!-- beep-models:begin volume-pools -->");
    strictEqual(generatedBlockEnd("volume-pools"), "<!-- beep-models:end volume-pools -->");
  });

  it("reads a stale second copy of a block as no block", () => {
    assertNone(extractGeneratedBlock(`${block("x", ["a"])}\n\n${block("x", ["a"])}\n`, "x"));
  });

  it("ignores markers that do not own their line and ids outside the key grammar", () => {
    assertNone(extractGeneratedBlock(`a ${generatedBlockBegin("x")}\nbody\nb ${generatedBlockEnd("x")}\n`, "x"));
    assertNone(extractGeneratedBlock(`${block("a b", ["body"])}\n`, "a b"));
  });

  it("reads a CRLF body with LF line endings, like the expected body", () => {
    assertSome(extractGeneratedBlock(`${block("x", ["one", "two"], "\r\n")}\r\n`, "x"), "one\ntwo");
  });

  it("leaves other blocks alone", () => {
    assertSome(extractGeneratedBlock(`${block("x", ["body"])}\n${generatedBlockBegin("y")}\n`, "x"), "body");
  });
});
