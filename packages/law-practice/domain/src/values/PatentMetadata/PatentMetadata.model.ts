/**
 * Patent reference value object.
 *
 * @packageDocumentation
 * @category value-objects
 * @since 0.0.0
 */

import { $LawPracticeDomainId } from "@beep/identity/packages";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";
import { KindCode } from "../KindCode/index.ts";
import { OfficeCode } from "../OfficeCode/index.ts";
import { PatentNumber } from "../PatentNumber/index.ts";

const $I = $LawPracticeDomainId.create("values/PatentMetadata/PatentMetadata");

/**
 * Schema-first patent reference parsed from a raw document identifier.
 *
 * **Example** (Build structured patent reference)
 *
 * ```ts
 * import * as O from "effect/Option"
 * import { KindCode, OfficeCode, PatentNumber, PatentReference } from "@beep/law-practice-domain"
 *
 * const reference = PatentReference.make({
 *   country: O.some(OfficeCode.Enum.US),
 *   number: PatentNumber.makeOption("7654321"),
 *   kindCode: O.some(KindCode.Enum.B2)
 * })
 * console.log(reference.kindCode)
 * // { _id: "Option", _tag: "Some", value: "B2" }
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PatentReference extends S.Opaque<PatentReference, { readonly brand: unique symbol }>()(
  S.Struct({
    country: OfficeCode.pipe(
      S.OptionFromOptionalKey,
      S.withConstructorDefault(Effect.succeedNone),
      $I.annoteKey("PatentReference.country", {
        description: "WIPO ST.3 office code parsed from the reference.",
      })
    ),
    number: PatentNumber.pipe(
      S.OptionFromOptionalKey,
      S.withConstructorDefault(Effect.succeedNone),
      $I.annoteKey("PatentReference.number", {
        description: "WIPO ST.6 patent publication number with punctuation removed.",
      })
    ),
    kindCode: KindCode.pipe(
      S.OptionFromOptionalKey,
      S.withConstructorDefault(Effect.succeedNone),
      $I.annoteKey("PatentReference.kindCode", {
        description: "WIPO ST.16 kind code parsed from the reference.",
      })
    ),
  }).pipe(
    $I.annoteSchema("PatentReference", {
      description: "Parsed patent document reference components.",
    })
  )
) {}
