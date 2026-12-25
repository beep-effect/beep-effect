/**
 * Matter-lookup contract over a practice knowledge-graph bundle: the port, its
 * request and its answers.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $LawPracticeUseCasesId } from "@beep/identity/packages";
import { KgAttributionSource, PracticeKgEpistemicStatus } from "@beep/law-practice-domain/values";
import { LiteralKit, SchemaUtils } from "@beep/schema";
import * as Context from "effect/Context";
import * as S from "effect/Schema";
import type * as Effect from "effect/Effect";

const $I = $LawPracticeUseCasesId.create("PracticeKg.matter-lookup");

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
 * import { PracticeKgMatterMatchedOn } from "@beep/law-practice-use-cases/server"
 * import * as S from "effect/Schema"
 *
 * console.log(S.decodeUnknownSync(PracticeKgMatterMatchedOn)("docket-key")) // "docket-key"
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const PracticeKgMatterMatchedOn = LiteralKit([
  "docket-key",
  "docket",
  "family-key",
  "family",
  "application",
  "patent",
  "client",
]).pipe(
  $I.annoteSchema("PracticeKgMatterMatchedOn", {
    description: "Identity of a matter that a lookup reference matched.",
  })
);

/**
 * **Example** (Type a matched-on label)
 *
 * ```ts
 * import type { PracticeKgMatterMatchedOn } from "@beep/law-practice-use-cases/server"
 *
 * const matchedOn: PracticeKgMatterMatchedOn = "application"
 * console.log(matchedOn) // "application"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type PracticeKgMatterMatchedOn = typeof PracticeKgMatterMatchedOn.Type;

/**
 * How decisively a reference resolved.
 *
 * **Gotchas**
 *
 * Only `unique` is safe to act on without a person. `ambiguous` means several
 * matters share the reference (a bare docket number reused across clients is the
 * usual cause) and `none` means the bundle knows nothing about it; callers must
 * surface both instead of picking a matter.
 *
 * **Example** (Decode a resolution)
 *
 * ```ts
 * import { PracticeKgMatterResolution } from "@beep/law-practice-use-cases/server"
 * import * as S from "effect/Schema"
 *
 * console.log(S.decodeUnknownSync(PracticeKgMatterResolution)("ambiguous")) // "ambiguous"
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const PracticeKgMatterResolution = LiteralKit(["unique", "ambiguous", "none"]).pipe(
  $I.annoteSchema("PracticeKgMatterResolution", {
    description: "Whether a matter reference resolved to one matter, several, or none.",
  })
);

/**
 * **Example** (Type a resolution)
 *
 * ```ts
 * import type { PracticeKgMatterResolution } from "@beep/law-practice-use-cases/server"
 *
 * const resolution: PracticeKgMatterResolution = "unique"
 * console.log(resolution) // "unique"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type PracticeKgMatterResolution = typeof PracticeKgMatterResolution.Type;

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
 * import { PracticeKgMatterLookupRequest } from "@beep/law-practice-use-cases/server"
 *
 * const request = PracticeKgMatterLookupRequest.make({ reference: "12345.10008US01" })
 * console.log(request.reference) // "12345.10008US01"
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class PracticeKgMatterLookupRequest extends S.Opaque<
  PracticeKgMatterLookupRequest,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    reference: S.NonEmptyString.annotateKey({
      description: "One docket, family, application, patent, or client identifier to resolve.",
    }),
  }).pipe(
    $I.annoteSchema("PracticeKgMatterLookupRequest", {
      description: "Single reference to resolve to practice matters.",
    })
  )
) {}

/**
 * One country-stage docket of a matter with the USPTO numbers filed from it.
 *
 * **Example** (Make a matter docket)
 *
 * ```ts
 * import { PracticeKgMatterDocket } from "@beep/law-practice-use-cases/server"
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
 * @since 0.0.0
 */
