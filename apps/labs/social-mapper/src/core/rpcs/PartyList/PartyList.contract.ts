/**
 * The `PartyList` operation of the party contract: list every party the lab keeps.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as Rpc from "effect/rpc/Rpc";
import * as S from "effect/Schema";
import { PartyProfile } from "../../party.ts";
import { StorageFailed } from "../../storage.ts";

const $I = $SocialMapperId.create("core/rpcs/PartyList");

/**
 * **Example** (Ask without arguments)
 *
 * ```ts import.meta.vitest name="Ask without arguments (PartyList)"
 * import { Payload } from "@/core/rpcs/PartyList/PartyList.contract"
 * import * as R from "effect/Record"
 *
 * R.size(Payload.make({})) // => 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Payload extends S.Opaque<Payload, { readonly brand: unique symbol }>()(
  S.Struct({}).pipe($I.annoteSchema("Payload", { description: "Nothing: every party is listed." }))
) {}

/**
 * **Example** (Accept a lab with no parties)
 *
 * ```ts import.meta.vitest name="Accept a lab with no parties"
 * import { Success } from "@/core/rpcs/PartyList/PartyList.contract"
 * import * as S from "effect/Schema"
 *
 * S.is(Success)([]) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const Success = S.Array(PartyProfile).pipe(
  $I.annoteSchema("Success", { description: "Every party the lab keeps, with its reference images." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Success = typeof Success.Type;

/**
 * Lists every party the lab keeps.
 *
 * **Example** (Read the operation's tag)
 *
 * ```ts import.meta.vitest name="Read the PartyList operation's tag"
 * import { Contract } from "@/core/rpcs/PartyList/PartyList.contract"
 *
 * Contract._tag // => "PartyList"
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const Contract = Rpc.make("PartyList", {
  payload: Payload,
  success: Success,
  error: StorageFailed,
});

export { StorageFailed as Failure } from "../../storage.ts";
