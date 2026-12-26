import { JsoncFingerprint } from "@beep/jsonc/JsoncFingerprint";
import { PreimageRegistry } from "@beep/jsonc/Mint";
import { it } from "@beep/test-runner";
import { OccurrencePreimage } from "@beep/text/Occurrence";
import { describe, expect } from "@effect/vitest";
import { assertSuccess } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { sha256 } from "./support/generators.ts";
import { firstCitation } from "./support/goldens.ts";

const handWrittenOccurrenceBytes = `["occurrence/v1","matter:example","source:example","documents/source.txt","sha256:${Str.repeat(64)("a")}","sha256:8de1c1a5a8abb0bdb1fc6c7b77a78338e87ab823115cb2dad18003f268e5515f","utf8","1","1","utf16-code-unit",3,11,"1 U.S. 1"]`;
const registry = () => PreimageRegistry.make([OccurrencePreimage]);

describe("@beep/text occurrence preimage", () => {
  it("verifies its golden under its own domain tag", () => {
    expect(OccurrencePreimage.domainTag).toBe("occurrence/v1");
    assertSuccess(registry().pipe(Result.flatMap((declared) => declared.verifyGoldensResult(sha256))), undefined);
  });

  it("hashes the hand-written canonical bytes of the golden", () => {
    assertSuccess(
      JsoncFingerprint.canonicalizeResult(A.prepend(OccurrencePreimage.golden.preimage, OccurrencePreimage.domainTag)),
      handWrittenOccurrenceBytes
    );
    expect(
      OccurrencePreimage.golden.hash,
      "a plain SHA-256 of the hand-written bytes gives the hash recorded in section 1.4 of the P2 design"
    ).toBe("sha256:68270708e021dadff3752f9e0d36a435565fdb6015bf7c1cc16e4e9024c54a48");
  });

  it("decodes the occurrence golden to the anchors row of the first citation", () => {
    assertSuccess(S.decodeResult(OccurrencePreimage.schema)(OccurrencePreimage.golden.preimage), firstCitation);
  });

  it.effect(
    "refuses an occurrence preimage whose range width disagrees with its quote",
    Effect.fnUntraced(function* () {
      const tooWide = O.getOrThrow(A.modify(OccurrencePreimage.golden.preimage, 10, () => 12));
      expect(tooWide).toHaveLength(12);
      const refused = yield* Effect.flip(S.decodeUnknownEffect(OccurrencePreimage.schema)(tooWide));
      expect(S.isSchemaError(refused)).toBe(true);
    })
  );
});

it.layer(Digest.layerWebCrypto)("@beep/text occurrence preimage through the Digest service", (it) => {
  it.effect("verifies the golden", () =>
    Effect.fromResult(registry()).pipe(Effect.flatMap((declared) => declared.verifyGoldens()))
  );
});
