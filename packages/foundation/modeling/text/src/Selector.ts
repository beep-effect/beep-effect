/**
 * The quote selector: words that locate a passage in a text by what they say.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $TextId } from "@beep/identity/packages";
import * as S from "effect/Schema";

const $I = $TextId.create("Selector");

/**
 * An exact quote with optional context, which locates a passage but never
 * identifies an occurrence.
 *
 * **Example** (Quote with a prefix)
 *
 * ```ts import.meta.vitest name="Quote with a prefix"
 * import { QuoteSelector } from "@beep/text/Selector"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const quote = QuoteSelector.make({ exact: "1 U.S. 1", prefix: O.some("; "), suffix: O.none() })
 * S.encodeSync(QuoteSelector)(quote) // => { _tag: "Quote", exact: "1 U.S. 1", prefix: "; " }
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class QuoteSelector extends S.Opaque<QuoteSelector, { readonly brand: unique symbol }>()(
  S.TaggedStruct("Quote", {
    exact: S.NonEmptyString.annotateKey({ description: "Exact quoted text." }),
    prefix: S.OptionFromOptionalKey(S.String).annotateKey({ description: "Text immediately before the quote." }),
    suffix: S.OptionFromOptionalKey(S.String).annotateKey({ description: "Text immediately after the quote." }),
  }).pipe($I.annoteSchema("QuoteSelector", { description: "An oa:TextQuoteSelector." }))
) {}
