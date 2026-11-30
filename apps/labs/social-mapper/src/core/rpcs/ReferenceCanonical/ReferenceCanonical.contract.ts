/**
 * The `ReferenceCanonical` operation of the party contract: make one reference image the canonical one.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as Sha256 from "@beep/schema/Sha256";
import { PartyId } from "@beep/shared-domain/identity/Party";
import * as Rpc from "effect/rpc/Rpc";
import * as S from "effect/Schema";
import { NotAReference, PartyNotFound, PartyProfile } from "../../party.ts";
import { StorageFailed } from "../../storage.ts";

const $I = $SocialMapperId.create("core/rpcs/ReferenceCanonical");

/**
 * **Example** (Promote a reference image)
 *
 * ```ts import.meta.vitest name="Promote a reference image (ReferenceCanonical)"
 * import { Payload } from "@/core/rpcs/ReferenceCanonical/ReferenceCanonical.contract"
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
      S.annotateKey({ description: "The reference image that stands for the party from now on." })
    ),
  }).pipe($I.annoteSchema("Payload", { description: "The party and the reference image to make canonical." }))
) {}

/**
 * **Example** (Refuse an image outside the set)
 *
 * ```ts import.meta.vitest name="Refuse an image outside the set (ReferenceCanonical)"
 * import { Failure } from "@/core/rpcs/ReferenceCanonical/ReferenceCanonical.contract"
 * import { NotAReference } from "@/core/party"
 * import * as Sha256 from "@beep/schema/Sha256"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import * as S from "effect/Schema"
 *
 * S.is(Failure)(NotAReference.make({ party: PartyId.make(1), asset: Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855") })) // => true
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export const Failure = S.Union([PartyNotFound, NotAReference, StorageFailed]).pipe(
  $I.annoteSchema("Failure", { description: "Why the reference image could not be made canonical." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Failure = typeof Failure.Type;

/**
 * Makes one of the party's reference images canonical and answers with the profile.
 *
 * **Example** (Read the operation's tag)
 *
 * ```ts import.meta.vitest name="Read the ReferenceCanonical operation's tag"
 * import { Contract } from "@/core/rpcs/ReferenceCanonical/ReferenceCanonical.contract"
 *
 * Contract._tag // => "ReferenceCanonical"
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const Contract = Rpc.make("ReferenceCanonical", {
  payload: Payload,
  success: PartyProfile,
  error: Failure,
});

export { PartyProfile as Success } from "../../party.ts";
