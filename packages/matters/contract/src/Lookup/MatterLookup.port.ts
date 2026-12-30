import * as Context from "effect/Context"
import type * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import { $LawPracticeUseCasesId } from "@beep/identity/packages"
import { SchemaUtils } from "@beep/schema"

import type { PracticeKgMatterLookupRequest } from "./MatterLookup.payload.ts"
import type { PracticeKgMatterLookupResult } from "./MatterLookup.read.ts"

const $I = $LawPracticeUseCasesId.create("PracticeKg.matter-lookup")

/**
 * Failure reading the bundle's matter tables.
 *
 * **Example** (Make a lookup error)
 *
 * ```ts
 * import { PracticeKgMatterLookupError } from "@beep/matters-contract"
 *
 * const error = PracticeKgMatterLookupError.make({ message: "Matter tables are unreadable." })
 * console.log(error._tag) // "PracticeKgMatterLookupError"
 * ```
 *
 * @category errors
 */
export class PracticeKgMatterLookupError extends S.TaggedError<
  PracticeKgMatterLookupError,
  { readonly brand: unique symbol }
>($I`PracticeKgMatterLookupError`)(
  "PracticeKgMatterLookupError",
  {
    cause: S.optionalKey(S.Defect({ includeStack: true }).pipe(S.overrideToEquivalence(SchemaUtils.alwaysEquivalent))),
    message: S.NonEmptyString
  },
  $I.annoteError<PracticeKgMatterLookupError>("PracticeKgMatterLookupError", {
    description: "Failure while resolving a matter reference against the bundle."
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
 * import { PracticeKgMatterLookup, PracticeKgMatterLookupRequest } from "@beep/matters-contract"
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
 */
export class PracticeKgMatterLookup extends Context.Service<
  PracticeKgMatterLookup,
  {
    readonly lookup: (
      request: PracticeKgMatterLookupRequest
    ) => Effect.Effect<PracticeKgMatterLookupResult, PracticeKgMatterLookupError>
    readonly mentions: (
      request: PracticeKgMatterLookupRequest
    ) => Effect.Effect<ReadonlyArray<string>, PracticeKgMatterLookupError>
  }
>()($I`PracticeKgMatterLookup`) {}
