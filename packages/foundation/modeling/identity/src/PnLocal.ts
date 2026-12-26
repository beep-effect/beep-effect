/**
 * Turtle local names and prefixes that need no escape.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array";
import { constant } from "effect/Function";
import * as O from "effect/Option";
import * as P from "effect/Predicate";
import * as S from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";
import * as Str from "effect/String";

// These bounded patterns generate grammar-valid names; the public validators below
// retain the full, unbounded acceptance rules.
const pnBaseRange =
  "A-Za-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02FF\\u0370-\\u037D\\u037F-\\u1FFF" +
  "\\u200C-\\u200D\\u2070-\\u218F\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uF900-\\uFDCF" +
  "\\uFDF0-\\uFFFD\\u{10000}-\\u{EFFFF}";
const pnCharsRange = `${pnBaseRange}_0-9\\-\\u00B7\\u0300-\\u036F\\u203F-\\u2040`;
const pnLocalFirst = `[${pnBaseRange}_:0-9]`;
const pnLocalMiddle = `[${pnCharsRange}.:]`;
const pnLocalFinal = `[${pnCharsRange}:]`;
const SafePnLocalArbitrary = S.String.check(
  S.isPattern(new RegExp(`^${pnLocalFirst}(?:${pnLocalMiddle}{0,38}${pnLocalFinal})?$`, "u"))
);
const SafePnPrefixArbitrary = S.String.check(
  S.isPattern(new RegExp(`^[${pnBaseRange}](?:[${pnCharsRange}.]{0,38}[${pnCharsRange}])?$`, "u"))
);

const codePointOf = (character: string): number | undefined => O.getOrUndefined(Str.codePointAt(0)(character));

const isBetween = (value: number, min: number, max: number): boolean => value >= min && value <= max;

const isDigit = (character: string): boolean => {
  const codePoint = codePointOf(character);
  return codePoint !== undefined && isBetween(codePoint, 0x30, 0x39);
};

const isPnCharsBase = (character: string): boolean => {
  const codePoint = codePointOf(character);

  return (
    codePoint !== undefined &&
    (isBetween(codePoint, 0x41, 0x5a) ||
      isBetween(codePoint, 0x61, 0x7a) ||
      isBetween(codePoint, 0xc0, 0xd6) ||
      isBetween(codePoint, 0xd8, 0xf6) ||
      isBetween(codePoint, 0xf8, 0x2ff) ||
      isBetween(codePoint, 0x370, 0x37d) ||
      isBetween(codePoint, 0x37f, 0x1fff) ||
      isBetween(codePoint, 0x200c, 0x200d) ||
      isBetween(codePoint, 0x2070, 0x218f) ||
      isBetween(codePoint, 0x2c00, 0x2fef) ||
      isBetween(codePoint, 0x3001, 0xd7ff) ||
      isBetween(codePoint, 0xf900, 0xfdcf) ||
      isBetween(codePoint, 0xfdf0, 0xfffd) ||
      isBetween(codePoint, 0x10000, 0xeffff))
  );
};

const isPnCharsU = (character: string): boolean => isPnCharsBase(character) || character === "_";

const isPnChars = (character: string): boolean => {
  const codePoint = codePointOf(character);

  return (
    isPnCharsU(character) ||
    character === "-" ||
    isDigit(character) ||
    codePoint === 0xb7 ||
    (codePoint !== undefined && (isBetween(codePoint, 0x300, 0x36f) || isBetween(codePoint, 0x203f, 0x2040)))
  );
};

const isSafeFirst = (character: string): boolean => isPnCharsU(character) || character === ":" || isDigit(character);

const isSafeMiddle = (character: string): boolean => isPnChars(character) || character === "." || character === ":";

const isSafeFinal = (character: string): boolean => isPnChars(character) || character === ":";

const acceptsFirstMiddleFinal = (
  characters: ReadonlyArray<string>,
  isFirst: (character: string) => boolean,
  isMiddle: (character: string) => boolean,
  isFinal: (character: string) => boolean
): boolean =>
  A.matchLeft(characters, {
    onEmpty: constant(false),
    onNonEmpty: (first, rest) =>
      isFirst(first) &&
      A.matchRight(rest, {
        onEmpty: constant(true),
        onNonEmpty: (middle, final) => isFinal(final) && A.every(middle, isMiddle),
      }),
  });

const isSafePrefixMiddle = (character: string): boolean => isPnChars(character) || character === ".";

const isSafeLocalInternal = (local: string): boolean =>
  acceptsFirstMiddleFinal([...local], isSafeFirst, isSafeMiddle, isSafeFinal);

const isSafePrefixInternal = (prefix: string): boolean =>
  acceptsFirstMiddleFinal([...prefix], isPnCharsBase, isSafePrefixMiddle, isPnChars);

/**
 * Schema for local names that can be emitted as unescaped Turtle PN_LOCAL values.
 *
 * **Example** (Validate safe local name)
 *
 * ```ts import.meta.vitest name="Validate safe local name"
 * import * as S from "effect/Schema"
 * import { SafePnLocal } from "@beep/identity/PnLocal"
 *
 * S.is(SafePnLocal)("prefLabel") // => true
 * ```
 *
 * @category predicates
 * @since 0.0.0
 */
