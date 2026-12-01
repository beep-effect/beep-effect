/**
 * The `LinkDisplaced` operation of the party contract: list the claims a fold of accounts could not keep.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as Ids from "@beep/party-domain/Ids";
import * as Rpc from "effect/rpc/Rpc";
import * as S from "effect/Schema";
import { DisplacedLink } from "../../link.ts";
import { StorageFailed } from "../../storage.ts";

const $I = $SocialMapperId.create("core/rpcs/LinkDisplaced");

/**
 * **Example** (Name the account whose displaced claims are listed)
 *
 * ```ts import.meta.vitest name="Name the account whose displaced claims are listed (LinkDisplaced)"
 * import { Payload } from "@/core/rpcs/LinkDisplaced/LinkDisplaced.contract"
 * import * as Ids from "@beep/party-domain/Ids"
 *
 * Payload.make({ account: Ids.AccountId.make("party-acct:instagram:1") }).account // => "party-acct:instagram:1"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Payload extends S.Opaque<Payload, { readonly brand: unique symbol }>()(
  S.Struct({
    account: Ids.AccountId,
  }).pipe($I.annoteSchema("Payload", { description: "The account whose displaced claims are listed." }))
) {}

/**
 * **Example** (Accept an account no fold displaced a claim on)
 *
 * ```ts import.meta.vitest name="Accept an account no fold displaced a claim on (LinkDisplaced)"
 * import { Success } from "@/core/rpcs/LinkDisplaced/LinkDisplaced.contract"
 * import * as S from "effect/Schema"
 *
 * S.is(Success)([]) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const Success = S.Array(DisplacedLink).pipe(
  $I.annoteSchema("Success", {
    description: "The confirmed claims a fold displaced on the account, in the order the folds made them.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Success = typeof Success.Type;

/**
 * Lists the confirmed claims a fold of accounts displaced on the account.
 *
 * **Example** (Read the operation's tag)
 *
 * ```ts import.meta.vitest name="Read the LinkDisplaced operation's tag"
 * import { Contract } from "@/core/rpcs/LinkDisplaced/LinkDisplaced.contract"
 *
 * Contract._tag // => "LinkDisplaced"
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const Contract = Rpc.make("LinkDisplaced", {
  payload: Payload,
  success: Success,
  error: StorageFailed,
});

export { StorageFailed as Failure } from "../../storage.ts";
