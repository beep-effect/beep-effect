/**
 * The `ReferenceRemove` operation of the party contract: drop a reference image from a party.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as Sha256 from "@beep/schema/Sha256";
import { PartyId } from "@beep/shared-domain/identity/Party";
import * as Rpc from "effect/rpc/Rpc";
import * as S from "effect/Schema";
import { CanonicalRemoval, NotAReference, PartyNotFound, PartyProfile } from "../../party.ts";
import { StorageFailed } from "../../storage.ts";

const $I = $SocialMapperId.create("core/rpcs/ReferenceRemove");

/**
 * **Example** (Drop a reference image)
 *
 * ```ts import.meta.vitest name="Drop a reference image (ReferenceRemove)"
 * import { Payload } from "@/core/rpcs/ReferenceRemove/ReferenceRemove.contract"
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
    asset: Sha256.Sha256Hex.pipe(
      S.annotateKey({ description: "The reference image to drop; the asset itself stays held." })
    ),
  }).pipe($I.annoteSchema("Payload", { description: "The party and the reference image to drop." }))
) {}

/**
 * **Example** (Refuse to drop the canonical image)
 *
 * ```ts import.meta.vitest name="Refuse to drop the canonical image (ReferenceRemove)"
 * import { Failure } from "@/core/rpcs/ReferenceRemove/ReferenceRemove.contract"
 * import { CanonicalRemoval } from "@/core/party"
 * import * as Sha256 from "@beep/schema/Sha256"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import * as S from "effect/Schema"
 *
 * S.is(Failure)(CanonicalRemoval.make({ party: PartyId.make(1), asset: Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855") })) // => true
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export const Failure = S.Union([PartyNotFound, NotAReference, CanonicalRemoval, StorageFailed]).pipe(
  $I.annoteSchema("Failure", { description: "Why the reference image could not be dropped." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Failure = typeof Failure.Type;

/**
 * Drops a reference image that is not canonical and answers with the profile.
 *
 * **Example** (Read the operation's tag)
 *
 * ```ts import.meta.vitest name="Read the ReferenceRemove operation's tag"
 * import { Contract } from "@/core/rpcs/ReferenceRemove/ReferenceRemove.contract"
 *
 * Contract._tag // => "ReferenceRemove"
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const Contract = Rpc.make("ReferenceRemove", {
  payload: Payload,
  success: PartyProfile,
  error: Failure,
});

export { PartyProfile as Success } from "../../party.ts";
