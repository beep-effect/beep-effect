/**
 * The `PartyAccounts` operation of the party contract: list the accounts confirmed as a party's.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import { PartyId } from "@beep/shared-domain/identity/Party";
import * as Rpc from "effect/rpc/Rpc";
import * as S from "effect/Schema";
import { Account } from "../../account.ts";
import { PartyNotFound } from "../../party.ts";
import { StorageFailed } from "../../storage.ts";

const $I = $SocialMapperId.create("core/rpcs/PartyAccounts");

/**
 * **Example** (Name the party whose accounts are listed)
 *
 * ```ts import.meta.vitest name="Name the party whose accounts are listed (PartyAccounts)"
 * import { Payload } from "@/core/rpcs/PartyAccounts/PartyAccounts.contract"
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
  }).pipe($I.annoteSchema("Payload", { description: "The party whose accounts are listed." }))
) {}

/**
 * **Example** (Accept a party with no accounts)
 *
 * ```ts import.meta.vitest name="Accept a party with no accounts (PartyAccounts)"
 * import { Success } from "@/core/rpcs/PartyAccounts/PartyAccounts.contract"
 * import * as S from "effect/Schema"
 *
 * S.is(Success)([]) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const Success = S.Array(Account).pipe(
  $I.annoteSchema("Success", {
    description: "The accounts confirmed as the party's, declared or kept from a suggestion.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Success = typeof Success.Type;

/**
 * **Example** (Report a party with accounts that is not held)
 *
 * ```ts import.meta.vitest name="Report a party with accounts that is not held (PartyAccounts)"
 * import { Failure } from "@/core/rpcs/PartyAccounts/PartyAccounts.contract"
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
  $I.annoteSchema("Failure", { description: "Why the accounts could not be listed." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Failure = typeof Failure.Type;

/**
 * Lists the accounts confirmed as the party's.
 *
 * **Example** (Read the operation's tag)
 *
 * ```ts import.meta.vitest name="Read the PartyAccounts operation's tag"
 * import { Contract } from "@/core/rpcs/PartyAccounts/PartyAccounts.contract"
 *
 * Contract._tag // => "PartyAccounts"
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const Contract = Rpc.make("PartyAccounts", {
  payload: Payload,
  success: Success,
  error: Failure,
});
