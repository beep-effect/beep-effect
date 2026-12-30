import * as S from "effect/Schema"

import { $LawPracticeUseCasesId } from "@beep/identity/packages"

const $I = $LawPracticeUseCasesId.create("PracticeKg.matter-lookup")

/**
 * One reference to resolve against the bundle.
 *
 * **Details**
 *
 * `reference` is any single identifier as it appears in mail or a document: a
 * client-keyed docket (`12345.10008US01`), a bare docket (`10008US01`), a
 * family in either form, a USPTO application (`14/783,547`) or patent number
 * (`US 10,252,356 B2`), or a client number. Use
 * `extractPracticeKgReferences` to pull candidates out of free text.
 *
 * **Example** (Make a lookup request)
 *
 * ```ts
 * import { PracticeKgMatterLookupRequest } from "@beep/matters-contract"
 *
 * const request = PracticeKgMatterLookupRequest.make({ reference: "12345.10008US01" })
 * console.log(request.reference) // "12345.10008US01"
 * ```
 *
 * @category schemas
 */
export class PracticeKgMatterLookupRequest extends S.Opaque<
  PracticeKgMatterLookupRequest,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    reference: S.NonEmptyString.annotateKey({
      description: "One docket, family, application, patent, or client identifier to resolve."
    })
  }).pipe(
    $I.annoteSchema("PracticeKgMatterLookupRequest", {
      description: "Single reference to resolve to practice matters."
    })
  )
) {}
