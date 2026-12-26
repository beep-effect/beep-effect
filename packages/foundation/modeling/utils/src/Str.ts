/**
 * String helpers for type-preserving prefixes, suffixes, case conversion, and
 * predicates.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { cast, dual } from "effect/Function";
import * as P from "effect/Predicate";
import * as Regex from "effect/RegExp";
import * as Str from "effect/String";
import type * as Ordering from "effect/Ordering";
import type * as TF from "type-fest";

/**
 * Compare two strings for equality with data-first and data-last call forms.
 *
 * **Details**
 *
 * This is the canonical string-specific equivalence helper for reusable code.
 * Use `S.toEquivalence(schema)` when comparing values whose equality
 * should be derived from a named schema.
 *
 * **Example** (Call `equivalence`)
 *
 * ```ts
 * import { pipe } from "effect/Function";
 * import * as Str from "@beep/utils/Str"
 *
 * const same = Str.equivalence("docs", "docs")
 * const piped = pipe("docs", Str.equivalence("tests"))
 *
 * console.log(same)
 * console.log(piped)
 * ```
 *
 * @category predicates
 * @since 0.0.0
 */
export const equivalence: {
  (self: string, that: string): boolean;
  (that: string): (self: string) => boolean;
} = dual(2, Str.Equivalence);

/**
 * Ascending lexicographic order for strings.
 *
 * **Details**
 *
 * The data-first signature is `Order.Order<string>`, so `orderAsc` stays usable
 * wherever an `effect/Order` comparator is expected. The data-last signature
 * partially applies `that` for pipeable comparisons.
 *
 * **Example** (Call `orderAsc`)
 *
 * ```ts
 * import { pipe } from "effect/Function";
 * import * as A from "@beep/utils/Array"
 * import * as Str from "@beep/utils/Str"
 *
 * const sorted = A.sort(["b", "a"], Str.orderAsc)
 * const compared = pipe("a", Str.orderAsc("b"))
 *
 * console.log(sorted)
 * console.log(compared)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const orderAsc: {
  (that: string): (self: string) => Ordering.Ordering;
  (self: string, that: string): Ordering.Ordering;
} = dual(2, Str.Order);

/**
 * Selects the template-literal result of {@link prefix}.
 *
 * **Details**
 *
 * Spelled as a deferred conditional alias so the data-first and data-last
 * signatures of {@link prefix} share a single named return type. Every concrete
 * instantiation resolves back to the corresponding concatenated template-literal type.
 *
 * @category type-level
 * @since 0.0.0
 */
export type Prefixed<Pre extends string, S extends string> = Pre extends string ? `${Pre}${S}` : never;

/**
 * Prepends `prefix` to a string, preserving template-literal types.
 *
 * **Details**
 *
 * Supports both data-first and data-last calling conventions.
 *
 * **Example** (Call `prefix`)
 *
 * ```ts
 * import { pipe } from "effect/Function";
 * import * as Str from "@beep/utils/Str"
 *
 * // Data-first
 * const prefixed = Str.prefix("world", "hello-")
 * // "hello-world"
 *
 * // Data-last (pipeable)
 * const piped = pipe("bar", Str.prefix("foo-"))
 * // "foo-bar"
 *
 * console.log(prefixed)
 * console.log(piped)
 * ```
 *
 * @category combinators
 * @since 0.0.0
 */
export const prefix: {
  <const Pre extends string>(prefix: Pre): <S extends string>(str: S) => Prefixed<Pre, S>;
  <const Pre extends string, const S extends string>(prefix: Pre): (str: S) => Prefixed<Pre, S>;
  <const Pre extends string, const S extends string>(str: S, prefix: Pre): Prefixed<Pre, S>;
} = dual(
  2,
  <const Pre extends string, const S extends string>(str: S, prefix: Pre): Prefixed<Pre, S> =>
    cast(`${prefix}${str}` as const)
);

/**
 * Selects the template-literal result of {@link postfix}.
 *
 * **Details**
 *
 * Spelled as a deferred conditional alias so the data-first and data-last
 * signatures of {@link postfix} share a single named return type. Every
 * concrete instantiation resolves back to the corresponding concatenated template-literal type.
 *
 * @category type-level
 * @since 0.0.0
 */
export type Postfixed<S extends string, Post extends string> = Post extends string ? `${S}${Post}` : never;

