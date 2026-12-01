/**
 * The `AccountSurfaces` operation of the party contract: list the surfaces kept for one account.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as Ids from "@beep/party-domain/Ids";
import * as Rpc from "effect/rpc/Rpc";
import * as S from "effect/Schema";
import { StorageFailed } from "../../storage.ts";
import { Surface } from "../../surface.ts";

const $I = $SocialMapperId.create("core/rpcs/AccountSurfaces");

/**
 * **Example** (Name the account whose surfaces are listed)
 *
 * ```ts import.meta.vitest name="Name the account whose surfaces are listed (AccountSurfaces)"
 * import { Payload } from "@/core/rpcs/AccountSurfaces/AccountSurfaces.contract"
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
  }).pipe($I.annoteSchema("Payload", { description: "The account whose surfaces are listed." }))
) {}

/**
 * **Example** (Accept an account with no surfaces)
 *
 * ```ts import.meta.vitest name="Accept an account with no surfaces (AccountSurfaces)"
 * import { Success } from "@/core/rpcs/AccountSurfaces/AccountSurfaces.contract"
 * import * as S from "effect/Schema"
 *
 * S.is(Success)([]) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const Success = S.Array(Surface).pipe(
  $I.annoteSchema("Success", {
    description: "Every listing of the account the lab keeps, with the state of its crawl.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Success = typeof Success.Type;

/**
 * Lists the surfaces kept for the account, in the order they were added.
 *
 * **Example** (Read the operation's tag)
 *
 * ```ts import.meta.vitest name="Read the AccountSurfaces operation's tag"
 * import { Contract } from "@/core/rpcs/AccountSurfaces/AccountSurfaces.contract"
 *
 * Contract._tag // => "AccountSurfaces"
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const Contract = Rpc.make("AccountSurfaces", {
  payload: Payload,
  success: Success,
  error: StorageFailed,
});

export { StorageFailed as Failure } from "../../storage.ts";
