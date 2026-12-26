import { Line } from "@beep/jsonl";
import { describe, expect, it } from "@effect/vitest";
import { assertSome } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as O from "effect/Option";

describe("JSONL line offsets", () => {
  it("preserves byte offsets across CRLF, blank lines, multibyte characters and torn tails", () => {
    const source = '"😀"\r\n\n"é"\n{';
    expect(
      A.map(Line.split(source), ({ offset, end, length, text, terminated }) => ({
        offset,
        end,
        length,
        text,
        terminated,
      }))
    ).toEqual([
      { offset: 0, end: 8, length: 6, text: '"😀"', terminated: true },
      { offset: 8, end: 9, length: 0, text: "", terminated: true },
      { offset: 9, end: 14, length: 4, text: '"é"', terminated: true },
      { offset: 14, end: 15, length: 1, text: "{", terminated: false },
    ]);
    expect(Line.consumedOffset(source)).toBe(14);
    assertSome(Line.lastValid(source).pipe(O.map((parsed) => parsed.value)), "é");
    expect(A.length(Line.parseAll(source))).toBe(3);
    expect(Line.split("")).toEqual([]);
    expect(A.length(Line.split("\n"))).toBe(1);
    expect(Line.byteLength("\ud800")).toBe(3);
  });
});