/**
 * Appends `postfix` to a string, preserving template-literal types.
 *
 * **Details**
 *
 * Supports both data-first and data-last calling conventions.
 *
 * **Example** (Call `postfix`)
 *
 * ```ts
 * import { pipe } from "effect/Function";
 * import * as Str from "@beep/utils/Str"
 *
 * // Data-first
 * const suffixed = Str.postfix("hello", "-world")
 * // "hello-world"
 *
 * // Data-last (pipeable)
 * const piped = pipe("foo", Str.postfix("-bar"))
 * // "foo-bar"
 *
 * console.log(suffixed)
 * console.log(piped)
 * ```
 *
 * @category combinators
 * @since 0.0.0
 */
export const postfix: {
  <const Post extends string>(postfix: Post): <S extends string>(str: S) => Postfixed<S, Post>;
  <const Post extends string, const S extends string>(postfix: Post): (str: S) => Postfixed<S, Post>;
  <const Post extends string, const S extends string>(str: S, postfix: Post): Postfixed<S, Post>;
} = dual(
  2,
  <const Post extends string, const S extends string>(str: S, postfix: Post): Postfixed<S, Post> =>
    cast(`${str}${postfix}` as const)
);

/**
 * Converts a string to `snake_case` with a type-level `SnakeCase` return.
 *
 * **Example** (Call `snakeCase`)
 *
 * ```ts
 * import * as Str from "@beep/utils/Str"
 *
 * const value = Str.snakeCase("myCoolName")
 * // "my_cool_name"
 * console.log(value)
 * ```
 *
 * @category combinators
 * @since 0.0.0
 */
export const snakeCase = <const TStr extends string>(str: TStr): TF.SnakeCase<TStr> => cast(Str.snakeCase(str));

/**
 * Converts a string to `kebab-case` with a type-level `KebabCase` return.
 *
 * **Example** (Call `kebabCase`)
 *
 * ```ts
 * import * as Str from "@beep/utils/Str"
 *
 * const value = Str.kebabCase("myCoolName")
 * // "my-cool-name"
 * console.log(value)
 * ```
 *
 * @category combinators
 * @since 0.0.0
 */
export const kebabCase = <const TStr extends string>(str: TStr): TF.KebabCase<TStr> => cast(Str.kebabCase(str));

/**
 * Converts a string to `PascalCase` with a type-level `PascalCase` return.
 *
 * **Example** (Call `pascalCase`)
 *
 * ```ts
 * import * as Str from "@beep/utils/Str"
 *
 * const value = Str.pascalCase("my_cool_name")
 * // "MyCoolName"
 * console.log(value)
 * ```
 *
 * @category combinators
 * @since 0.0.0
 */
export const pascalCase = <const TStr extends string>(str: TStr): TF.PascalCase<TStr> => cast(Str.pascalCase(str));

/**
 * Converts a `snake_case` string to `PascalCase` at both type and value level.
 *
 * **Example** (Call `snakeToPascal`)
 *
 * ```ts
 * import * as Str from "@beep/utils/Str"
 *
 * const value = Str.snakeToPascal("my_cool_name")
 * // "MyCoolName"
 * console.log(value)
 * ```
 *
 * @category combinators
 * @since 0.0.0
 */
export const snakeToPascal = <const TStr extends TF.SnakeCase<string>>(str: TStr): TF.PascalCase<TStr> =>
  cast(Str.snakeToPascal(str));

/**
 * Type-narrowing predicate that checks whether a string starts with `searchString`.
 *
 * **Details**
 *
 * Narrows the type to a string with the requested prefix on success. Supports
 * both data-first and data-last calling conventions.
 *
 * **Example** (Call `startsWith`)
 *
 * ```ts
 * import { pipe } from "effect/Function";
 * import * as Str from "@beep/utils/Str"
 *
 * const direct = Str.startsWith("hello-world", "hello")
 * const piped = pipe("hello-world", Str.startsWith("hello"))
 *
 * console.log(direct)
 * console.log(piped)
 * ```
 *
 * @category predicates
 * @since 0.0.0
 */
export const startsWith: {
  <const SearchString extends string>(
    searchString: SearchString
  ): <const TStr extends string>(str: TStr) => str is TStr & `${SearchString}${string}`;
  <const TStr extends string, const SearchString extends string>(
    str: TStr,
    searchString: SearchString
  ): str is TStr & `${SearchString}${string}`;
} = dual(
  2,
  <const TStr extends string, const SearchString extends string>(
    str: TStr,
    searchString: SearchString
  ): str is TStr & `${SearchString}${string}` => Str.startsWith(searchString)(str)
);

