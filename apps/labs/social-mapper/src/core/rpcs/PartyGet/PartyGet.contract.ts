/**
 * The `PartyGet` operation of the party contract: read one party and its reference images.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import { PartyId } from "@beep/shared-domain/identity/Party";
import * as Rpc from "effect/rpc/Rpc";
import * as S from "effect/Schema";
import { PartyNotFound, PartyProfile } from "../../party.ts";
import { StorageFailed } from "../../storage.ts";

const $I = $SocialMapperId.create("core/rpcs/PartyGet");

/**
 * **Example** (Name the party to read)
 *
 * ```ts import.meta.vitest name="Name the party to read (PartyGet)"
 * import { Payload } from "@/core/rpcs/PartyGet/PartyGet.contract"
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
  }).pipe($I.annoteSchema("Payload", { description: "The party to read." }))
) {}

/**
 * **Example** (Report a party that is not held)
 *
 * ```ts import.meta.vitest name="Report a party that is not held (PartyGet)"
 * import { Failure } from "@/core/rpcs/PartyGet/PartyGet.contract"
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
  $I.annoteSchema("Failure", { description: "Why the party could not be read." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Failure = typeof Failure.Type;

/**
 * Answers with the party and its reference images, or fails when no such party is held.
 *
 * **Example** (Read the operation's tag)
 *
 * ```ts import.meta.vitest name="Read the PartyGet operation's tag"
 * import { Contract } from "@/core/rpcs/PartyGet/PartyGet.contract"
 *
 * Contract._tag // => "PartyGet"
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const Contract = Rpc.make("PartyGet", {
  payload: Payload,
  success: PartyProfile,
  error: Failure,
});

export { PartyProfile as Success } from "../../party.ts";
