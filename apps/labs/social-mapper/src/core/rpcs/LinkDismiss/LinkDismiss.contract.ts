/**
 * The `LinkDismiss` operation of the party contract: turn a suggested link down.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as Ids from "@beep/party-domain/Ids";
import { PartyId } from "@beep/shared-domain/identity/Party";
import * as Rpc from "effect/rpc/Rpc";
import * as S from "effect/Schema";
import { AccountLink, LinkNotFound, LinkSettled } from "../../link.ts";
import { StorageFailed } from "../../storage.ts";

const $I = $SocialMapperId.create("core/rpcs/LinkDismiss");

/**
 * **Example** (Turn a suggestion down)
 *
 * ```ts import.meta.vitest name="Turn a suggestion down (LinkDismiss)"
 * import { Payload } from "@/core/rpcs/LinkDismiss/LinkDismiss.contract"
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
  }).pipe($I.annoteSchema("Payload", { description: "The party and the account of the suggestion to turn down." }))
) {}

/**
 * **Example** (Report a suggestion that is not held)
 *
 * ```ts import.meta.vitest name="Report a suggestion that is not held (LinkDismiss)"
 * import { Failure } from "@/core/rpcs/LinkDismiss/LinkDismiss.contract"
 * import { LinkNotFound } from "@/core/link"
 * import * as Ids from "@beep/party-domain/Ids"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import * as S from "effect/Schema"
 *
 * S.is(Failure)(LinkNotFound.make({ party: PartyId.make(1), account: Ids.AccountId.make("party-acct:instagram:1") })) // => true
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export const Failure = S.Union([LinkNotFound, LinkSettled, StorageFailed]).pipe(
  $I.annoteSchema("Failure", { description: "Why the suggestion could not be turned down." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Failure = typeof Failure.Type;

/**
 * Dismisses a proposed suggestion, which is kept so it is not suggested again.
 *
 * **Example** (Read the operation's tag)
 *
 * ```ts import.meta.vitest name="Read the LinkDismiss operation's tag"
 * import { Contract } from "@/core/rpcs/LinkDismiss/LinkDismiss.contract"
 *
 * Contract._tag // => "LinkDismiss"
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const Contract = Rpc.make("LinkDismiss", {
  payload: Payload,
  success: AccountLink,
  error: Failure,
});

export { AccountLink as Success } from "../../link.ts";
