import {
  JsoncCanonicalizeError,
  JsoncCanonicalizeErrorCode,
  JsoncCanonicalizeOptions,
  JsoncFingerprint,
  JsoncTextHashOptions,
} from "@beep/jsonc/JsoncFingerprint";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { assert, describe, it } from "@effect/vitest";
import { assertFalse, assertSuccess, assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Digest from "effect/crypto/Digest";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { members, reverseKeys } from "./support/JsonValues.ts";
import { sha256 } from "./support/Sha256.ts";
import type { JsoncDigest } from "@beep/jsonc/JsoncFingerprint";

const runs = { arbitrary: fcRuns(100) };

const UNSET_KEY = "unset";

const withUnsetMembers = (value: unknown): unknown => {
  if (A.isArray(value)) {
    return A.map(value, (item) => withUnsetMembers(item));
  }
  if (P.isObject(value)) {
    const mapped = R.map(value, (item) => withUnsetMembers(item));
    return R.has(mapped, UNSET_KEY) ? mapped : { ...mapped, [UNSET_KEY]: undefined };
  }
  return value;
};

const withUnsetMembersWouldAddAMember = (value: unknown): boolean =>
  (P.isObject(value) && !A.isArray(value) && !R.has(value, UNSET_KEY)) ||
  A.some(members(value), ([, item]) => withUnsetMembersWouldAddAMember(item));

const isWellFormedSoRfc8785CanonicalizationIsTotal = (value: unknown): boolean =>
  P.isString(value)
    ? value.isWellFormed()
    : A.every(
        members(value),
        ([key, item]) => key.isWellFormed() && isWellFormedSoRfc8785CanonicalizationIsTotal(item)
      );

const wellFormedJson = Arbitrary.schema(S.Json).pipe(Arbitrary.filter(isWellFormedSoRfc8785CanonicalizationIsTotal));

const lineText = S.Literals(["a", " ", "\n", "\r", "\r\n", "{", "\u00e9"]).pipe(
  S.Array,
  Arbitrary.schema,
  Arbitrary.map(A.join(""))
);

const RealWebCryptoThroughCoreLayers = Layer.mergeAll(Digest.layerWebCrypto, SecureRandom.layerWebCrypto);
const syncDigest: JsoncDigest = sha256;

const roundTrips = <T, E>(name: string, schema: S.Codec<T, E>): void => {
  const encode = S.encodeEffect(schema);
  const decode = S.decodeEffect(schema);
  const equivalent = S.toEquivalence(schema);
  it.effect.prop(
    `${name}: decode(encode(x)) is x and decoding never fails`,
    [Arbitrary.schema(schema)],
    ([value]) =>
      Effect.gen(function* () {
        const encoded = yield* encode(value);
        const decoded = yield* decode(encoded);
        assertTrue(equivalent(decoded, value));
        const encoded3 = yield* encode(decoded);
        assert.deepStrictEqual(encoded3, encoded, "re-encoding the decoded value reproduces the encoded form");
      }),
    runs
  );
};

const parseJson = S.decodeEffect(S.fromJsonString(S.Json));
const encodeJson = S.encodeEffect(S.fromJsonString(S.Json));
const jsonEquivalent = S.toEquivalence(S.Json);

describe("fingerprint schemas", () => {
  roundTrips("JsoncCanonicalizeErrorCode", JsoncCanonicalizeErrorCode);
  roundTrips("JsoncCanonicalizeError", JsoncCanonicalizeError);
  roundTrips("JsoncCanonicalizeOptions", JsoncCanonicalizeOptions);
  roundTrips("JsoncTextHashOptions", JsoncTextHashOptions);
});

describe("fingerprint laws", () => {
  it.effect.prop(
    "canonicalize is idempotent through parse, faithful to the value, and blind to key order",
    [wellFormedJson],
    ([value]) =>
      Effect.gen(function* () {
        const canonical = yield* JsoncFingerprint.canonicalize(value);
        const parsed29 = yield* parseJson(canonical);
        const canonicalize19 = yield* JsoncFingerprint.canonicalize(parsed29);
        assert.strictEqual(canonicalize19, canonical);
        assertTrue(jsonEquivalent(parsed29, value));
        const canonicalize21 = yield* JsoncFingerprint.canonicalize(reverseKeys(value));
        assert.strictEqual(canonicalize21, canonical);
        const encoded = yield* encodeJson(value);
        const decoded = yield* parseJson(encoded);
        assertTrue(jsonEquivalent(parsed29, decoded));
      }),
    runs
  );

  it.effect.prop(
    "omitUndefinedMembers changes nothing on JSON and equals deleting the undefined members",
    [wellFormedJson],
    ([value]) =>
      Effect.gen(function* () {
        const omitting = JsoncCanonicalizeOptions.make({ omitUndefinedMembers: true });
        const canonical = yield* JsoncFingerprint.canonicalize(value);
        const unchanged = yield* JsoncFingerprint.canonicalize(value, omitting);
        assert.strictEqual(unchanged, canonical);
        const sparse = withUnsetMembers(value);
        const omitted = yield* JsoncFingerprint.canonicalize(sparse, omitting);
        assert.strictEqual(omitted, canonical);
        assert.strictEqual(
          Result.isFailure(JsoncFingerprint.canonicalizeResult(sparse)),
          withUnsetMembersWouldAddAMember(value)
        );
      }),
    runs
  );

  it.effect.prop(
    "normalizeEol is idempotent, leaves no carriage return, and changes nothing but line endings",
    [lineText],
    ([text]) =>
      Effect.gen(function* () {
        const normalized = JsoncFingerprint.normalizeEol(text);
        assert.strictEqual(JsoncFingerprint.normalizeEol(normalized), normalized);
        assertFalse(Str.includes("\r")(normalized));
        const withoutBreaks = Str.replaceAll(/[\r\n]/g, "");
        assert.strictEqual(withoutBreaks(normalized), withoutBreaks(text));
      }),
    runs
  );

  it.layer(RealWebCryptoThroughCoreLayers)("hashing with a Crypto layer", (it) => {
    it.effect.prop(
      "hash is hashText of the canonical text, agrees with hashResult, and ignores key order",
      [wellFormedJson],
      ([value]) =>
        Effect.gen(function* () {
          const digest = yield* JsoncFingerprint.hash(value);
          const canonicalize30 = yield* JsoncFingerprint.canonicalize(value);
          const hashText23 = yield* JsoncFingerprint.hashText(canonicalize30);
          assert.strictEqual(hashText23, digest);
          assertSuccess(JsoncFingerprint.hashResult(value, syncDigest), digest);
          const hash24 = yield* JsoncFingerprint.hash(reverseKeys(value));
          assert.strictEqual(hash24, digest);
        }),
      runs
    );

    it.effect.prop(
      "hashText with normalizeEol fingerprints every line-ending convention identically",
      [lineText],
      ([text]) =>
        Effect.gen(function* () {
          const normalize = JsoncTextHashOptions.make({ normalizeEol: true });
          const digest = yield* JsoncFingerprint.hashText(text, normalize);
          const hashText25 = yield* JsoncFingerprint.hashText(JsoncFingerprint.normalizeEol(text));
          assert.strictEqual(hashText25, digest);
          assertSuccess(JsoncFingerprint.hashTextResult(text, syncDigest, normalize), digest);
        }),
      runs
    );
  });
});
