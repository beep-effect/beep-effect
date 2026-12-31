/**
 * JSON-string schema codec helpers for the repo CLI.
 *
 * **Details**
 *
 * Command groups repeatedly pair `S.decodeUnknownEffect(S.fromJsonString(X))`
 * with `S.encodeUnknownEffect(S.fromJsonString(X))` (13 such pairs in the Corpus
 * schemas alone). {@link JsonStringCodec} collapses that pair into one bundle so
 * a schema's JSON boundary is declared once, and {@link decodeOrFail} adds the
 * one combinator that turns a JSON `SchemaError` into a caller-owned domain
 * error at a boundary.
 *
 * The `effect/Schema` codec functions operate on already parsed values, not
 * JSON text, so this module is the JSON-string owner.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import type * as O from "effect/Option"
import * as S from "effect/Schema"

/**
 * Effect codecs for a schema's JSON-string boundary.
 *
 * - `Sch` — Schema whose decoded type crosses the JSON boundary.
 *
 * @category models
 */
export interface JsonStringCodec<Sch extends S.Codec<unknown, unknown>> {
  /**
   * Decode JSON text into the schema type, failing with a `SchemaError` on
   * malformed JSON or a schema mismatch.
   */
  readonly decode: (text: string) => Effect.Effect<Sch["Type"], S.SchemaError>
  /**
   * Decode JSON text into an `Option`, yielding `None` on any failure. Use at
   * soft boundaries where a malformed line is dropped rather than raised.
   */
  readonly decodeOption: (text: string) => O.Option<Sch["Type"]>
  /**
   * Encode the schema type into compact JSON text.
   */
  readonly encode: (value: Sch["Type"]) => Effect.Effect<string, S.SchemaError>
}

/**
 * Build the {@link JsonStringCodec} for a schema, collapsing the
 * decode/encode-through-`fromJsonString` pair into one value.
 *
 * - `schema` — Schema whose JSON-string boundary is declared.
 * - Result — Decode (`Effect`/`Option`) and encode helpers over JSON text.
 *
 * **Example** (Round-trip encode and decode)
 *
 * ```ts
 * import { JsonStringCodec } from "@beep/repo-cli-kit/schema/JsonCodec"
 * import * as Effect from "effect/Effect";
 * import * as S from "effect/Schema"
 *
 * const Point = S.Struct({ x: S.Finite, y: S.Finite })
 * const codec = JsonStringCodec(Point)
 * const roundTrip = codec.encode({ x: 1, y: 2 }).pipe(Effect.flatMap(codec.decode))
 * console.log(Effect.runSync(roundTrip))
 * ```
 *
 * @category constructors
 */
export const JsonStringCodec = <Sch extends S.Codec<unknown, unknown>>(schema: Sch): JsonStringCodec<Sch> => {
  const json = S.fromJsonString(schema)
  return {
    decode: S.decodeUnknownEffect(json),
    decodeOption: S.decodeUnknownOption(json),
    encode: S.encodeUnknownEffect(json)
  }
}

type JsonTextDecoder<Sch extends S.Codec<unknown, unknown>, E> = (text: string) => Effect.Effect<Sch["Type"], E>

/**
 * Decode JSON text through a schema, mapping any `SchemaError` to a caller-owned
 * error at the boundary.
 *
 * **Details**
 *
 * Dual: data-first `decodeOrFail(schema, toError)` or data-last
 * `decodeOrFail(toError)(schema)`.
 *
 * - `schema` — Schema to decode the JSON text into.
 * - `toError` — Maps a JSON/schema decode failure into the domain error.
 * - Result — A decoder from JSON text to the schema type in the caller's error channel.
 *
 * **Example** (Decode JSON with domain error)
 *
 * ```ts
 * import { decodeOrFail } from "@beep/repo-cli-kit/schema/JsonCodec"
 * import * as Effect from "effect/Effect";
 * import * as S from "effect/Schema"
 *
 * const Config = S.Struct({ port: S.Finite })
 * const decode = decodeOrFail(Config, (error) => new Error(`bad config: ${error.message}`))
 * console.log(Effect.runSync(decode('{ "port": 8080 }')))
 * ```
 *
 * @category combinators
 */
export const decodeOrFail: {
  <Sch extends S.Codec<unknown, unknown>, E>(
    toError: (error: S.SchemaError) => E
  ): (schema: Sch) => JsonTextDecoder<Sch, E>
  <Sch extends S.Codec<unknown, unknown>, E>(schema: Sch, toError: (error: S.SchemaError) => E): JsonTextDecoder<Sch, E>
} = dual(
  2,
  <Sch extends S.Codec<unknown, unknown>, E>(
    schema: Sch,
    toError: (error: S.SchemaError) => E
  ): JsonTextDecoder<Sch, E> => {
    const decode = S.decodeUnknownEffect(S.fromJsonString(schema))
    return (text) => decode(text).pipe(Effect.mapError(toError))
  }
)
