/**
 * The `DepictionJudge` operation of the party contract: record the operator's verdict on one asset.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as Sha256 from "@beep/schema/Sha256";
import { PartyId } from "@beep/shared-domain/identity/Party";
import * as Rpc from "effect/rpc/Rpc";
import * as S from "effect/Schema";
import { AssetNotFound } from "../../asset.ts";
import { Verdict } from "../../depiction.ts";
import { PartyNotFound } from "../../party.ts";
import { StorageFailed } from "../../storage.ts";

const $I = $SocialMapperId.create("core/rpcs/DepictionJudge");

/**
 * **Details**
 *
 * The payload carries the verdict alone: the server records the operator as
 * its producer, stamped with the instant it arrives, so a client cannot claim
 * a model's judgement.
 *
 * **Example** (Keep a picture as depicting the party)
 *
 * ```ts import.meta.vitest name="Keep a picture as depicting the party (DepictionJudge)"
 * import { Payload } from "@/core/rpcs/DepictionJudge/DepictionJudge.contract"
 * import * as Sha256 from "@beep/schema/Sha256"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 *
 * const asset = Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
 * Payload.make({ party: PartyId.make(1), asset, verdict: "depicted" }).verdict // => "depicted"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Payload extends S.Opaque<Payload, { readonly brand: unique symbol }>()(
  S.Struct({
    party: PartyId,
    asset: Sha256.Sha256Hex.pipe(S.annotateKey({ description: "The asset the verdict is about." })),
    verdict: Verdict,
  }).pipe($I.annoteSchema("Payload", { description: "The operator's verdict on whether a party appears in an asset." }))
) {}

/**
 * **Example** (Expect no value back)
 *
 * ```ts import.meta.vitest name="Expect no value back (DepictionJudge)"
 * import { Success } from "@/core/rpcs/DepictionJudge/DepictionJudge.contract"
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
 * **Example** (Refuse a verdict on an asset that is not held)
 *
 * ```ts import.meta.vitest name="Refuse a verdict on an asset that is not held (DepictionJudge)"
 * import { AssetNotFound } from "@/core/asset"
 * import { Failure } from "@/core/rpcs/DepictionJudge/DepictionJudge.contract"
 * import * as Sha256 from "@beep/schema/Sha256"
 * import * as S from "effect/Schema"
 *
 * const asset = Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
 * S.is(Failure)(AssetNotFound.make({ asset })) // => true
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export const Failure = S.Union([PartyNotFound, AssetNotFound, StorageFailed]).pipe(
  $I.annoteSchema("Failure", { description: "Why the verdict could not be recorded." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Failure = typeof Failure.Type;

/**
 * Records the verdict as the operator's, replacing any earlier one for the party and asset.
 *
 * **Example** (Read the operation's tag)
 *
 * ```ts import.meta.vitest name="Read the DepictionJudge operation's tag"
 * import { Contract } from "@/core/rpcs/DepictionJudge/DepictionJudge.contract"
 *
 * Contract._tag // => "DepictionJudge"
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const Contract = Rpc.make("DepictionJudge", {
  payload: Payload,
  success: Success,
  error: Failure,
});