export const SafePnLocal = S.declare<string>(
  (value): value is string => P.isString(value) && isSafeLocalInternal(value),
  {
    identifier: "@beep/identity/PnLocal/SafePnLocal",
    title: "Safe PN_LOCAL",
    description: "A local name that can be emitted as an unescaped Turtle PN_LOCAL value.",
    toCodecArbitrary: () =>
      S.link<string>()(
        SafePnLocalArbitrary,
        SchemaTransformation.transform({ decode: (value) => value, encode: (value) => value })
      ),
  }
);

/**
 * Runtime type for {@link SafePnLocal}.
 *
 * **Example** (Type a safe local)
 *
 * ```ts
 * import type { SafePnLocal } from "@beep/identity/PnLocal"
 *
 * const local: SafePnLocal = "prefLabel"
 * console.log(local)
 * ```
 *
 * @category predicates
 * @since 0.0.0
 */
export type SafePnLocal = typeof SafePnLocal.Type;

const isSafePnLocal = S.is(SafePnLocal);

/**
 * Schema for namespace prefixes that can be emitted as unescaped Turtle PN_PREFIX values.
 *
 * **Example** (Validate safe prefix)
 *
 * ```ts import.meta.vitest name="Validate safe prefix"
 * import * as S from "effect/Schema"
 * import { SafePnPrefix } from "@beep/identity/PnLocal"
 *
 * S.is(SafePnPrefix)("skos") // => true
 * ```
 *
 * @category predicates
 * @since 0.0.0
 */
export const SafePnPrefix = S.declare<string>(
  (value): value is string => P.isString(value) && isSafePrefixInternal(value),
  {
    identifier: "@beep/identity/PnLocal/SafePnPrefix",
    title: "Safe PN_PREFIX",
    description: "A namespace prefix that can be emitted as an unescaped Turtle PN_PREFIX value.",
    toCodecArbitrary: () =>
      S.link<string>()(
        SafePnPrefixArbitrary,
        SchemaTransformation.transform({ decode: (value) => value, encode: (value) => value })
      ),
  }
);

/**
 * Runtime type for {@link SafePnPrefix}.
 *
 * **Example** (Type a safe prefix)
 *
 * ```ts
 * import type { SafePnPrefix } from "@beep/identity/PnLocal"
 *
 * const prefix: SafePnPrefix = "skos"
 * console.log(prefix)
 * ```
 *
 * @category predicates
 * @since 0.0.0
 */
export type SafePnPrefix = typeof SafePnPrefix.Type;

/**
 * Check whether a local name can be emitted as an unescaped Turtle PN_LOCAL.
 *
 * **Example** (Check safe local names)
 *
 * ```ts import.meta.vitest name="Check safe local names"
 * import { isSafeLocal } from "@beep/identity/PnLocal"
 *
 * isSafeLocal("prefLabel") // => true
 * isSafeLocal("Classification.models/ClassificationPin") // => false
 * ```
 *
 * @category predicates
 * @since 0.0.0
 */
export const isSafeLocal = (local: string): boolean => isSafePnLocal(local);
