/**
 * Checks for canonical lowercase slugs safe for a single URL path segment.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { Str } from "@beep/utils";
import * as P from "effect/Predicate";
import * as S from "effect/Schema";
import { $SchemaId } from "./internal/SchemaId.ts";

const $I = $SchemaId.create("Slug");
const slugAllowedCharactersPattern = /^[a-z0-9-]+$/;
const doesNotStartWithHyphen = (value: unknown): boolean => P.isString(value) && !Str.startsWith(value, "-");
const doesNotEndWithHyphen = (value: unknown): boolean => P.isString(value) && !Str.endsWith(value, "-");

/**
 * Filter group for kebab-case text: lowercase ASCII letters, digits, and single
 * hyphen separators with no leading or trailing hyphen.
 *
 * **Example** (Reuse the checks on a length-capped identifier)
 *
 * ```ts
 * import { SlugChecks } from "@beep/schema/Slug"
 * import * as S from "effect/Schema"
 *
 * const ShortSlug = S.NonEmptyString.check(SlugChecks, S.isMaxLength(8))
 * console.log(S.is(ShortSlug)("pdf-tool")) // true
 * console.log(S.is(ShortSlug)("PDF-tool")) // false
 * ```
 *
 * @category validation
 * @since 0.0.0
 */
export const SlugChecks = S.makeFilterGroup(
  [
    S.isPattern(
      slugAllowedCharactersPattern,
      $I.annote("SlugAllowedCharactersCheck", {
        title: "Slug Allowed Characters",
        description: "A slug that uses only lowercase ASCII letters, digits, and hyphens.",
        message: "Slug must use lowercase ASCII letters, digits, and hyphens only",
      })
    ),
    S.makeFilter(
      doesNotStartWithHyphen,
      $I.annote("SlugNoLeadingHyphenCheck", {
        title: "Slug No Leading Hyphen",
        description: "A slug that does not start with a hyphen.",
        message: "Slug must not start with a hyphen",
      })
    ),
    S.makeFilter(
      doesNotEndWithHyphen,
      $I.annote("SlugNoTrailingHyphenCheck", {
        title: "Slug No Trailing Hyphen",
        description: "A slug that does not end with a hyphen.",
        message: "Slug must not end with a hyphen",
      })
    ),
    S.makeFilter(
      P.not(Str.includes("--")),
      $I.annote("SlugNoRepeatedHyphenCheck", {
        title: "Slug No Repeated Hyphen",
        description: "A slug that does not contain repeated hyphen separators.",
        message: "Slug must not contain repeated hyphens",
      })
    ),
  ],
  $I.annote("SlugChecks", {
    title: "Slug",
    description: "Checks for canonical lowercase kebab-case slug text safe for a single URL path segment.",
  })
);
