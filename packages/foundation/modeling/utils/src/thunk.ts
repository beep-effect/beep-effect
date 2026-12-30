/**
 * A module containing utilities which return thunks of data
 * @since 0.0.0
 * @packageDocumentation
 */

import * as Effect from "effect/Effect"

import * as R from "./Record.ts"

type LazyArg<A> = () => A

/**
 * Creates a thunk that always returns the provided value.
 *
 * **Example** (Constant value thunk)
 *
 * ```ts
 * import { thunk } from "@beep/utils/thunk"
 *
 * const getFortyTwo = thunk(42)
 * const value = getFortyTwo()
 * // 42
 *
 * console.log(value)
 * ```
 *
 * @category constructors
 */
export const thunk =
  <A>(value: A): LazyArg<A> =>
  () =>
    value

/**
 * A thunk that always yields `null`.
 *
 * **Example** (Always returns null)
 *
 * ```ts
 * import { thunkNull } from "@beep/utils/thunk"
 *
 * const value = thunkNull()
 * // null
 *
 * console.log(value)
 * ```
 *
 * @category utilities
 */
export const thunkNull = thunk(null)

/**
 * A thunk that always yields `undefined`.
 *
 * **Example** (Always returns undefined)
 *
 * ```ts
 * import { thunkUndefined } from "@beep/utils/thunk"
 *
 * const value = thunkUndefined()
 * // undefined
 *
 * console.log(value)
 * ```
 *
 * @category utilities
 */
export const thunkUndefined = thunk(undefined)

/**
 * A thunk that always yields `true`.
 *
 * **Example** (Always returns true)
 *
 * ```ts
 * import { thunkTrue } from "@beep/utils/thunk"
 *
 * const value = thunkTrue()
 * // true
 *
 * console.log(value)
 * ```
 *
 * @category utilities
 */
export const thunkTrue = thunk<true>(true)

/**
 * A thunk that always yields `false`.
 *
 * **Example** (Always returns false)
 *
 * ```ts
 * import { thunkFalse } from "@beep/utils/thunk"
 *
 * const value = thunkFalse()
 * // false
 *
 * console.log(value)
 * ```
 *
 * @category utilities
 */
export const thunkFalse = thunk<false>(false)

/**
 * A thunk that always yields the empty string.
 *
 * **Example** (Always returns empty string)
 *
 * ```ts
 * import { thunkEmptyStr } from "@beep/utils/thunk"
 *
 * const value = thunkEmptyStr()
 * // ""
 *
 * console.log(value)
 * ```
 *
 * @category utilities
 */
export const thunkEmptyStr = thunk<"">("")

/**
 * A thunk that always yields `0`.
 *
 * **Example** (Always returns zero)
 *
 * ```ts
 * import { thunk0 } from "@beep/utils/thunk"
 *
 * const value = thunk0()
 * // 0
 *
 * console.log(value)
 * ```
 *
 * @category utilities
 */
export const thunk0 = thunk<0>(0)

/**
 * A thunk that returns `Effect.void`.
 *
 * **Example** (Thunk of Effect.void)
 *
 * ```ts
 * import { thunkEffectVoid } from "@beep/utils/thunk"
 *
 * const eff = thunkEffectVoid()
 *
 * console.log(eff)
 * ```
 *
 * Constructing the thunk needs no services. It returns `Effect.void` for the caller to run later.
 *
 * @category utilities
 */
export const thunkEffectVoid = (..._: ReadonlyArray<unknown>) => Effect.void

/**
 * Returns a thunk that yields an empty record.
 *
 * **Example** (Empty typed record thunk)
 *
 * ```ts
 * import { thunkEmptyRecord } from "@beep/utils/thunk"
 *
 * const rec = thunkEmptyRecord<string, number>()
 *
 * console.log(rec)
 * ```
 *
 * @category constructors
 */
export const thunkEmptyRecord = <K extends string | symbol = never, V = never>() => R.empty<K, V>()
