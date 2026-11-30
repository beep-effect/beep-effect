/**
 * The `ReviewQueue` operation of the party contract: stream the images of a party's tagged review.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import { PartyId } from "@beep/shared-domain/identity/Party";
import * as Rpc from "effect/rpc/Rpc";
import * as S from "effect/Schema";
import { ReviewItem } from "../../depiction.ts";
import { PartyNotFound } from "../../party.ts";
import { StorageFailed } from "../../storage.ts";

const $I = $SocialMapperId.create("core/rpcs/ReviewQueue");

/**
 * **Example** (Name the party under review)
 *
 * ```ts import.meta.vitest name="Name the party under review (ReviewQueue)"
 * import { Payload } from "@/core/rpcs/ReviewQueue/ReviewQueue.contract"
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
  }).pipe($I.annoteSchema("Payload", { description: "The party whose review is streamed." }))
) {}

/**
 * **Example** (Report a party under review that is not held)
 *
 * ```ts import.meta.vitest name="Report a party under review that is not held (ReviewQueue)"
 * import { Failure } from "@/core/rpcs/ReviewQueue/ReviewQueue.contract"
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
  $I.annoteSchema("Failure", { description: "Why the review could not be read." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Failure = typeof Failure.Type;

/**
 * Streams the images to review for the party, tagged ones first and then newest first.
 *
 * **Example** (Read the operation's tag)
 *
 * ```ts import.meta.vitest name="Read the ReviewQueue operation's tag"
 * import { Contract } from "@/core/rpcs/ReviewQueue/ReviewQueue.contract"
 *
 * Contract._tag // => "ReviewQueue"
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const Contract = Rpc.make("ReviewQueue", {
  payload: Payload,
  success: ReviewItem,
  error: Failure,
  stream: true,
});

export { ReviewItem as Success } from "../../depiction.ts";
