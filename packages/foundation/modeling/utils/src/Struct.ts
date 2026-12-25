/**
 * Struct helpers for typed string-key entries and keys.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { cast, pipe } from "effect/Function";
import * as EffectStruct from "effect/Struct";
import * as A from "./Array.ts";
import type { Simplify } from "type-fest";

type EntryValue<E extends readonly [PropertyKey, unknown], P extends E[0]> = E extends readonly [
  infer K extends PropertyKey,
  infer V,
]
  ? P extends K
    ? V
    : never
  : never;

type FromEntries<E extends readonly [PropertyKey, unknown]> = Simplify<{
  [P in E[0]]: EntryValue<E, P>;
}>;

const isBlockedObjectKey = (key: PropertyKey): boolean =>
  key === "__proto__" || key === "constructor" || key === "prototype";

/**
 * A single `[key, value]` pair for a string key of `T`, preserving per-key correlation.
 *
 * **Example** (Correlated key-value entry)
 *
 * ```ts
 * import type { StringKeyEntry } from "@beep/utils/Struct"
 *
 * type Entry = StringKeyEntry<{ readonly host: string; readonly port: number }>
 * const useEntry = (entry: Entry) => entry[0]
 * console.log(useEntry)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type StringKeyEntry<T> = { [K in keyof T & string]: [K, T[K]] }[keyof T & string];

/**
 * An array of `[key, value]` pairs for all string keys of `T`, preserving per-key correlation.
 *
 * **Details**
 *
 * Unlike type-fest's `Entries<T>`, this narrows each entry so that the value type
 * is correlated with its key — `["a", string] | ["b", number]` rather than
 * `["a" | "b", string | number]`.
 *
 * **Example** (Correlated string key entries)
 *
 * ```ts
 * import type { StringKeyEntries } from "@beep/utils/Struct"
 *
 * type Entries = StringKeyEntries<{ readonly host: string; readonly port: number }>
 * const entries: Entries = [["host", "localhost"], ["port", 3000]]
 * console.log(entries)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type StringKeyEntries<T> = Array<StringKeyEntry<T>>;

/**
 * Retrieves the entries (key-value pairs) of an object, where keys are strings,
 * in a type-safe manner. Symbol keys are excluded from the result.
 *
 * **Details**
 *
 * Each entry preserves per-key correlation: for `{ a: string; b: number }`,
 * the return type is `Array<["a", string] | ["b", number]>` rather than
 * `Array<["a" | "b", string | number]>`.
 *
 * **Example** (Type-safe string key entries)
 *
 * ```ts
 * import * as Struct from "@beep/utils/Struct"
 *
 * const c = Symbol("c")
 * const value = { a: "foo", b: 1, [c]: true }
 *
 * const pairs: Array<["a", string] | ["b", number]> = Struct.entries(value)
 * const first = pairs[0]
 *
 * console.log(first)
 * ```
 *
 * @category getters
 * @since 0.0.0
 */
export const entries = <const R extends object>(obj: R): StringKeyEntries<R> =>
  cast<Array<readonly [keyof R & string, R[keyof R & string]]>, StringKeyEntries<R>>(
    pipe(
      EffectStruct.keys(obj),
      A.map((key): readonly [keyof R & string, R[keyof R & string]] => [key, obj[key]])
    )
  );

/**
 * Returns the string keys of an object in a type-safe manner.
 *
 * **Details**
 *
 * Symbol keys are excluded from the result.
 *
 * **Example** (Type-safe string keys)
 *
 * ```ts
 * import * as Struct from "@beep/utils/Struct"
 *
 * const config = { host: "localhost", port: 3000 }
 *
 * const result = Struct.keys(config)
 * // ["host", "port"]
 *
 * console.log(result)
 * ```
 *
 * @category getters
 * @since 0.0.0
 */
export const keys = <const R extends object>(obj: R): Array<keyof R & string> => EffectStruct.keys(obj);

/**
 * Type-safe `Object.fromEntries` that preserves per-key value types.
 *
 * **Details**
 *
 * Accepts an iterable of `[key, value]` pairs and produces an object
 * whose type is the simplified union of all entries.
 *
 * **Example** (Object from typed entries)
 *
 * ```ts
 * import * as Struct from "@beep/utils/Struct"
 *
 * const entries: ReadonlyArray<readonly ["host", "localhost"] | readonly ["port", 3000]> = [
 *   ["host", "localhost"],
 *   ["port", 3000],
 * ]
 *
 * const obj = Struct.fromEntries(entries)
 * // { host: "localhost", port: 3000 }
 *
 * console.log(obj)
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const fromEntries = <const E extends readonly [PropertyKey, unknown]>(entries: Iterable<E>): FromEntries<E> => {
  const out: Record<PropertyKey, unknown> = {};

  for (const [key, value] of entries) {
    Reflect.defineProperty(out, key, {
      configurable: true,
      enumerable: !isBlockedObjectKey(key),
      value,
      writable: true,
    });
  }

  return cast<Record<PropertyKey, unknown>, FromEntries<E>>(out);
};

/**
 * **Example** (Import effect Struct helpers)
 *
 * ```ts
 * import * as Struct from "@beep/utils/Struct"
 *
 * console.log(Struct)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export * from "effect/Struct";
