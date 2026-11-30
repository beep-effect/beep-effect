/**
 * Shared utilities for Effect Schema adapters.
 *
 * The assertion adapter `compileAssertion` was removed (2026-11-29): an `asserts` function can only fail by throwing.
 * Use `S.is(schema)` to narrow, or `S.decodeUnknownResult(S.toType(schema))` for the typed issue.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { dual } from "effect/Function";
import * as S from "effect/Schema";

/**
 * Overloads of a text-format composer built by {@link makeTextDecodeTo}.
 *
 * **Details**
 *
 * Data-first `(target, options?)` and data-last `(options?)(target)` both
 * yield a codec that decodes source text straight into the target's type. The
 * composer is generic over the target schema itself, not over a `Codec<T, E>`
 * view of it, so an `S.Opaque` class keeps its branded `Type` through the
 * composition (a `Codec` view would widen it to the underlying struct).
 *
 * **Example** (Type a text-format composer)
 *
 * ```ts
 * import type { TextDecodeTo } from "@beep/utils/Schema"
 * import { makeTextDecodeTo } from "@beep/utils/Schema"
 * import * as Result from "effect/Result"
 * import * as S from "effect/Schema"
 *
 * const json: TextDecodeTo<undefined> = makeTextDecodeTo(() => S.fromJsonString(S.Unknown))
 *
 * console.log(Result.getOrThrow(S.decodeResult(json(S.Struct({ port: S.Finite })))('{"port":3000}'))) // { port: 3000 }
 * ```
 *
 * @typeParam Options - The text format's parse options.
 * @category type-level
 * @since 0.0.0
 */
export type TextDecodeTo<Options> = {
  <Target extends S.Top>(
    target: Target,
    options?: Options
  ): S.Codec<Target["Type"], string, Target["DecodingServices"], Target["EncodingServices"]>;
  (
    options?: Options
  ): <Target extends S.Top>(
    target: Target
  ) => S.Codec<Target["Type"], string, Target["DecodingServices"], Target["EncodingServices"]>;
};

/**
 * Builds the dual `schema` composer of a text format from its string codec.
 *
 * **Details**
 *
 * Each call of the returned composer builds `fromString(options)` and pipes it
 * through `S.decodeTo(target)`, so a text format (JSONC, YAML, ...) exposes
 * one composition instead of restating the dual plumbing. A call is
 * data-first when its first argument is a schema.
 *
 * **Gotchas**
 *
 * Every call composes a fresh schema; bind the result to a constant.
 *
 * **Example** (Compose JSON text with a domain schema)
 *
 * ```ts
 * import { makeTextDecodeTo } from "@beep/utils/Schema"
 * import * as Result from "effect/Result"
 * import * as S from "effect/Schema"
 *
 * const fromJson = makeTextDecodeTo((_options?: undefined) => S.fromJsonString(S.Unknown))
 * const Config = S.Struct({ port: S.Finite })
 *
 * console.log(Result.getOrThrow(S.decodeResult(fromJson(Config))('{"port":3000}'))) // { port: 3000 }
 * console.log(Result.getOrThrow(S.decodeResult(fromJson()(Config))('{"port":8080}'))) // { port: 8080 }
 * ```
 *
 * @typeParam Options - The text format's parse options.
 * @param fromString - Builds the format's `string -> unknown` codec for the given options.
 * @returns The dual composer of text and target schemas.
 * @category constructors
 * @since 0.0.0
 */
export const makeTextDecodeTo = <Options>(
  fromString: (options?: Options) => S.Codec<unknown, string>
): TextDecodeTo<Options> =>
  dual(
    (args) => S.isSchema(args[0]),
    <Target extends S.Top>(
      target: Target,
      options?: Options
    ): S.Codec<Target["Type"], string, Target["DecodingServices"], Target["EncodingServices"]> =>
      fromString(options).pipe(S.decodeTo(target))
  );
