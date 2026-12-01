import * as Sha256 from "@beep/schema/Sha256";
import { describe, it } from "@effect/vitest";
import { assertFalse, assertNone, assertSome, assertTrue, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as ByteSize from "effect/ByteSize";
import * as DateTime from "effect/DateTime";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import { Asset, Dimensions, ImageAsset, NearGroup, PerceptualHash } from "@/core/asset";

const small = Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
const large = Sha256.Sha256Hex.make("ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb");
const heavy = Sha256.Sha256Hex.make("3e23e8160039594a33894f6564e1b1348bbd7a0088d42c4acb73eeaed59c009d");

const copy = (id: Sha256.Sha256Hex, width: number, bytes: number) =>
  ImageAsset.make({
    id,
    bytes: ByteSize.bytes(bytes),
    mediaType: "image/jpeg",
    dimensions: Dimensions.make({ width, height: width }),
    savedAt: DateTime.makeUnsafe(0),
  });

const zeros = PerceptualHash.make("000000000000000000000000000000000000");
const ones = PerceptualHash.make("ffffffffffffffffffffffffffffffffffff");

describe("PerceptualHash", () => {
  it("measures no distance between a hash and itself", () => {
    strictEqual(PerceptualHash.distance(zeros, zeros), 0);
  });

  it("measures every one of the 144 bits when all differ", () => {
    strictEqual(PerceptualHash.distance(zeros, ones), 144);
  });

  it("counts differing bits within one hex digit", () => {
    strictEqual(PerceptualHash.distance(zeros, PerceptualHash.make("000000000000000000000000000000000007")), 3);
  });

  it("calls twelve differing bits near and thirteen not", () => {
    assertTrue(PerceptualHash.near(zeros, PerceptualHash.make("000000000000000000000000000000000fff")));
    assertFalse(PerceptualHash.near(zeros, PerceptualHash.make("000000000000000000000000000000001fff")));
    strictEqual(PerceptualHash.nearBits, 12);
  });

  it("refuses a hash of the wrong width or in upper case", () => {
    assertFalse(S.is(PerceptualHash)("00000000000000000000000000000000000"));
    assertFalse(S.is(PerceptualHash)("FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF"));
  });
});

describe("Asset", () => {
  it("keeps a perceptual hash on images and none on videos", () => {
    const video = S.decodeUnknownOption(Asset)({
      kind: "video",
      id: small,
      bytes: 4096,
      mediaType: "video/mp4",
      savedAt: 0,
      perceptualHash: "000000000000000000000000000000000000",
    });
    assertSome(O.flatMap(video, S.encodeOption(Asset)), {
      kind: "video",
      id: small,
      bytes: 4096,
      mediaType: "video/mp4",
      savedAt: 0,
    });
  });

  it("refuses an image whose media type is a video type", () => {
    assertNone(
      S.decodeUnknownOption(Asset)({
        kind: "image",
        id: small,
        bytes: 10,
        mediaType: "video/mp4",
        dimensions: { width: 1, height: 1 },
        savedAt: 0,
      })
    );
  });

  it("refuses a file larger than the store can write back as a byte count", () => {
    assertNone(
      ImageAsset.makeOption({
        id: small,
        bytes: ByteSize.bytes(2n ** 53n),
        mediaType: "image/jpeg",
        dimensions: Dimensions.make({ width: 1, height: 1 }),
        savedAt: DateTime.makeUnsafe(0),
      })
    );
  });

  it("ranks the larger file first between copies of one size", () => {
    deepStrictEqual(Asset.quality(copy(small, 100, 10), copy(large, 100, 20)), -1);
  });
});

describe("NearGroup", () => {
  it("leads with the copy that has the most pixels and keeps every other copy", () => {
    const group = NearGroup.of([copy(small, 320, 900), copy(large, 1080, 100), copy(heavy, 640, 500)]);
    assertSome(
      O.map(group, ({ lead }) => lead),
      large
    );
    assertSome(O.map(group, NearGroup.all), [large, small, heavy]);
  });

  it("forms no group from a single picture", () => {
    assertNone(NearGroup.of([copy(small, 320, 100)]));
  });

  it("forms no group from one asset seen twice", () => {
    assertNone(NearGroup.of([copy(small, 320, 100), copy(small, 320, 100)]));
  });

  it("refuses a group whose lead is also a member", () => {
    assertNone(S.decodeOption(NearGroup)({ lead: small, members: [small] }));
  });

  it("refuses a group with no members besides its lead", () => {
    assertNone(S.decodeUnknownOption(NearGroup)({ lead: small, members: [] }));
  });
});

describe("every value the asset schemas admit", () => {
  const sameAsset = S.toEquivalence(Asset);

  it.prop(
    "puts a perceptual hash at no distance from itself and the same distance either way round",
    [Arbitrary.schema(PerceptualHash), Arbitrary.schema(PerceptualHash)],
    ([left, right]) => {
      strictEqual(PerceptualHash.distance(left, left), 0);
      strictEqual(PerceptualHash.distance(left, right), PerceptualHash.distance(right, left));
    }
  );

  it.prop("stores an asset in a form that reads back as the same asset", [Arbitrary.schema(Asset)], ([asset]) => {
    const reread = O.flatMap(S.encodeOption(Asset)(asset), S.decodeOption(Asset));
    assertTrue(O.isSome(reread) && sameAsset(reread.value, asset));
  });
});
