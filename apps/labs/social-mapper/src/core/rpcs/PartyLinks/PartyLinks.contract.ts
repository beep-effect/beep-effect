/**
 * The `PartyLinks` operation of the party contract: list every link of a party with its account.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import { PartyId } from "@beep/shared-domain/identity/Party";
import * as Rpc from "effect/rpc/Rpc";
import * as S from "effect/Schema";
import { LinkedAccount } from "../../link.ts";
import { PartyNotFound } from "../../party.ts";
import { StorageFailed } from "../../storage.ts";

const $I = $SocialMapperId.create("core/rpcs/PartyLinks");

/**
 * **Example** (Name the party whose links are listed)
 *
 * ```ts import.meta.vitest name="Name the party whose links are listed (PartyLinks)"
 * import { Payload } from "@/core/rpcs/PartyLinks/PartyLinks.contract"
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
  }).pipe($I.annoteSchema("Payload", { description: "The party whose links are listed." }))
) {}

/**
 * **Example** (Accept a party with no links)
 *
 * ```ts import.meta.vitest name="Accept a party with no links (PartyLinks)"
 * import { Success } from "@/core/rpcs/PartyLinks/PartyLinks.contract"
 * import * as S from "effect/Schema"
 *
 * S.is(Success)([]) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const Success = S.Array(LinkedAccount).pipe(
  $I.annoteSchema("Success", {
    description: "Every link of the party, declared or suggested and however answered, each with its account.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Success = typeof Success.Type;

/**
 * **Example** (Report a party with links that is not held)
 *
 * ```ts import.meta.vitest name="Report a party with links that is not held (PartyLinks)"
 * import { Failure } from "@/core/rpcs/PartyLinks/PartyLinks.contract"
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
  $I.annoteSchema("Failure", { description: "Why the links could not be listed." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Failure = typeof Failure.Type;

/**
 * Lists every link of the party with the account it names.
 *
 * **Example** (Read the operation's tag)
 *
 * ```ts import.meta.vitest name="Read the PartyLinks operation's tag"
 * import { Contract } from "@/core/rpcs/PartyLinks/PartyLinks.contract"
 *
 * Contract._tag // => "PartyLinks"
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const Contract = Rpc.make("PartyLinks", {
  payload: Payload,
  success: Success,
  error: Failure,
});
