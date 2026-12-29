import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { QuoteSelector } from "@beep/text/Selector";
import { describe, expect } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as O from "effect/Option";
import * as Result from "effect/Result";
import * as S from "effect/Schema";

const QuoteSelectorJson = S.fromJsonString(QuoteSelector);
const isEncodedQuoteSelector = S.is(S.toEncoded(QuoteSelector));

const optionalText = Arbitrary.map(
  Arbitrary.all([Arbitrary.schema(S.Boolean), Arbitrary.schema(S.String)]),
  ([present, text]) => (present ? O.some(text) : O.none())
);

const quoteArbitrary = Arbitrary.map(
  Arbitrary.all([Arbitrary.schema(S.NonEmptyString), optionalText, optionalText]),
  ([exact, prefix, suffix]) => QuoteSelector.make({ exact, prefix, suffix })
);

describe("@beep/text QuoteSelector", () => {
  it("encodes to its Web Annotation shape and leaves absent context out", () => {
    const quote = QuoteSelector.make({ exact: "B", prefix: O.some("😀"), suffix: O.none() });
    expect(Result.getOrThrow(S.encodeResult(QuoteSelector)(quote))).toEqual({
      _tag: "Quote",
      exact: "B",
      prefix: "😀",
    });
  });

  it("refuses an empty quote and another selector", () => {
    expect(isEncodedQuoteSelector({ _tag: "Quote", exact: "fact" })).toBe(true);
    expect(isEncodedQuoteSelector({ _tag: "Anchor", exact: "fact" })).toBe(false);
    assertTrue(Result.isFailure(S.decodeResult(QuoteSelector)({ _tag: "Quote", exact: "" })));
  });

  it.prop(
    "round-trips through its JSON encoding",
    [quoteArbitrary],
    ([selector]) => {
      const json = Result.getOrThrow(S.encodeResult(QuoteSelectorJson)(selector));
      expect(Result.getOrThrow(S.decodeResult(QuoteSelectorJson)(json))).toEqual(selector);
    },
    { arbitrary: fcRuns(100) }
  );
});