/**
 * Type-narrowing predicate that checks whether a string ends with `searchString`.
 *
 * **Details**
 *
 * Narrows the type to a string with the requested suffix on success. Supports
 * both data-first and data-last calling conventions.
 *
 * **Example** (Call `endsWith`)
 *
 * ```ts
 * import { pipe } from "effect/Function";
 * import * as Str from "@beep/utils/Str"
 *
 * const direct = Str.endsWith("hello-world", "world")
 * const piped = pipe("hello-world", Str.endsWith("world"))
 *
 * console.log(direct)
 * console.log(piped)
 * ```
 *
 * @category predicates
 * @since 0.0.0
 */
export const endsWith: {
  <const SearchString extends string>(
    searchString: SearchString
  ): <const TStr extends string>(str: TStr) => str is TStr & `${string}${SearchString}`;
  <const TStr extends string, const SearchString extends string>(
    str: TStr,
    searchString: SearchString
  ): str is TStr & `${string}${SearchString}`;
} = dual(
  2,
  <const TStr extends string, const SearchString extends string>(
    str: TStr,
    searchString: SearchString
  ): str is TStr & `${string}${SearchString}` => Str.endsWith(searchString)(str)
);

/**
 * Type-narrowing predicate that checks whether a string contains `searchString`.
 *
 * **Details**
 *
 * Narrows the type to a string that contains the searched substring on
 * success. Supports both data-first and data-last calling conventions.
 *
 * **Example** (Call `contains`)
 *
 * ```ts
 * import { pipe } from "effect/Function";
 * import * as Str from "@beep/utils/Str"
 *
 * // Data-first
 * const result = Str.contains("hello world", "lo wo")
 * // true
 *
 * // Data-last (pipeable)
 * const piped = pipe("hello world", Str.contains("xyz"))
 * // false
 *
 * console.log(result)
 * console.log(piped)
 * ```
 *
 * @category predicates
 * @since 0.0.0
 */
export const contains: {
  <const SearchString extends string>(
    searchString: SearchString
  ): <const TStr extends string>(str: TStr) => str is TStr & `${string}${SearchString}${string}`;
  <const TStr extends string, const SearchString extends string>(
    str: TStr,
    searchString: SearchString
  ): str is TStr & `${string}${SearchString}${string}`;
} = dual(
  2,
  <const TStr extends string, const SearchString extends string>(
    str: TStr,
    searchString: SearchString
  ): str is TStr & `${string}${SearchString}${string}` => Str.includes(searchString)(str)
);

/**
 * Repeats a string `count` times with a type-level `StringRepeat` return.
 *
 * **Details**
 *
 * Supports both data-first and data-last calling conventions.
 *
 * **Example** (Call `repeat`)
 *
 * ```ts
 * import { pipe } from "effect/Function";
 * import * as Str from "@beep/utils/Str"
 *
 * // Data-first
 * const result = Str.repeat("ha", 3)
 * // "hahaha"
 *
 * // Data-last (pipeable)
 * const piped = pipe("na", Str.repeat(2))
 * // "nana"
 *
 * console.log(result)
 * console.log(piped)
 * ```
 *
 * @category combinators
 * @since 0.0.0
 */
export const repeat: {
  <const Count extends number>(
    count: Count
  ): <const Input extends string>(self: Input) => TF.StringRepeat<Input, Count>;
  <const Input extends string, const Count extends number>(self: Input, count: Count): TF.StringRepeat<Input, Count>;
} = dual(
  2,
  <const Input extends string, const Count extends number>(self: Input, count: Count): TF.StringRepeat<Input, Count> =>
    cast(Str.repeat(count)(self))
);

/**
 * The RegExp a callback replace runs. `String.prototype.replace` hands a RegExp
 * search to `RegExp.prototype[Symbol.replace]`; a string search becomes an
 * escaped RegExp, which matches literally and passes the replacer the same
 * `(match, offset, string)` arguments.
 */
const searchPattern = (searchValue: string | RegExp, flags: string): RegExp =>
  P.isString(searchValue) ? new RegExp(Regex.escape(searchValue), flags) : searchValue;

/**
 * The global RegExp `replaceAllWith` runs: a string search matches literally,
 * and a non-global RegExp is copied with the `g` flag added (its other flags,
 * sticky included, are kept) where native `replaceAll` would throw a `TypeError`.
 */
const globalSearchPattern = (searchValue: string | RegExp): RegExp => {
  if (P.isString(searchValue)) return searchPattern(searchValue, "g");
  return searchValue.global ? searchValue : new RegExp(searchValue, `${searchValue.flags}g`);
};

