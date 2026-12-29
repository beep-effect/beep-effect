import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { Anchored, mintOccurrenceId, OccurrenceId } from "@beep/text/Occurrence";
import { TextAnchor } from "@beep/text/TextAnchor";
import { TextAnchorVerificationReceipt } from "@beep/text/VerifiedTextAnchor";
import { expect } from "@effect/vitest";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { anchoredCase } from "./support/generators.ts";
import { citationSource, firstCitation, firstCitationId } from "./support/goldens.ts";

const AnchoredJson = S.fromJsonString(Anchored);

it.layer(Digest.layerWebCrypto)("@beep/text Anchored", (it) => {
  it.effect(
    "encodes as the bare receipt under one key and decodes back",
    Effect.fnUntraced(function* () {
      const encoded = yield* S.encodeEffect(AnchoredJson)(firstCitation);
      expect(Str.startsWith('{"receipt":{"anchor":{"startChar":3,"endChar":11,"quote":"1 U.S. 1"},')(encoded)).toBe(
        true
      );
      const decoded = yield* S.decodeEffect(AnchoredJson)(encoded);
      expect(decoded).toEqual(firstCitation);
    })
  );

  it.effect.prop(
    "quotes the slice its receipt names and survives a JSON round trip",
    [anchoredCase],
    ([{ text, anchored }]) =>
      Effect.gen(function* () {
        const { startChar, endChar, quote } = anchored.receipt.anchor;
        expect(quote).toBe(Str.slice(startChar, endChar)(text));
        const encoded = yield* S.encodeEffect(AnchoredJson)(anchored);
        const decoded = yield* S.decodeEffect(AnchoredJson)(encoded);
        expect(decoded).toEqual(anchored);
      }),
    { arbitrary: fcRuns(100) }
  );

  it.effect(
    "refuses a row whose width disagrees with its quote",
    Effect.fnUntraced(function* () {
      const { receipt } = yield* S.encodeEffect(Anchored)(firstCitation);
      const refused = yield* Effect.flip(
        S.decodeEffect(Anchored)({ receipt: { ...receipt, anchor: { ...receipt.anchor, endChar: 12 } } })
      );
      expect(S.isSchemaError(refused)).toBe(true);
    })
  );

  it("accepts only sha256-prefixed occurrence ids", () => {
    expect(S.is(OccurrenceId)(firstCitationId)).toBe(true);
    expect(S.is(OccurrenceId)("68270708e021dadff3752f9e0d36a435565fdb6015bf7c1cc16e4e9024c54a48")).toBe(false);
  });

  it.effect(
    "fails minting with a schema error on a quote that holds a lone surrogate",
    Effect.fnUntraced(function* () {
      const loneSurrogate = Anchored.make({
        receipt: TextAnchorVerificationReceipt.make({
          anchor: TextAnchor.make({ startChar: 0, endChar: 1, quote: "\ud800" }),
          source: citationSource,
        }),
      });
      const error = yield* Effect.flip(mintOccurrenceId(loneSurrogate));
      expect(S.isSchemaError(error)).toBe(true);
    })
  );
});
