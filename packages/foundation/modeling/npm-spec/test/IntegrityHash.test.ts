import { fcRuns } from "@beep/fc-runs/FastCheckRuns";
import { CorepackIntegrityHash, IntegrityHash, InvalidIntegrityHashError } from "@beep/npm-spec/IntegrityHash";
import { assert, describe, it } from "@effect/vitest";
import { assertFalse, assertNone, assertSome, assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";

const corepack0340OwnYarnPinSha224Tail = "sha224.877304e3c9e5b53431969ee2ca17ee44f366533b0da5a4ba9c2bd447";

describe("IntegrityHash schema", () => {
  const sri = "sha512-tsPuRLBpQ2xk6+8HB4vP0Wq1v0EYlv6q6qz1oqTgU5U+lgY7Zp3Xf5sT2xM2mQ==";
  const corepack = "sha512.5be7cee7ff4d9c25bda31e3b5f6f3f9f2a";
  const yarn = "10c0/99a4b0f0e7991796b1e7e3f52dceb9137cae2a9dfc8fc0784a550dc4c558e15a";

  it.effect("accepts all three textual forms", () =>
    Effect.gen(function* () {
      const value1 = yield* S.decodeEffect(IntegrityHash)(sri);
      assert.strictEqual(value1, sri);
      const value2 = yield* S.decodeEffect(IntegrityHash)(corepack);
      assert.strictEqual(value2, corepack);
      const value3 = yield* S.decodeEffect(IntegrityHash)(yarn);
      assert.strictEqual(value3, yarn);
      const value4 = yield* S.decodeEffect(IntegrityHash)("sha1-abcd");
      assert.strictEqual(value4, "sha1-abcd");
      const value5 = yield* S.decodeEffect(IntegrityHash)("sha256.deadbeef");
      assert.strictEqual(value5, "sha256.deadbeef");
      const value6 = yield* S.decodeEffect(IntegrityHash)("9c0/deadbeef");
      assert.strictEqual(value6, "9c0/deadbeef");
    })
  );

  it.effect("rejects malformed hashes", () =>
    Effect.gen(function* () {
      for (const bad of ["", "md5-abcd", "sha512-", "sha512.NOTHEX", "sha512.", "abc", "sha999.deadbeef"]) {
        const error = yield* Effect.flip(S.decodeEffect(IntegrityHash)(bad));
        assert.strictEqual(error._tag, "SchemaError", bad);
      }
    })
  );
});

describe("IntegrityHash statics", () => {
  it("classifies SRI vs corepack vs yarn", () => {
    assert.isTrue(IntegrityHash.isSri("sha512-abc/def+=="));
    assert.isTrue(IntegrityHash.isSri("sha512-YWJj"));
    assert.isFalse(IntegrityHash.isCorepack("sha512-YWJj"));
    assert.isTrue(IntegrityHash.isCorepack("sha512.abc"));
    assert.isFalse(IntegrityHash.isSri("sha512.abc"));
    assert.isTrue(
      IntegrityHash.isCorepack(corepack0340OwnYarnPinSha224Tail),
      "sha224 is corepack-only: corepack's transparent default yarn pin emits it"
    );
    assert.isFalse(IntegrityHash.isSri("sha224-YWJj"), "the SRI spec does not include sha224");
    assert.isTrue(IntegrityHash.isYarnChecksum("10c0/deadbeef"));
    assert.isTrue(IntegrityHash.isYarnChecksum("9c0/abc123"));
    assert.isFalse(IntegrityHash.isYarnChecksum("sha512-YWJj"));
    assert.isFalse(IntegrityHash.isSri("10c0/deadbeef"));
    assert.isFalse(IntegrityHash.isCorepack("10c0/deadbeef"));
    assert.isTrue(IntegrityHash.isValid("10c0/deadbeef"));
    assert.isFalse(IntegrityHash.isValid("nope"));
  });

  it("extracts the algorithm from the SRI and corepack forms, none from yarn", () => {
    assertSome(IntegrityHash.algorithmOf("sha512-YWJj"), "sha512");
    assertSome(IntegrityHash.algorithmOf("sha1.abcd"), "sha1");
    assertSome(IntegrityHash.algorithmOf("sha256.deadbeef"), "sha256");
    assertNone(IntegrityHash.algorithmOf("10c0/deadbeef"));
    assertNone(IntegrityHash.algorithmOf("not-a-hash"));
  });

  it.effect("decode returns the branded value and fails typed on garbage", () =>
    Effect.gen(function* () {
      const decoded7 = yield* IntegrityHash.decode("sha512.abc");
      assert.strictEqual(decoded7, "sha512.abc");
      const error = yield* Effect.flip(IntegrityHash.decode("garbage"));
      assert.instanceOf(error, InvalidIntegrityHashError);
      assert.strictEqual(error._tag, "InvalidIntegrityHashError");
      assert.strictEqual(error.input, "garbage");
    })
  );
});

describe("CorepackIntegrityHash, the pin-tail schema: an SRI or yarn hash there is never a near-miss", () => {
  const decode = S.decodeUnknownEffect(CorepackIntegrityHash);

  it.effect("accepts every corepack form, including corepack's own sha224 default pins", () =>
    Effect.gen(function* () {
      for (const good of [
        "sha512.deadbeef01",
        "sha256.0badf00d",
        "sha1.ac34549e6aa8e7ead463a7407e1c7390f61a6610",
        corepack0340OwnYarnPinSha224Tail,
      ]) {
        const decoded8 = yield* decode(good);
        assert.strictEqual(decoded8, good, good);
      }
    })
  );

  it.effect("rejects the two other forms the IntegrityHash brand accepts", () =>
    Effect.gen(function* () {
      for (const wrongForm of ["sha512-tsPuRLBpQ2xk6+8HB4vP0Wq1v0EYlv6q6qz1oqTgU5U=", "10c0/deadbeef0123"]) {
        const value9 = yield* S.decodeEffect(IntegrityHash)(wrongForm);
        assert.strictEqual(
          value9,
          wrongForm,
          `control: the unrestricted brand accepts ${wrongForm}, so the rejection below is the restriction firing, not a malformed fixture`
        );
        const error = yield* Effect.flip(decode(wrongForm));
        assert.strictEqual(error._tag, "SchemaError", wrongForm);
      }
    })
  );

  it.effect(
    "rejects malformed corepack-shaped hashes: uppercase hex, an unknown algorithm, an empty digest, an empty string",
    () =>
      Effect.gen(function* () {
        for (const bad of ["sha512.DEADBEEF", "md5.deadbeef", "sha512.", "", "sha512"]) {
          const error = yield* Effect.flip(decode(bad));
          assert.strictEqual(error._tag, "SchemaError", bad);
        }
      })
  );

  it.effect("decodes to the same brand as the unrestricted schema — no second brand", () =>
    Effect.gen(function* () {
      const restricted = yield* decode("sha512.deadbeef01");
      const stopsCompilingIfASecondBrandAppears: typeof IntegrityHash.Type = restricted;
      const value10 = yield* S.decodeEffect(IntegrityHash)("sha512.deadbeef01");
      assert.strictEqual(stopsCompilingIfASecondBrandAppears, value10, "equal at the value level too");
    })
  );

  it.prop(
    "holds only hashes that the unrestricted schema reads as the corepack form",
    [Arbitrary.schema(CorepackIntegrityHash)],
    ([hash]) => {
      assertTrue(S.is(IntegrityHash)(hash));
      assertTrue(IntegrityHash.isCorepack(hash));
      assertFalse(IntegrityHash.isSri(hash));
      assertFalse(IntegrityHash.isYarnChecksum(hash));
    },
    { arbitrary: fcRuns(100) }
  );
});
