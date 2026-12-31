import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import { StoredMatterIdentity } from "@beep/shared-domain/identity/StoredIdentity"

const optionalText = S.OptionFromOptionalKey(S.String).pipe(S.withConstructorDefault(Effect.succeedNone))
const references = S.Array(S.String).pipe(S.withConstructorDefault(Effect.succeed([])))
const stringList = (description: string) =>
  references.annotateKey({ description }).pipe(S.withDecodingDefaultTypeKey(Effect.succeed([])))

/**
 * The practice KG resolved a reference to exactly one matter.
 *
 * **Example** (Make a unique match)
 *
 * ```ts
 * import { MatterUnique } from "@beep/intake-domain";
 *
 * console.log(MatterUnique.make({ familyKey: "0000.0001", verified: true }).familyKey); // "0000.0001"
 * ```
 *
 * @category value-objects
 */
export class MatterUnique extends S.Opaque<MatterUnique, { readonly brand: unique symbol }>()(
  S.TaggedStruct("MatterUnique", {
    applications: stringList("Application numbers of the matter."),
    client: optionalText.annotateKey({ description: "Client number, when the matter is attributed." }),
    clientName: optionalText.annotateKey({
      description: "Client name from the attorney's docket register, when it gives one."
    }),
    dockets: stringList("Docket numbers of the matter."),
    familyKey: S.NonEmptyString.annotateKey({ description: "Client-keyed family key of the matter." }),
    matchedDockets: stringList("Dockets of the matter the references named; empty when they named the family."),
    patents: stringList("Patent numbers of the matter."),
    verified: S.Boolean.annotateKey({
      description: "False when the match is unattributed or its family number is recycled and unverified."
    })
  }).annotate({ description: "A reference resolved to exactly one matter.", ...StoredMatterIdentity.MatterUnique })
) {}

/**
 * The practice KG resolved a reference to more than one matter.
 *
 * **Example** (Make an ambiguous match)
 *
 * ```ts
 * import { MatterAmbiguous } from "@beep/intake-domain";
 *
 * console.log(MatterAmbiguous.make({ familyKeys: ["0000.0001", "0001.0001"] }).familyKeys.length); // 2
 * ```
 *
 * @category value-objects
 */
export class MatterAmbiguous extends S.Opaque<MatterAmbiguous, { readonly brand: unique symbol }>()(
  S.TaggedStruct("MatterAmbiguous", {
    familyKeys: stringList("Family keys of the candidate matters.")
  }).annotate({ description: "A reference resolved to several matters.", ...StoredMatterIdentity.MatterAmbiguous })
) {}

/**
 * No matter owns the references, but documents of one or more matters
 * mention one of them.
 *
 * **Details**
 *
 * The practice KG attaches an application or patent number to a matter only
 * when the matter's own dockets were filed under it. A number that the
 * documents of other matters merely cite is not a match, so those matters
 * are offered to the attorney as candidates, never chosen. One candidate is
 * still a suggestion.
 *
 * **Example** (Make a suggested match)
 *
 * ```ts
 * import { MatterSuggested } from "@beep/intake-domain";
 *
 * console.log(MatterSuggested.make({ familyKeys: ["0000.0001"] }).familyKeys.length); // 1
 * ```
 *
 * @category value-objects
 */
export class MatterSuggested extends S.Opaque<MatterSuggested, { readonly brand: unique symbol }>()(
  S.TaggedStruct("MatterSuggested", {
    familyKeys: stringList("Family keys of the matters whose documents mention a reference.")
  }).annotate({
    description: "No matter owns the references; matters whose documents mention one are suggested.",
    ...StoredMatterIdentity.MatterSuggested
  })
) {}

/**
 * The practice KG found no matter for any reference (or there was none to
 * look up).
 *
 * **Example** (Make a not-found result)
 *
 * ```ts
 * import { MatterNotFound } from "@beep/intake-domain";
 *
 * console.log(MatterNotFound.make({})._tag); // "MatterNotFound"
 * ```
 *
 * @category value-objects
 */
export class MatterNotFound extends S.Opaque<MatterNotFound, { readonly brand: unique symbol }>()(
  S.TaggedStruct("MatterNotFound", {}).annotate({
    description: "No matter was found.",
    ...StoredMatterIdentity.MatterNotFound
  })
) {}

/**
 * **Example** (Read the lookup tag)
 *
 * ```ts
 * import { type MatterLookupResult, MatterNotFound } from "@beep/intake-domain";
 *
 * const tag = (result: MatterLookupResult) => result._tag;
 * console.log(tag(MatterNotFound.make({}))) // "MatterNotFound"
 * ```
 *
 * @category value-objects
 */
export const MatterLookupResult = S.Union([MatterUnique, MatterAmbiguous, MatterSuggested, MatterNotFound])
  .annotate({ description: "Answer of a practice-KG matter lookup.", ...StoredMatterIdentity.MatterLookupResult })
  .pipe(S.toTaggedUnion("_tag"))

/**
 * **Example** (Type a lookup result)
 *
 * ```ts
 * import { type MatterLookupResult, MatterNotFound } from "@beep/intake-domain";
 *
 * const isUnique = (result: MatterLookupResult) => result._tag === "MatterUnique";
 * console.log(isUnique(MatterNotFound.make({}))) // false
 * ```
 *
 * @category value-objects
 */
export type MatterLookupResult = typeof MatterLookupResult.Type
