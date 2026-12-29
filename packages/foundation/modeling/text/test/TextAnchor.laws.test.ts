import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { TextAnchor } from "@beep/text/TextAnchor";
import { VerifyTextAnchorInput, verifyTextAnchor } from "@beep/text/VerifiedTextAnchor";
import { expect } from "@effect/vitest";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as Str from "effect/String";
import { anchoredCase } from "./support/generators.ts";
import { citationSource, citationText, firstCitation } from "./support/goldens.ts";
import type { SourceTextIdentity } from "@beep/text/SourceTextIdentity";

const runs = { arbitrary: fcRuns(100) };

const verify = (anchor: TextAnchor, source: SourceTextIdentity, sourceText: string) =>
  verifyTextAnchor(VerifyTextAnchorInput.make({ anchor, expectedSource: source, source, sourceText }));

const sameWidthOtherQuote = (quote: string): string => {
  const width = Str.length(quote);
  const xs = Str.repeat(width)("x");
  return xs === quote ? Str.repeat(width)("y") : xs;
};

it.layer(Digest.layerWebCrypto, { timeout: "10 seconds" })("@beep/text TextAnchor laws", (it) => {
  it.effect.prop(
    "L1-1 slicing the text at an anchor yields the quote",
    [anchoredCase],
    ([{ text, source, anchored }]) =>
      Effect.gen(function* () {
        const { anchor } = yield* verify(anchored.receipt.anchor, source, text);
        expect(anchor).toEqual(anchored.receipt.anchor);
        expect(Str.slice(anchor.startChar, anchor.endChar)(text)).toBe(anchor.quote);
      }),
    runs
  );

  it.effect.prop(
    "L1-1 a quote of the right width and the wrong text is refused as a quote mismatch",
    [anchoredCase],
    ([{ text, source, anchored }]) =>
      Effect.gen(function* () {
        const { startChar, endChar, quote } = anchored.receipt.anchor;
        const forged = TextAnchor.make({ startChar, endChar, quote: sameWidthOtherQuote(quote) });
        const error = yield* Effect.flip(verify(forged, source, text));
        expect(error.reason).toBe("quote-mismatch");
      }),
    runs
  );

  it.effect(
    "L1-1 the golden anchor after an astral character verifies, and a forged quote there does not",
    Effect.fnUntraced(function* () {
      const text = citationText;
      const source = citationSource;
      const verified = yield* verify(firstCitation.receipt.anchor, source, text);
      expect(verified.anchor.quote).toBe("1 U.S. 1");
      const forged = TextAnchor.make({ startChar: 3, endChar: 11, quote: "1 U.S. 2" });
      expect((yield* Effect.flip(verify(forged, source, text))).reason).toBe("quote-mismatch");
    })
  );
});
