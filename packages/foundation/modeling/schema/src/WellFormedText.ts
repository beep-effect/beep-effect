/**
 * Well-formed non-empty text: strings with no lone UTF-16 surrogate, the
 * input RFC 8785 canonical JSON accepts.
 *
 * @since 0.0.0
 * @packageDocumentation
 */

import * as S from "effect/Schema"

import { $SchemaId } from "./internal/SchemaId.ts"

const $I = $SchemaId.create("WellFormedText")

const wellFormedUtf16 = /^(?:[\u0000-퟿-￿]|[\uD800-\uDBFF][\uDC00-\uDFFF])*$/

/**
 * Non-empty text made only of complete UTF-16 scalar sequences, so a value
 * canonicalizes and hashes without a `LoneSurrogate` refusal. The pattern lets
 * derived generators produce complete surrogate pairs for astral characters.
 *
 * **When to use**
 *
 * Use as the schema of free-text leaves of a record that is hashed through canonical JSON,
 * such as a model or engine pin inside a content-hash preimage.
 *
 * **Example** (Refuse a lone surrogate)
 *
 * ```ts import.meta.vitest name="Refuse a lone surrogate"
 * import * as S from "effect/Schema"
 * import { WellFormedText } from "@beep/schema/WellFormedText"
 *
 * const isWellFormedText = S.is(WellFormedText)
 *
 * isWellFormedText("café \u{1F600}") // => true
 * isWellFormedText("\uD800") // => false
 * isWellFormedText("") // => false
 * ```
 *
 * @category validation
 */
export const WellFormedText = S.NonEmptyString.check(
  S.isPattern(
    wellFormedUtf16,
    $I.annote("WellFormedTextPattern", {
      title: "Well-Formed Text",
      description: "Text made of complete UTF-16 scalar sequences.",
      message: "Expected text without lone UTF-16 surrogates."
    })
  )
).pipe(
  $I.annoteSchema("WellFormedText", {
    description: "Non-empty text with no lone UTF-16 surrogate."
  })
)

/**
 * @category models
 */
export type WellFormedText = typeof WellFormedText.Type
