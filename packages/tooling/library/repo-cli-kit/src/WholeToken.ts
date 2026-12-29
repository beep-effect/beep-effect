/**
 * Whole-token matching for package names and identity accessors.
 *
 * **Details**
 *
 * The identity registry rewrite searches source text for one package. A plain substring
 * search lets `@beep/schema` match `@beep/schema-extras` and `$SchemaId` match
 * `$SchemaIdentityId`, so this module owns the token rule once.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

import { Str } from "@beep/utils";
import * as O from "effect/Option";
import * as Regex from "effect/RegExp";

/**
 * Build a predicate that reports whether a text mentions `needle` as a whole token.
 *
 * **Details**
 *
 * The characters directly before and after the needle must not continue an
 * identifier or a package name (`[A-Za-z0-9_$-]`). Dots, slashes, quotes and
 * whitespace end a token, so `$SchemaId.create` and `@beep/schema/sub` match
 * while `$SchemaIdentityId` and `@beep/schema-extras` do not. The pattern is built
 * once per needle.
 *
 * **Example** (Reject a prefix-sharing sibling)
 *
 * ```ts
 * import { mentionsToken } from "@beep/repo-cli-kit/WholeToken"
 *
 * const mentionsSchema = mentionsToken("@beep/schema")
 * console.log(mentionsSchema('"@beep/schema": patch')) // true
 * console.log(mentionsSchema('"@beep/schema-extras": patch')) // false
 * ```
 *
 * @internal
 * @param needle - Literal package name, path or accessor to find.
 * @returns A predicate over the searched text.
 * @category predicates
 * @since 0.0.0
 */
export const mentionsToken = (needle: string): ((text: string) => boolean) => {
  const pattern = new RegExp(`(?<![\\w$-])${Regex.escape(needle)}(?![\\w$-])`);
  return (text) => O.isSome(Str.match(pattern)(text));
};
