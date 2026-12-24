import { Sha256Hex, Sha256HexFromBytes } from "@beep/schema";
import { sha256 } from "@noble/hashes/sha2.js";
import * as Effect from "effect/Effect";
import * as Hex from "effect/encoding/Hex";
import { dual } from "effect/Function";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Struct from "effect/Struct";
import { canonicalJson, canonicalJsonResult } from "@/corpus/Canonical";
import type * as Digest from "effect/crypto/Digest";

const utf8Encoder = new TextEncoder();

const sha256CanonicalEffect = (value: unknown) =>
  Effect.fromResult(canonicalJsonResult(value)).pipe(
    Effect.flatMap((canonical) => S.decodeEffect(Sha256HexFromBytes)(utf8Encoder.encode(canonical)))
  );

/**
 * Hashes an already encoded JSON-compatible preimage with canonical key order.
 *
 * **Gotchas**
 *
 * Callers must schema-encode domain values before passing them here. Schema
 * refinements use this synchronous noble-hashes twin because checks cannot
 * require the Effect `Digest` service.
 *
 * **Example** (Hash an encoded preimage)
 *
 * ```ts
 * import { sha256CanonicalSync } from "@/schema/Digest"
 *
 * console.log(sha256CanonicalSync({ document: "example" }).length) // 64
 * ```
 *
 * @category encoding
 * @since 0.0.0
 */
export const sha256CanonicalSync = (value: unknown): Sha256Hex =>
  Sha256Hex.make(Hex.encode(sha256(utf8Encoder.encode(canonicalJson(value)))));

/**
 * Hashes an encoded preimage with canonical key order, returning a `Result`.
 *
 * **Details**
 *
 * The same bytes as {@link sha256CanonicalSync}. A preimage the canonical JSON
 * owner refuses (free text holding an unpaired surrogate, say) is an
 * `S.SchemaError` naming the owner's code and pointer, so content ids and
 * schema checks fail typed instead of throwing.
 *
 * **Example** (Refuse an unpaired surrogate without throwing)
 *
 * ```ts
 * import { sha256CanonicalResult } from "@/schema/Digest"
 * import * as Result from "effect/Result"
 *
 * console.log(Result.isSuccess(sha256CanonicalResult({ document: "example" }))) // true
 * console.log(Result.isFailure(sha256CanonicalResult({ document: "\ud800" }))) // true
 * ```
 *
 * @category encoding
 * @since 0.0.0
 */
export const sha256CanonicalResult = (value: unknown): Result.Result<Sha256Hex, S.SchemaError> =>
  Result.map(canonicalJsonResult(value), (canonical) =>
    Sha256Hex.make(Hex.encode(sha256(utf8Encoder.encode(canonical))))
  );

type DigestEffect<Type> = Type extends unknown
  ? (value: Type) => Effect.Effect<Sha256Hex, S.SchemaError, Digest.Digest>
  : never;

type DigestResult<Type> = [Type] extends [unknown] ? (value: Type) => Result.Result<Sha256Hex, S.SchemaError> : never;

/**
 * Encodes a schema value, canonicalizes its wire form, and hashes the result.
 *
 * **Example** (Build a content digest effect)
 *
 * ```ts
 * import { contentDigest } from "@/schema/Digest"
 * import * as Effect from "effect/Effect";
 * import * as S from "effect/Schema"
 *
 * const digest = contentDigest(S.Struct({ a: S.Number }))({ a: 1 })
 * console.log(Effect.isEffect(digest)) // true
 * ```
 *
 * @category encoding
 * @since 0.0.0
 */
export const contentDigest = <Type, Encoded>(schema: S.Codec<Type, Encoded, never, never>) =>
  Effect.fn("SemanticaSchema.contentDigest")((value: Type) =>
    S.encodeEffect(schema)(value).pipe(Effect.flatMap(sha256CanonicalEffect))
  );

