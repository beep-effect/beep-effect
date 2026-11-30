/**
 * The `LinkRemove` operation of the party contract: part a party from one of its accounts.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as Ids from "@beep/party-domain/Ids";
import { PartyId } from "@beep/shared-domain/identity/Party";
import * as Rpc from "effect/rpc/Rpc";
import * as S from "effect/Schema";
import { LinkNotFound } from "../../link.ts";
import { StorageFailed } from "../../storage.ts";

const $I = $SocialMapperId.create("core/rpcs/LinkRemove");

/**
 * **Example** (Part an account from a party)
 *
 * ```ts import.meta.vitest name="Part an account from a party (LinkRemove)"
 * import { Payload } from "@/core/rpcs/LinkRemove/LinkRemove.contract"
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
  }).pipe($I.annoteSchema("Payload", { description: "The party and the account to part." }))
) {}

/**
 * **Example** (Expect no value back)
 *
 * ```ts import.meta.vitest name="Expect no value back (LinkRemove)"
 * import { Success } from "@/core/rpcs/LinkRemove/LinkRemove.contract"
 * import * as S from "effect/Schema"
 *
 * S.is(Success)(undefined) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const Success = S.Void;

/**
 * **Example** (Report a link to remove that is not held)
 *
 * ```ts import.meta.vitest name="Report a link to remove that is not held (LinkRemove)"
 * import { Failure } from "@/core/rpcs/LinkRemove/LinkRemove.contract"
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
export const Failure = S.Union([LinkNotFound, StorageFailed]).pipe(
  $I.annoteSchema("Failure", { description: "Why the link could not be removed." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Failure = typeof Failure.Type;

/**
 * Removes the link, whatever its basis; the account stays held with no party.
 *
 * **Example** (Read the operation's tag)
 *
 * ```ts import.meta.vitest name="Read the LinkRemove operation's tag"
 * import { Contract } from "@/core/rpcs/LinkRemove/LinkRemove.contract"
 *
 * Contract._tag // => "LinkRemove"
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const Contract = Rpc.make("LinkRemove", {
  payload: Payload,
  success: Success,
  error: Failure,
});
