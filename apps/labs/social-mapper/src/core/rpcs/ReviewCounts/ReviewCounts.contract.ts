/**
 * The `ReviewCounts` operation of the party contract: count a party's review by state.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import { PartyId } from "@beep/shared-domain/identity/Party";
import * as Rpc from "effect/rpc/Rpc";
import * as S from "effect/Schema";
import { ReviewTally } from "../../depiction.ts";
import { PartyNotFound } from "../../party.ts";
import { StorageFailed } from "../../storage.ts";

const $I = $SocialMapperId.create("core/rpcs/ReviewCounts");

/**
 * **Example** (Name the party whose review is counted)
 *
 * ```ts import.meta.vitest name="Name the party whose review is counted (ReviewCounts)"
 * import { Payload } from "@/core/rpcs/ReviewCounts/ReviewCounts.contract"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 *
 * Payload.make({ party: PartyId.make(1) }).party // => PartyId.make(1)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Payload extends S.Opaque<Payload, { readonly brand: unique symbol }>()(
  S.Struct({
    party: PartyId,
  }).pipe($I.annoteSchema("Payload", { description: "The party whose review is counted." }))
) {}

/**
 * **Example** (Report a party to count that is not held)
 *
 * ```ts import.meta.vitest name="Report a party to count that is not held (ReviewCounts)"
 * import { Failure } from "@/core/rpcs/ReviewCounts/ReviewCounts.contract"
 * import { PartyNotFound } from "@/core/party"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import * as S from "effect/Schema"
 *
 * S.is(Failure)(PartyNotFound.make({ party: PartyId.make(7) })) // => true
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export const Failure = S.Union([PartyNotFound, StorageFailed]).pipe(
  $I.annoteSchema("Failure", { description: "Why the review could not be counted." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Failure = typeof Failure.Type;

/**
 * Counts the party's pictures that are unjudged, judged depicted and judged absent.
 *
 * **Example** (Read the operation's tag)
 *
 * ```ts import.meta.vitest name="Read the ReviewCounts operation's tag"
 * import { Contract } from "@/core/rpcs/ReviewCounts/ReviewCounts.contract"
 *
 * Contract._tag // => "ReviewCounts"
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const Contract = Rpc.make("ReviewCounts", {
  payload: Payload,
  success: ReviewTally,
  error: Failure,
});

export { ReviewTally as Success } from "../../depiction.ts";
