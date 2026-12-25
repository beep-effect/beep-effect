/**
 * Extended Option utilities built on `effect/Option`.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { cast } from "effect/Function";
import * as R from "effect/Record";
import type * as O from "effect/Option";
import type { Simplify } from "type-fest";

type OptionStruct = Readonly<Record<string, O.Option<unknown>>>;

type GetSomesStruct<Self extends OptionStruct> = Simplify<
  Partial<{
    [K in keyof Self & string]: O.Option.Value<Self[K]>;
  }>
>;

/**
 * Compact a struct of `Option` values into an object containing only `Some`
 * fields.
 *
 * **Details**
 *
 * This mirrors `Record.getSomes` at runtime while preserving heterogeneous
 * per-key value types for object-constructor payloads.
 *
 * **Example** (Compact Option struct fields)
 *
 * ```ts
 * import * as O from "@beep/utils/Option"
 *
 * const props = O.getSomesStruct({
 *   id: O.some(1),
 *   name: O.none<string>(),
 * })
 *
 * console.log(props)
 * // { id: 1 }
 * ```
 *
 * @category filtering
 * @since 0.0.0
 */
export const getSomesStruct = <const Self extends OptionStruct>(self: Self): GetSomesStruct<Self> =>
  cast<Record<string, unknown>, GetSomesStruct<Self>>(R.getSomes(self));

/**
 * **Example** (Import Option helpers)
 *
 * ```ts
 * import * as O from "@beep/utils/Option"
 *
 * const value = O.some("beep")
 * console.log(value)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export * from "effect/Option";
