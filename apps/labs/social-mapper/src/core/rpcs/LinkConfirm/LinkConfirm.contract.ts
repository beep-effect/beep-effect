/**
 * The `LinkConfirm` operation of the party contract: keep a suggested link.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as Ids from "@beep/party-domain/Ids";
import { PartyId } from "@beep/shared-domain/identity/Party";
import * as Rpc from "effect/rpc/Rpc";
import * as S from "effect/Schema";
import { AccountClaimed, AccountLink, LinkNotFound, LinkSettled } from "../../link.ts";
import { StorageFailed } from "../../storage.ts";

const $I = $SocialMapperId.create("core/rpcs/LinkConfirm");

/**
 * **Example** (Keep a suggestion)
 *
 * ```ts import.meta.vitest name="Keep a suggestion (LinkConfirm)"
 * import { Payload } from "@/core/rpcs/LinkConfirm/LinkConfirm.contract"
 * import * as Ids from "@beep/party-domain/Ids"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 *
 * Payload.make({ party: PartyId.make(1), account: Ids.AccountId.make("party-acct:instagram:1") }).party // => PartyId.make(1)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Payload extends S.Opaque<Payload, { readonly brand: unique symbol }>()(
  S.Struct({
    party: PartyId,
    account: Ids.AccountId,
  }).pipe($I.annoteSchema("Payload", { description: "The party and the account of the suggestion to keep." }))
) {}

/**
 * **Example** (Refuse a suggestion already answered)
 *
 * ```ts import.meta.vitest name="Refuse a suggestion already answered (LinkConfirm)"
 * import { Failure } from "@/core/rpcs/LinkConfirm/LinkConfirm.contract"
 * import { LinkSettled } from "@/core/link"
 * import * as Ids from "@beep/party-domain/Ids"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import * as S from "effect/Schema"
 *
 * S.is(Failure)(LinkSettled.make({ party: PartyId.make(1), account: Ids.AccountId.make("party-acct:instagram:1") })) // => true
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export const Failure = S.Union([LinkNotFound, LinkSettled, AccountClaimed, StorageFailed]).pipe(
  $I.annoteSchema("Failure", { description: "Why the suggestion could not be kept." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Failure = typeof Failure.Type;

/**
 * Confirms a proposed suggestion and answers with the link as it now stands.
 *
 * **Example** (Read the operation's tag)
 *
 * ```ts import.meta.vitest name="Read the LinkConfirm operation's tag"
 * import { Contract } from "@/core/rpcs/LinkConfirm/LinkConfirm.contract"
 *
 * Contract._tag // => "LinkConfirm"
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const Contract = Rpc.make("LinkConfirm", {
  payload: Payload,
  success: AccountLink,
  error: Failure,
});

export { AccountLink as Success } from "../../link.ts";
