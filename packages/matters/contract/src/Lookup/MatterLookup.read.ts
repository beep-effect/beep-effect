import * as S from "effect/Schema"

import { $LawPracticeUseCasesId } from "@beep/identity/packages"
import { LiteralKit } from "@beep/schema"
import { KgAttributionSource, PracticeKgEpistemicStatus } from "@beep/shared-domain"

const $I = $LawPracticeUseCasesId.create("PracticeKg.matter-lookup")

/**
 * **Details**
 *
 * `docket-key` and `family-key` are the client-keyed forms (`<client>.<docket>`,
 * `<client>.<family>`); `docket` and `family` are the bare forms, which several
 * clients can share. `application` and `patent` match a USPTO number filed from
 * one of the matter's dockets, and `client` matches every matter of a client.
 *
 * **Example** (Decode a matched-on label)
 *
 * ```ts
 * import { PracticeKgMatterMatchedOn } from "@beep/matters-contract"
 * import * as S from "effect/Schema"
 *
 * console.log(S.decodeUnknownSync(PracticeKgMatterMatchedOn)("docket-key")) // "docket-key"
 * ```
 *
 * @category schemas
 */
export const PracticeKgMatterMatchedOn = LiteralKit([
  "docket-key",
  "docket",
  "family-key",
  "family",
  "application",
  "patent",
  "client"
]).pipe(
  $I.annoteSchema("PracticeKgMatterMatchedOn", {
    description: "Identity of a matter that a lookup reference matched."
  })
)

/**
 * **Example** (Type a matched-on label)
 *
 * ```ts
 * import type { PracticeKgMatterMatchedOn } from "@beep/matters-contract"
 *
 * const matchedOn: PracticeKgMatterMatchedOn = "application"
 * console.log(matchedOn) // "application"
 * ```
 *
 * @category models
 */
export type PracticeKgMatterMatchedOn = typeof PracticeKgMatterMatchedOn.Type

/**
 * How decisively a reference resolved.
 *
 * **Gotchas**
 *
 * Even a unique match grants no access to a matter. `ambiguous` means several
 * matters share the reference (a bare docket number reused across clients is the
 * usual cause) and `none` means the bundle knows nothing about it; callers must
 * surface both instead of picking a matter.
 *
 * **Example** (Decode a resolution)
 *
 * ```ts
 * import { PracticeKgMatterResolution } from "@beep/matters-contract"
 * import * as S from "effect/Schema"
 *
 * console.log(S.decodeUnknownSync(PracticeKgMatterResolution)("ambiguous")) // "ambiguous"
 * ```
 *
 * @category schemas
 */
export const PracticeKgMatterResolution = LiteralKit(["unique", "ambiguous", "none"]).pipe(
  $I.annoteSchema("PracticeKgMatterResolution", {
    description: "Whether a matter reference resolved to one matter, several, or none."
  })
)

/**
 * **Example** (Type a resolution)
 *
 * ```ts
 * import type { PracticeKgMatterResolution } from "@beep/matters-contract"
 *
 * const resolution: PracticeKgMatterResolution = "unique"
 * console.log(resolution) // "unique"
 * ```
 *
 * @category models
 */
export type PracticeKgMatterResolution = typeof PracticeKgMatterResolution.Type

/**
 * One country-stage docket of a matter with the USPTO numbers filed from it.
 *
 * **Example** (Make a matter docket)
 *
 * ```ts
 * import { PracticeKgMatterDocket } from "@beep/matters-contract"
 *
 * const docket = PracticeKgMatterDocket.make({
 *   applicationNumbers: ["14783547"],
 *   docket: "10008US01",
 *   docketKey: "12345.10008US01",
 *   documentCount: 4,
 *   epistemicStatus: "derived-from-official-records",
 *   matched: true,
 *   patentNumbers: []
 * })
 * console.log(docket.docketKey) // "12345.10008US01"
 * ```
 *
 * @category schemas
 */
export class PracticeKgMatterDocket extends S.Opaque<PracticeKgMatterDocket, { readonly brand: unique symbol }>()(
  S.Struct({
    applicationNumbers: S.Array(S.String),
    docket: S.NonEmptyString,
    docketKey: S.NonEmptyString,
    documentCount: S.Finite,
    epistemicStatus: PracticeKgEpistemicStatus,
    matched: S.Boolean.annotateKey({
      description: "True when the lookup reference named this docket or a number filed from it."
    }),
    patentNumbers: S.Array(S.String)
  }).pipe(
    $I.annoteSchema("PracticeKgMatterDocket", {
      description: "Docket of a practice matter with its application and patent numbers."
    })
  )
) {}

/**
 * **Gotchas**
 *
 * `client` is null and `familyKey` equals the bare `family` for the
 * unattributed remainder of a family number, whose documents carry no client
 * evidence. Such a matter, and any matter whose `epistemicStatus` is
 * `recycled-unverified`, must be confirmed by a person before anything is filed
 * or tagged under it. `clientName` comes from the attorney's docket register by
 * client number and is null when the register does not list the client or
 * lists it under more than one name.
 *
 * **Example** (Make a matter)
 *
 * ```ts
 * import { PracticeKgMatter } from "@beep/matters-contract"
 *
 * const matter = PracticeKgMatter.make({
 *   attributionSource: "text-reference",
 *   client: "12345",
 *   clientName: "Example Client",
 *   docketCount: 1,
 *   dockets: [],
 *   documentCount: 4,
 *   epistemicStatus: "derived-from-official-records",
 *   family: "10008",
 *   familyKey: "12345.10008",
 *   matchedOn: ["family-key"]
 * })
 * console.log(matter.familyKey) // "12345.10008"
 * ```
 *
 * @category schemas
 */
export class PracticeKgMatter extends S.Opaque<PracticeKgMatter, { readonly brand: unique symbol }>()(
  S.Struct({
    attributionSource: KgAttributionSource,
    client: S.NullOr(S.String),
    clientName: S.NullOr(S.String).annotateKey({
      description: "Client name from the attorney's docket register; null when it does not name the client."
    }),
    docketCount: S.Finite,
    dockets: S.Array(PracticeKgMatterDocket),
    documentCount: S.Finite,
    epistemicStatus: PracticeKgEpistemicStatus,
    family: S.NonEmptyString,
    familyKey: S.NonEmptyString,
    matchedOn: S.Array(PracticeKgMatterMatchedOn)
  }).pipe(
    $I.annoteSchema("PracticeKgMatter", {
      description: "Client-keyed docket family with its dockets, attribution, and how the reference matched it."
    })
  )
) {}

/**
 * **Example** (Make an empty result)
 *
 * ```ts
 * import { PracticeKgMatterLookupResult } from "@beep/matters-contract"
 *
 * const result = PracticeKgMatterLookupResult.make({
 *   bundleVersion: "2026-10-07-01",
 *   matters: [],
 *   reference: "99999US01",
 *   resolution: "none"
 * })
 * console.log(result.resolution) // "none"
 * ```
 *
 * @category schemas
 */
export class PracticeKgMatterLookupResult extends S.Opaque<
  PracticeKgMatterLookupResult,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    bundleVersion: S.NonEmptyString,
    matters: S.Array(PracticeKgMatter),
    reference: S.NonEmptyString,
    resolution: PracticeKgMatterResolution
  }).pipe(
    $I.annoteSchema("PracticeKgMatterLookupResult", {
      description: "Matters a reference resolved to, with the bundle version that answered."
    })
  )
) {}