export class PracticeKgMatterDocket extends S.Opaque<PracticeKgMatterDocket, { readonly brand: unique symbol }>()(
  S.Struct({
    applicationNumbers: S.Array(S.String),
    docket: S.NonEmptyString,
    docketKey: S.NonEmptyString,
    documentCount: S.Finite,
    epistemicStatus: PracticeKgEpistemicStatus,
    matched: S.Boolean.annotateKey({
      description: "True when the lookup reference named this docket or a number filed from it.",
    }),
    patentNumbers: S.Array(S.String),
  }).pipe(
    $I.annoteSchema("PracticeKgMatterDocket", {
      description: "Docket of a practice matter with its application and patent numbers.",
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
 * import { PracticeKgMatter } from "@beep/law-practice-use-cases/server"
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
 * @since 0.0.0
 */
export class PracticeKgMatter extends S.Opaque<PracticeKgMatter, { readonly brand: unique symbol }>()(
  S.Struct({
    attributionSource: KgAttributionSource,
    client: S.NullOr(S.String),
    clientName: S.NullOr(S.String).annotateKey({
      description: "Client name from the attorney's docket register; null when it does not name the client.",
    }),
    docketCount: S.Finite,
    dockets: S.Array(PracticeKgMatterDocket),
    documentCount: S.Finite,
    epistemicStatus: PracticeKgEpistemicStatus,
    family: S.NonEmptyString,
    familyKey: S.NonEmptyString,
    matchedOn: S.Array(PracticeKgMatterMatchedOn),
  }).pipe(
    $I.annoteSchema("PracticeKgMatter", {
      description: "Client-keyed docket family with its dockets, attribution, and how the reference matched it.",
    })
  )
) {}

/**
 * **Example** (Make an empty result)
 *
 * ```ts
 * import { PracticeKgMatterLookupResult } from "@beep/law-practice-use-cases/server"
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
 * @since 0.0.0
 */
export class PracticeKgMatterLookupResult extends S.Opaque<
  PracticeKgMatterLookupResult,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    bundleVersion: S.NonEmptyString,
    matters: S.Array(PracticeKgMatter),
    reference: S.NonEmptyString,
    resolution: PracticeKgMatterResolution,
  }).pipe(
    $I.annoteSchema("PracticeKgMatterLookupResult", {
      description: "Matters a reference resolved to, with the bundle version that answered.",
    })
  )
) {}

/**
 * Failure reading the bundle's matter tables.
 *
 * **Example** (Make a lookup error)
 *
 * ```ts
 * import { PracticeKgMatterLookupError } from "@beep/law-practice-use-cases/server"
 *
 * const error = PracticeKgMatterLookupError.make({ message: "Matter tables are unreadable." })
 * console.log(error._tag) // "PracticeKgMatterLookupError"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class PracticeKgMatterLookupError extends S.TaggedError<
  PracticeKgMatterLookupError,
  { readonly brand: unique symbol }
>($I`PracticeKgMatterLookupError`)(
  "PracticeKgMatterLookupError",
  {
    cause: S.optionalKey(S.Defect({ includeStack: true }).pipe(S.overrideToEquivalence(SchemaUtils.alwaysEquivalent))),
    message: S.NonEmptyString,
  },
  $I.annoteError<PracticeKgMatterLookupError>("PracticeKgMatterLookupError", {
    description: "Failure while resolving a matter reference against the bundle.",
  })
) {}

/**
 * Matter lookup over one practice knowledge-graph bundle.
 *
 * **Details**
 *
 * `lookup` answers the matters that own a reference found in mail or a
 * document. An application or patent number belongs to a matter only when one
 * of its dockets was filed under it. `mentions` answers the sorted family keys
 * of the matters whose docket documents cite such a number, owned or not, and
 * is empty when the reference holds none.
 *
 * **Gotchas**
 *
 * It is a system read outside the matter wall: docket intake resolves a
 * reference before any principal is involved, so both methods see every
 * matter. Never answer a principal's request through it; the `kg_matter_lookup`
 * tool reads through the principal's granted scope instead.
 *
 * **Example** (Yield the service and look up)
 *
 * ```ts
 * import { PracticeKgMatterLookup, PracticeKgMatterLookupRequest } from "@beep/law-practice-use-cases/server"
 * import * as Effect from "effect/Effect";
 * const resolution = Effect.gen(function* () {
 *   const matters = yield* PracticeKgMatterLookup
 *   const result = yield* matters.lookup(PracticeKgMatterLookupRequest.make({ reference: "10008US01" }))
 *   return result.resolution
 * })
 *
 * console.log(Effect.isEffect(resolution)) // true
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class PracticeKgMatterLookup extends Context.Service<
  PracticeKgMatterLookup,
  {
    readonly lookup: (
      request: PracticeKgMatterLookupRequest
    ) => Effect.Effect<PracticeKgMatterLookupResult, PracticeKgMatterLookupError>;
    readonly mentions: (
      request: PracticeKgMatterLookupRequest
    ) => Effect.Effect<ReadonlyArray<string>, PracticeKgMatterLookupError>;
  }
>()($I`PracticeKgMatterLookup`) {}
