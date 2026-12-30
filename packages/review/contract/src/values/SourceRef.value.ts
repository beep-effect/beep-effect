import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import { constTrue } from "effect/Function"
import * as O from "effect/Option"
import * as S from "effect/Schema"

import { LiteralKit } from "@beep/schema/LiteralKit"
import { QuoteSelector } from "@beep/text/Selector"

const positive = S.Int.check(S.isGreaterThan(0))

/** Keep decimal file IDs as text so leading zeroes and large values survive replay.
 * @category identifiers
 */
export const BoxFileId = S.String.check(S.isPattern(/^[0-9]+$/u))

/** Restrict embedded page images to the formats the review pane displays.
 * @category values
 */
export const PageCropMimeType = LiteralKit(["image/png", "image/jpeg"])

/** A pre-rendered passage on a one-based page.
 *
 * **Gotchas**
 *
 * The 120,000-character limit leaves room for the desktop SVG wrapper.
 * Base64 validation checks the encoding only.
 *
 * @category values
 */
export const PageCrop = S.Struct({
  page: positive,
  mimeType: PageCropMimeType,
  width: positive,
  height: positive,
  data: S.NonEmptyString.check(S.isMaxLength(120_000), S.isBase64())
})

/** Locate quoted evidence without asserting a verified occurrence or granting file access.
 *
 * **Example** (Read a passage without a page image)
 *
 * ```ts
 * import { SourceRef } from "@beep/review-contract"
 * import * as S from "effect/Schema"
 *
 * const source = S.decodeUnknownEffect(SourceRef)({
 *   boxFileId: "00123",
 *   quote: { _tag: "Quote", exact: "Response due" }
 * })
 * ```
 *
 * @category values
 */
export const SourceRef = S.Struct({
  boxFileId: BoxFileId,
  page: positive.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone)),
  quote: QuoteSelector,
  crop: PageCrop.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone))
}).check(
  S.makeFilter(
    ({ page, crop }) =>
      O.getOrElse(
        O.zipWith(page, crop, (number, image) => Equal.equals(number, image.page)),
        constTrue
      ),
    { message: "Expected the crop page to equal the source reference page." }
  )
)
