/**
 * Shared runtime utilities for beep.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

/**
 * Core `effect/Function` combinators for data flow and argument-order adaptation.
 *
 * @category utilities
 * @since 0.0.0
 */
export { dual, flip, flow, identity, pipe } from "effect/Function";
/**
 * Array utilities extending `effect/Array` with non-empty variants.
 *
 * **Example** (Make readonly non-empty array)
 *
 * ```ts
 * import * as A from "@beep/utils/Array"
 *
 * const values = A.makeReadonly("beep")
 * console.log(values)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export * as A from "./Array.ts";
/**
 * Boolean utilities re-exported from `effect/Boolean`.
 *
 * **Example** (Import Boolean utilities)
 *
 * ```ts
 * import * as Bool from "@beep/utils/Bool"
 *
 * console.log(Bool)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export * as Bool from "./Bool.ts";
/**
 * Equality utilities extending `effect/Equal`.
 *
 * **Example** (Compare values for equality)
 *
 * ```ts
 * import * as Eq from "@beep/utils/Equal"
 *
 * const equals = Eq.equals(42)(42)
 * console.log(equals)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export * as Eq from "./Equal.ts";
/**
 * Error combinators for dual `Effect.mapError` wrappers.
 *
 * **Example** (Map failure to custom error)
 *
 * ```ts
 * import * as Err from "@beep/utils/Errors"
 * import * as Effect from "effect/Effect";
 *
 * class MyError {
 *   readonly message: string
 *
 *   constructor(message: string) {
 *     this.message = message
 *   }
 * }
 *
 * const mapMyError = Err.mapToError((message: string) => new MyError(message))
 * const error = Effect.runSync(Effect.flip(mapMyError(Effect.fail("raw"), "Mapped failure.")))
 *
 * console.log(error.message)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export * as Err from "./Errors.ts";
/**
 * File-system helpers: synchronous, layer-free `Effect` wrappers over
 * `node:fs` (`appendFileSync`, `existsSync`, `rmSync`, `renameSync`,
 * `readdirSync`, `statSync`) plus the async watch helper `makeWaitForFile`.
 *
 * **Example** (Check path exists sync)
 *
 * ```ts
 * import * as Effect from "effect/Effect";
 * import * as FileSystem from "@beep/utils/FileSystem"
 *
 * console.log(Effect.runSync(FileSystem.existsSync(".")))
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export * as FileSystem from "./FileSystem.ts";
/**
 * Host process platform and architecture references.
 *
 * **Example** (Read the current platform)
 *
 * ```ts
 * import { currentHostPlatform } from "@beep/utils/HostProcess"
 *
 * console.log(typeof currentHostPlatform) // "string"
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export * from "./HostProcess.ts";
/**
 * HTML escaping helpers.
 *
 * **Example** (Escape HTML special characters)
 *
 * ```ts
 * import * as Html from "@beep/utils/Html"
 *
 * const escaped = Html.escapeHtml("<strong>beep</strong>")
 * console.log(escaped)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export * as Html from "./Html.ts";
/**
 * Number utilities extending `effect/Number`.
 *
 * **Example** (Add two numbers)
 *
 * ```ts
 * import * as N from "@beep/utils/Number"
 *
 * const total = N.sum(40, 2)
 * console.log(total)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export * as N from "./Number.ts";
/**
 * Option utilities extending `effect/Option`.
 *
 * **Example** (Create Option some value)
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
export * as O from "./Option.ts";
/**
 * Predicate utilities extending `effect/Predicate`.
 *
 * **Example** (Test object predicate)
 *
 * ```ts
 * import * as P from "@beep/utils/Predicate"
 *
 * const object = P.isObject({ ok: true })
 * console.log(object)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export * as P from "./Predicate.ts";
/**
 * Record utilities extending `effect/Record` with a prototype-safe property writer.
 *
 * **Example** (Convert record to entries)
 *
 * ```ts
 * import * as R from "@beep/utils/Record"
 *
 * const entries = R.toEntries({ id: 1, name: "Ada" })
 * console.log(entries)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export * as R from "./Record.ts";
/**
 * String utilities extending `effect/String` with type-preserving prefixes and case conversions.
 *
 * **Example** (Convert string to kebab-case)
 *
 * ```ts
 * import * as Str from "@beep/utils/Str"
 *
 * const name = Str.kebabCase("beepEffect")
 * console.log(name)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export * as Str from "./Str.ts";
/**
 * Struct utilities extending `effect/Struct` with typed string-key entries.
 *
 * **Example** (List struct object keys)
 *
 * ```ts
 * import * as Struct from "@beep/utils/Struct"
 *
 * const keys = Struct.keys({ id: 1, name: "Ada" })
 * console.log(keys)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export * as Struct from "./Struct.ts";
/**
 * Plain-text formatting helpers.
 *
 * **Example** (Join lines of text)
 *
 * ```ts
 * import * as Text from "@beep/utils/Text"
 *
 * const text = Text.joinLines(["alpha", "beta"])
 * console.log(text)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export * as Text from "./Text.ts";
/**
 * thunk constants (`thunkTrue`, `thunkNull`, etc.).
 *
 * **Example** (Call thunkTrue constant)
 *
 * ```ts
 * import { thunkTrue } from "@beep/utils/thunk"
 *
 * const value = thunkTrue()
 * console.log(value)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export * from "./thunk.ts";
