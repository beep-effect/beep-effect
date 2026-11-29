/**
 * Schemas and data for the effect idiom hint: the tell table that maps a
 * hand-rolled declaration name to the installed Effect module that ships it,
 * and the hint itself.
 *
 * **Details**
 *
 * Only declaration-name tells are here. Every row cleared two blind judges at
 * 75% precision or more over at least ten sampled matches; the use-site and
 * name-plus-body tells were measured and left out. The rows, the numbers and
 * the rubric are in `decisions/2026-11-29-effect-idiom-hint-tells.md`.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import * as S from "effect/Schema";

const $I = $RepoCliId.create("commands/EffectIdioms/EffectIdiomHints.model");

/**
 * **Example** (Describe a tell row)
 *
 * ```ts import.meta.vitest name="Describe a tell row"
 * import { EffectIdiomTell } from "@beep/repo-cli/commands/EffectIdioms"
 *
 * const tell = EffectIdiomTell.make({
 *   id: "escape-regexp",
 *   namePattern: /^escapeRegExp$/,
 *   module: "effect/RegExp",
 *   exports: ["escape"],
 *   quietWhen: ["effect/RegExp"],
 * })
 * tell.namePattern.test("escapeRegExp") // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class EffectIdiomTell extends S.Opaque<EffectIdiomTell, { readonly brand: unique symbol }>()(
  S.Struct({
    id: S.NonEmptyString,
    namePattern: S.RegExp,
    module: S.NonEmptyString,
    exports: S.NonEmptyArray(S.NonEmptyString),
    quietWhen: S.NonEmptyArray(S.NonEmptyString),
  }).pipe(
    $I.annoteSchema("EffectIdiomTell", {
      description:
        "One effect idiom tell: a declared function, method or class whose name matches `namePattern` hand-rolls `exports` of `module`; a file importing any `quietWhen` module gets no hint from it.",
    })
  )
) {}

/**
 * The measured tell table: a row is here only when both blind judges put its
 * precision at 75% or more over at least ten sampled matches.
 *
 * **Example** (List the tell ids)
 *
 * ```ts import.meta.vitest name="List the tell ids"
 * import { EFFECT_IDIOM_TELLS } from "@beep/repo-cli/commands/EffectIdioms"
 * import * as A from "effect/Array"
 *
 * A.map(EFFECT_IDIOM_TELLS, (tell) => tell.id) // => ["number-helpers", "escape-regexp"]
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const EFFECT_IDIOM_TELLS: ReadonlyArray<EffectIdiomTell> = [
  EffectIdiomTell.make({
    id: "number-helpers",
    namePattern: /^(?:clamp|roundTo|between|inRange|isBetween|sum|sumBy|average|mean)$/,
    module: "effect/Number",
    exports: ["clamp", "between", "round", "sumAll"],
    quietWhen: ["effect/Number", "effect/Array"],
  }),
  EffectIdiomTell.make({
    id: "escape-regexp",
    namePattern: /^(?:escapeRegExp|escapeRegex|escapeRegexp|regexEscape|escapeForRegex)$/,
    module: "effect/RegExp",
    exports: ["escape"],
    quietWhen: ["effect/RegExp"],
  }),
];

/**
 * **Example** (Build a hint)
 *
 * ```ts import.meta.vitest name="Build a hint"
 * import { EffectIdiomHint } from "@beep/repo-cli/commands/EffectIdioms"
 *
 * const hint = EffectIdiomHint.make({
 *   line: 4,
 *   name: "escapeRegExp",
 *   tell: "escape-regexp",
 *   module: "effect/RegExp",
 *   exports: ["escape"],
 * })
 * hint.line // => 4
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class EffectIdiomHint extends S.Opaque<EffectIdiomHint, { readonly brand: unique symbol }>()(
  S.Struct({
    line: S.Int,
    name: S.NonEmptyString,
    tell: S.NonEmptyString,
    module: S.NonEmptyString,
    exports: S.NonEmptyArray(S.NonEmptyString),
  }).pipe(
    $I.annoteSchema("EffectIdiomHint", {
      description:
        "One effect idiom hint: the 1-based line and name of the declaration, the tell that fired, and the module and exports to use instead.",
    })
  )
) {}
