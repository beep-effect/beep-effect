import { Anchored } from "@beep/text/Occurrence";
import {
  SourceTextDigest,
  SourceTextExtractor,
  SourceTextIdentity,
  SourceTextLocator,
} from "@beep/text/SourceTextIdentity";
import { TextAnchor } from "@beep/text/TextAnchor";
import { TextAnchorVerificationReceipt } from "@beep/text/VerifiedTextAnchor";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Hex from "effect/encoding/Hex";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import type { JsoncDigest } from "@beep/jsonc/JsoncFingerprint";

const between = (minimum: number, maximum: number) => Arbitrary.schema(S.Int.check(S.isBetween({ minimum, maximum })));

const lastPlainCodePoint = 0x2fff;

const plainOrAstralCodePoint = Arbitrary.map(between(0x20, lastPlainCodePoint + 64), (pick) =>
  pick > lastPlainCodePoint ? 0x1f600 + (pick - lastPlainCodePoint - 1) : pick
);

/** Generated well-formed text with the UTF-16 offset of every scalar boundary, offset 0 first. */
export const wellFormedTextWith = (options: { readonly minLength: number; readonly maxLength: number }) =>
  Arbitrary.map(Arbitrary.array(plainOrAstralCodePoint, options), (codePoints) => {
    const scalars = A.map(codePoints, (codePoint) => String.fromCodePoint(codePoint));
    return {
      text: A.join(scalars, ""),
      boundaries: A.scan(scalars, 0, (offset, scalar) => offset + Str.length(scalar)),
    };
  });

/** Generated well-formed, non-empty text of at most 80 scalars. */
export const wellFormedText = wellFormedTextWith({ minLength: 1, maxLength: 80 });

const { createHash } = process.getBuiltinModule("node:crypto");

/**
 * The raw SHA-256 of bytes in memory, synchronous from the platform: the digest callback the preimage Result twins
 * take, and an oracle for text digests independent of the `Digest` service the minting functions use.
 */
export const sha256: JsoncDigest = (bytes) => new Uint8Array(createHash("sha256").update(bytes).digest());

const utf8 = new TextEncoder();

/** The `sha256:<hex>` digest of a text's UTF-8 bytes, as a source identity's `textDigest` records it. */
export const textDigestOf = (text: string): SourceTextDigest =>
  SourceTextDigest.make(`sha256:${Hex.encode(sha256(utf8.encode(text)))}`);

const nonEmptyFieldText = Arbitrary.map(wellFormedTextWith({ minLength: 1, maxLength: 12 }), ({ text }) => text);

const SourceFields = Arbitrary.all({
  scopeRef: nonEmptyFieldText,
  sourceRef: nonEmptyFieldText,
  locator: nonEmptyFieldText,
  sourceBytes: nonEmptyFieldText,
  name: nonEmptyFieldText,
  version: nonEmptyFieldText,
  normalizationVersion: nonEmptyFieldText,
});

/** Generated source identities that carry the digest of `text`, so a receipt on one also passes re-verification. */
export const sourceFor = (text: string) =>
  Arbitrary.map(SourceFields, (fields) =>
    SourceTextIdentity.make({
      scopeRef: fields.scopeRef,
      sourceRef: fields.sourceRef,
      locator: SourceTextLocator.make(Str.replaceAll("\\", "/")(fields.locator)),
      sourceDigest: textDigestOf(fields.sourceBytes),
      textDigest: textDigestOf(text),
      extractor: SourceTextExtractor.make({ name: fields.name, version: fields.version }),
      normalizationVersion: fields.normalizationVersion,
    })
  );

/** The anchors row of a UTF-16 range of `text` in `source`; the quote is the slice. */
export const anchoredOn = (at: {
  readonly source: SourceTextIdentity;
  readonly text: string;
  readonly start: number;
  readonly end: number;
}): Anchored =>
  Anchored.make({
    receipt: TextAnchorVerificationReceipt.make({
      anchor: TextAnchor.make({
        startChar: at.start,
        endChar: at.end,
        quote: Str.slice(at.start, at.end)(at.text),
      }),
      source: at.source,
    }),
  });

const nonEmptyRangeOn = (boundaries: A.NonEmptyReadonlyArray<number>) =>
  Arbitrary.flatMap(between(0, boundaries.length - 2), (first) =>
    Arbitrary.map(between(first + 1, boundaries.length - 1), (last) => ({
      start: A.getUnsafe(boundaries, first),
      end: A.getUnsafe(boundaries, last),
    }))
  );

/** Generated text, a source identity of the text, and the anchors row of a range on its scalar boundaries. */
export const anchoredCase = Arbitrary.flatMap(wellFormedText, ({ text, boundaries }) =>
  Arbitrary.map(Arbitrary.all([nonEmptyRangeOn(boundaries), sourceFor(text)]), ([range, source]) => ({
    text,
    source,
    anchored: anchoredOn({ source, text, ...range }),
  }))
);