/**
 * Encodes an object while omitting one wire field from the digest preimage.
 *
 * **Details**
 *
 * The field is removed only after schema encoding, so transforms and `Option`
 * wire forms remain part of the canonical preimage.
 *
 * **Example** (Exclude a self digest)
 *
 * ```ts
 * import { digestOmitting } from "@/schema/Digest"
 * import * as Effect from "effect/Effect";
 * import * as S from "effect/Schema"
 *
 * const Report = S.Struct({ value: S.Number, digest: S.String })
 * const digest = digestOmitting(Report, "digest")({ value: 1, digest: "pending" })
 * console.log(Effect.isEffect(digest)) // true
 * ```
 *
 * @category encoding
 * @since 0.0.0
 */
export const digestOmitting: {
  <Encoded extends object, Key extends keyof Encoded>(
    field: Key
  ): <Type>(schema: S.Codec<Type, Encoded, never, never>) => DigestEffect<Type>;
  <Type, Encoded extends object, Key extends keyof Encoded>(
    schema: S.Codec<Type, Encoded, never, never>,
    field: Key
  ): DigestEffect<Type>;
} = dual(
  2,
  <Type, Encoded extends object, Key extends keyof Encoded>(schema: S.Codec<Type, Encoded, never, never>, field: Key) =>
    Effect.fn("SemanticaSchema.digestOmitting")((value: Type) =>
      S.encodeEffect(schema)(value).pipe(
        Effect.map((encoded) => Struct.omit(encoded, [field])),
        Effect.flatMap(sha256CanonicalEffect)
      )
    )
);

/**
 * Synchronous noble-hashes twin used only by schema refinements.
 *
 * **Gotchas**
 *
 * Application workflows should use {@link contentDigest}; this form exists so
 * pure `Schema.check` predicates can verify content-addressed fields.
 *
 * **Example** (Inspect a synchronous digest result)
 *
 * ```ts
 * import { contentDigestSync } from "@/schema/Digest"
 * import * as Result from "effect/Result";
 * import * as S from "effect/Schema"
 *
 * const result = contentDigestSync(S.Struct({ a: S.Number }))({ a: 1 })
 * console.log(Result.isSuccess(result)) // true
 * ```
 *
 * @category encoding
 * @since 0.0.0
 */
export const contentDigestSync =
  <Type, Encoded>(schema: S.Codec<Type, Encoded, never, never>) =>
  (value: Type): Result.Result<Sha256Hex, S.SchemaError> =>
    Result.flatMap(S.encodeResult(schema)(value), sha256CanonicalResult);

/**
 * Synchronous field-omitting digest twin used by self-digest refinements.
 *
 * **Gotchas**
 *
 * Application workflows should use {@link digestOmitting}; this form is
 * reserved for pure schema checks.
 *
 * **Example** (Hash a report body without its digest)
 *
 * ```ts
 * import { digestOmittingSync } from "@/schema/Digest"
 * import * as Result from "effect/Result";
 * import * as S from "effect/Schema"
 *
 * const Report = S.Struct({ value: S.Number, digest: S.String })
 * const result = digestOmittingSync(Report, "digest")({ value: 1, digest: "pending" })
 * console.log(Result.isSuccess(result)) // true
 * ```
 *
 * @category encoding
 * @since 0.0.0
 */
export const digestOmittingSync: {
  <Encoded extends object, Key extends keyof Encoded>(
    field: Key
  ): <Type>(schema: S.Codec<Type, Encoded, never, never>) => DigestResult<Type>;
  <Type, Encoded extends object, Key extends keyof Encoded>(
    schema: S.Codec<Type, Encoded, never, never>,
    field: Key
  ): DigestResult<Type>;
} = dual(
  2,
  <Type, Encoded extends object, Key extends keyof Encoded>(schema: S.Codec<Type, Encoded, never, never>, field: Key) =>
    (value: Type): Result.Result<Sha256Hex, S.SchemaError> =>
      Result.flatMap(S.encodeResult(schema)(value), (encoded) => sha256CanonicalResult(Struct.omit(encoded, [field])))
);

/**
 * Hashes exact UTF-8 text without JSON quoting for digest refinements.
 *
 * **Example** (Hash exact response text)
 *
 * ```ts
 * import { sha256TextSync } from "@/schema/Digest"
 *
 * console.log(sha256TextSync("response").length) // 64
 * ```
 *
 * @category encoding
 * @since 0.0.0
 */
export const sha256TextSync = (text: string): Sha256Hex => Sha256Hex.make(Hex.encode(sha256(utf8Encoder.encode(text))));
