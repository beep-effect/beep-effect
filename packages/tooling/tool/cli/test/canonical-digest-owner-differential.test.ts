import { JsoncCanonicalizeError, JsoncFingerprint } from "@beep/jsonc/JsoncFingerprint";
import { Md } from "@beep/md";
import { Document } from "@beep/md/Md.model";
import { describe, expect, it } from "@effect/vitest";
import { assertFailure, assertSuccess } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as O from "effect/Option";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import type { JsoncCanonicalizeErrorCode } from "@beep/jsonc/JsoncFingerprint";

type Observed = { readonly text: string } | { readonly refused: JsoncCanonicalizeErrorCode };

const observeOwner = (value: unknown): Observed =>
  Result.match(JsoncFingerprint.canonicalizeResult(value), {
    onSuccess: (text): Observed => ({ text }),
    onFailure: (failure): Observed => ({ refused: failure.code }),
  });

type OffDomainRow = {
  readonly input: string;
  readonly value: () => unknown;
  readonly refused: JsoncCanonicalizeErrorCode;
};

const nestedArrays = (depth: number): unknown => A.reduce(A.range(1, depth), null as unknown, (inner) => [inner]);

const offDomainRows: ReadonlyArray<OffDomainRow> = [
  {
    input: "an object member whose value is undefined",
    value: () => ({ a: undefined, b: 1 }),
    refused: "UnrepresentableValue",
  },
  {
    input: "an undefined array element",
    value: () => [1, undefined, 2],
    refused: "UnrepresentableValue",
  },
  {
    input: "undefined at the root",
    value: () => undefined,
    refused: "UnrepresentableValue",
  },
  {
    input: "NaN",
    value: () => ({ n: Number.NaN }),
    refused: "NonFiniteNumber",
  },
  {
    input: "Infinity",
    value: () => [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY],
    refused: "NonFiniteNumber",
  },
  {
    input: "a Date",
    value: () => ({ d: DateTime.toDate(DateTime.makeUnsafe(0)) }),
    refused: "NonPlainObject",
  },
  {
    input: "a bigint",
    value: () => ({ b: 1n }),
    refused: "BigIntValue",
  },
  {
    input: "a lone surrogate in a string value",
    value: () => ["\ud800"],
    refused: "LoneSurrogate",
  },
  {
    input: "a lone surrogate in a member key",
    value: () => ({ "\udc00": 1 }),
    refused: "LoneSurrogate",
  },
];

describe("canonical digest owner: behaviour off the JSON domain", () => {
  it.each(offDomainRows)("refuses $input", ({ refused, value }) => {
    expect(observeOwner(value())).toStrictEqual({ refused });
  });

  it("refuses NaN and still encodes null", () => {
    expect(observeOwner({ n: Number.NaN })).toStrictEqual({ refused: "NonFiniteNumber" });
    expect(observeOwner({ n: null })).toStrictEqual({ text: '{"n":null}' });
  });

  it("encodes nesting up to the depth cap and refuses the next level", () => {
    expect(Result.isSuccess(JsoncFingerprint.canonicalizeResult(nestedArrays(256)))).toBe(true);
    expect(observeOwner(nestedArrays(257))).toStrictEqual({ refused: "NestingDepthExceeded" });
  });
});

// ── @beep/md frontmatter ────────────────────────────────────────────────────

const frontmatterDocument = (frontmatter: S.JsonObject): Document =>
  Document.make({ children: [], frontmatter: O.some(frontmatter) });

const fenced = (canonical: string): string => `---json\n${canonical}\n---`;

describe("canonical digest owner: @beep/md frontmatter", () => {
  // The fences and the empty-object rule are md's own; the JSON between the
  // fences is the owner's, keys in UTF-16 code-unit order.
  it("renders JSON frontmatter as the owner's RFC 8785 text between fences", () => {
    assertSuccess(
      Result.map(
        Md.render(frontmatterDocument({ b: 1, "\ue000": 3, a: [true, null], "\u{10000}": 2 })),
        (markdown): string => markdown
      ),
      fenced('{"a":[true,null],"b":1,"\u{10000}":2,"\ue000":3}')
    );
  });

  // Behaviour change from slice C. The legacy encoder wrote its own escapes
  // and left an unpaired surrogate raw, `{"s":"\ud800"}` between the fences
  // (recorded from slice A). The render entry points now refuse it: `render`
  // fails typed with a `RenderError` carrying the owner's refusal as its
  // cause, and `renderUnsafe` throws the owner's error.
  it("refuses an unpaired surrogate: render fails typed, renderUnsafe throws", () => {
    const illFormed = frontmatterDocument({ s: "\ud800" });

    assertFailure(
      Result.mapError(Md.render(illFormed), (error) =>
        S.is(JsoncCanonicalizeError)(error.cause) ? error.cause.code : "not refused"
      ),
      "LoneSurrogate"
    );
    expect(() => Md.renderUnsafe(illFormed)).toThrow(JsoncCanonicalizeError);
  });
});
