/**
 * The `AccountResolve` operation of the party contract: find or add the account a URL or handle names.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as Rpc from "effect/rpc/Rpc";
import * as S from "effect/Schema";
import { Account, AccountQuery, AccountUnresolved } from "../../account.ts";
import { StorageFailed } from "../../storage.ts";

const $I = $SocialMapperId.create("core/rpcs/AccountResolve");

/**
 * **Example** (Ask for an account by handle)
 *
 * ```ts import.meta.vitest name="Ask for an account by handle (AccountResolve)"
 * import { Payload } from "@/core/rpcs/AccountResolve/AccountResolve.contract"
 * import { AccountQuery } from "@/core/account"
 * import * as Identifier from "@beep/party-domain/Identifier"
 *
 * Payload.make({
 *   query: AccountQuery.cases.handle.make({ platform: "instagram", handle: Identifier.NormalizedHandle.make("example") }),
 * }).query.by // => "handle"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Payload extends S.Opaque<Payload, { readonly brand: unique symbol }>()(
  S.Struct({
    query: AccountQuery.pipe(
      S.annotateKey({ description: "What the operator typed: a listing URL or a handle on one site." })
    ),
  }).pipe($I.annoteSchema("Payload", { description: "The account the operator asked for." }))
) {}

/**
 * **Example** (Explain a URL that names no account)
 *
 * ```ts import.meta.vitest name="Explain a URL that names no account (AccountResolve)"
 * import { Failure } from "@/core/rpcs/AccountResolve/AccountResolve.contract"
 * import { AccountUnresolved } from "@/core/account"
 * import * as S from "effect/Schema"
 *
 * S.is(Failure)(AccountUnresolved.make({ platform: "instagram", detail: "a highlight names no account" })) // => true
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export const Failure = S.Union([AccountUnresolved, StorageFailed]).pipe(
  $I.annoteSchema("Failure", { description: "Why the account could not be resolved." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Failure = typeof Failure.Type;

/**
 * Finds the account the query names, adding it keyed by handle when it is new.
 *
 * **Example** (Read the operation's tag)
 *
 * ```ts import.meta.vitest name="Read the AccountResolve operation's tag"
 * import { Contract } from "@/core/rpcs/AccountResolve/AccountResolve.contract"
 *
 * Contract._tag // => "AccountResolve"
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const Contract = Rpc.make("AccountResolve", {
  payload: Payload,
  success: Account,
  error: Failure,
});

export { Account as Success } from "../../account.ts";
