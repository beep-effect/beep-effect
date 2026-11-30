/**
 * The `DepictionClear` operation of the party contract: return an asset to unjudged for a party.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as Sha256 from "@beep/schema/Sha256";
import { PartyId } from "@beep/shared-domain/identity/Party";
import * as Rpc from "effect/rpc/Rpc";
import * as S from "effect/Schema";
import { StorageFailed } from "../../storage.ts";

const $I = $SocialMapperId.create("core/rpcs/DepictionClear");

/**
 * **Example** (Withdraw a verdict)
 *
 * ```ts import.meta.vitest name="Withdraw a verdict (DepictionClear)"
 * import { Payload } from "@/core/rpcs/DepictionClear/DepictionClear.contract"
 * import * as Sha256 from "@beep/schema/Sha256"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 *
 * Payload.make({ party: PartyId.make(1), asset: Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855") }).party // => PartyId.make(1)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Payload extends S.Opaque<Payload, { readonly brand: unique symbol }>()(
  S.Struct({
    party: PartyId,
    asset: Sha256.Sha256Hex.pipe(S.annotateKey({ description: "The asset whose verdict is withdrawn." })),
  }).pipe($I.annoteSchema("Payload", { description: "The party and the asset whose verdict is withdrawn." }))
) {}

/**
 * **Example** (Expect no value back)
 *
 * ```ts import.meta.vitest name="Expect no value back (DepictionClear)"
 * import { Success } from "@/core/rpcs/DepictionClear/DepictionClear.contract"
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
 * Withdraws the verdict, so the asset is unjudged for the party; clearing an unjudged asset does nothing.
 *
 * **Example** (Read the operation's tag)
 *
 * ```ts import.meta.vitest name="Read the DepictionClear operation's tag"
 * import { Contract } from "@/core/rpcs/DepictionClear/DepictionClear.contract"
 *
 * Contract._tag // => "DepictionClear"
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const Contract = Rpc.make("DepictionClear", {
  payload: Payload,
  success: Success,
  error: StorageFailed,
});

export { StorageFailed as Failure } from "../../storage.ts";