/**
 * Replaces the first occurrence of `searchValue` using a callback replacer.
 *
 * **Details**
 *
 * Supports both data-first and data-last calling conventions. Use this helper
 * for native `replace` callback sites that cannot be expressed with
 * `Str.replace(searchValue, replacement)`.
 *
 * **Example** (Call `replaceWith`)
 *
 * ```ts
 * import * as Str from "@beep/utils/Str"
 * import { pipe } from "effect/Function";
 * const replaced = Str.replaceWith("beep", (match) => Str.toUpperCase(match))("hello beep")
 * const piped = pipe("hello beep", Str.replaceWith("beep", (match) => Str.toUpperCase(match)))
 *
 * console.log(replaced)
 * console.log(piped)
 * ```
 *
 * @category combinators
 * @since 0.0.0
 */
export const replaceWith: {
  (
    searchValue: string | RegExp,
    replacer: (substring: string, ...args: ReadonlyArray<unknown>) => string
  ): (self: string) => string;
  (
    self: string,
    searchValue: string | RegExp,
    replacer: (substring: string, ...args: ReadonlyArray<unknown>) => string
  ): string;
} = dual(
  3,
  (
    self: string,
    searchValue: string | RegExp,
    replacer: (substring: string, ...args: ReadonlyArray<unknown>) => string
  ): string => searchPattern(searchValue, "")[Symbol.replace](self, replacer)
);

/**
 * Replaces every occurrence of `searchValue` using a callback replacer.
 *
 * **Details**
 *
 * Supports both data-first and data-last calling conventions. Use this helper
 * for native `replaceAll` callback sites that cannot be expressed with
 * `Str.replaceAll(searchValue, replacement)`.
 *
 * **Gotchas**
 *
 * A non-global RegExp is copied with the `g` flag added, where native
 * `replaceAll` throws a `TypeError`, and the copy keeps every other flag. A
 * plain RegExp then replaces every match; a sticky one (`y`) stays anchored
 * and replaces only the run of matches from index 0, exactly as native
 * `replaceAll` does with a `gy` RegExp. The caller's RegExp, including its
 * `lastIndex`, is left untouched in that case. The
 * string-replacement form `Str.replaceAll` (re-exported from `effect/String`)
 * keeps native behaviour and still throws a `TypeError` for a non-global RegExp.
 *
 * **Example** (Call `replaceAllWith`)
 *
 * ```ts
 * import * as Str from "@beep/utils/Str"
 * import { pipe } from "effect/Function";
 * const replaced = Str.replaceAllWith(/beep/g, (match) => Str.toUpperCase(match))("beep beep")
 * const piped = pipe("beep beep", Str.replaceAllWith(/beep/g, (match) => Str.toUpperCase(match)))
 *
 * console.log(replaced)
 * console.log(piped)
 * ```
 *
 * @category combinators
 * @since 0.0.0
 */
export const replaceAllWith: {
  (
    searchValue: string | RegExp,
    replacer: (substring: string, ...args: ReadonlyArray<unknown>) => string
  ): (self: string) => string;
  (
    self: string,
    searchValue: string | RegExp,
    replacer: (substring: string, ...args: ReadonlyArray<unknown>) => string
  ): string;
} = dual(
  3,
  (
    self: string,
    searchValue: string | RegExp,
    replacer: (substring: string, ...args: ReadonlyArray<unknown>) => string
  ): string => globalSearchPattern(searchValue)[Symbol.replace](self, replacer)
);
/**
 * **Example** (Call a re-exported helper)
 *
 * ```ts
 * import * as Str from "@beep/utils/Str"
 *
 * const lower = Str.toLowerCase("BEEP")
 * console.log(lower)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export * from "effect/String";

/**
 * Trim text and truncate it to the requested visible character count.
 *
 * **Details**
 *
 * When the trimmed text is longer than `maxLength`, the result keeps the first
 * `maxLength` characters and appends `...`.
 *
 * **Example** (Call `truncate`)
 *
 * ```ts
 * import { pipe } from "effect/Function";
 * import * as Str from "@beep/utils/Str"
 *
 * const direct = Str.truncate("  hello world  ", 5)
 * // "hello..."
 *
 * const piped = pipe("  beep effect  ", Str.truncate(4))
 * // "beep..."
 *
 * console.log(direct)
 * console.log(piped)
 * ```
 *
 * @param text - The text to trim and truncate.
 * @param maxLength - The number of characters to keep before appending `...`.
 * @returns The trimmed text, or the truncated text with an ellipsis suffix.
 * @category combinators
 * @since 0.0.0
 */
export const truncate: {
  (text: string, maxLength: number): string;
  (maxLength: number): (text: string) => string;
} = dual(2, (text: string, maxLength: number): string => {
  const trimmed = Str.trim(text);
  if (Str.length(trimmed) <= maxLength) {
    return trimmed;
  }
  return `${Str.slice(0, maxLength)(trimmed)}...`;
});
