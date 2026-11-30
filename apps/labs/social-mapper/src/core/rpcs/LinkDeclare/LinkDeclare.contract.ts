/**
 * The `LinkDeclare` operation of the party contract: join a party to one of its accounts.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as Ids from "@beep/party-domain/Ids";
import { PartyId } from "@beep/shared-domain/identity/Party";
import * as Rpc from "effect/rpc/Rpc";
import * as S from "effect/Schema";
import { AccountNotFound } from "../../account.ts";
import { AccountClaimed, AccountLink } from "../../link.ts";
import { PartyNotFound } from "../../party.ts";
import { StorageFailed } from "../../storage.ts";

const $I = $SocialMapperId.create("core/rpcs/LinkDeclare");

/**
 * **Example** (Declare an account a party's own)
 *
 * ```ts import.meta.vitest name="Declare an account a party's own (LinkDeclare)"
 * import { Payload } from "@/core/rpcs/LinkDeclare/LinkDeclare.contract"
 * import * as Ids from "@beep/party-domain/Ids"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 *
 * Payload.make({ party: PartyId.make(1), account: Ids.AccountId.make("party-acct:instagram:1") }).account // => "party-acct:instagram:1"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Payload extends S.Opaque<Payload, { readonly brand: unique symbol }>()(
  S.Struct({
    party: PartyId,
    account: Ids.AccountId,
  }).pipe($I.annoteSchema("Payload", { description: "The party and the account the operator says is its own." }))
) {}

/**
 * **Example** (Refuse an account another party holds)
 *
 * ```ts import.meta.vitest name="Refuse an account another party holds (LinkDeclare)"
 * import { Failure } from "@/core/rpcs/LinkDeclare/LinkDeclare.contract"
 * import { AccountClaimed } from "@/core/link"
 * import * as Ids from "@beep/party-domain/Ids"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import * as S from "effect/Schema"
 *
 * S.is(Failure)(AccountClaimed.make({ account: Ids.AccountId.make("party-acct:instagram:1"), holder: PartyId.make(2) })) // => true
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export const Failure = S.Union([PartyNotFound, AccountNotFound, AccountClaimed, StorageFailed]).pipe(
  $I.annoteSchema("Failure", { description: "Why the link could not be made." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Failure = typeof Failure.Type;

/**
 * Links the account to the party as declared, which stands confirmed at once.
 *
 * **Example** (Read the operation's tag)
 *
 * ```ts import.meta.vitest name="Read the LinkDeclare operation's tag"
 * import { Contract } from "@/core/rpcs/LinkDeclare/LinkDeclare.contract"
 *
 * Contract._tag // => "LinkDeclare"
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const Contract = Rpc.make("LinkDeclare", {
  payload: Payload,
  success: AccountLink,
  error: Failure,
});

export { AccountLink as Success } from "../../link.ts";
