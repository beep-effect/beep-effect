/**
 * The `ReferenceAdd` operation of the party contract: add a reference image to a party.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema/LiteralKit";
import * as Sha256 from "@beep/schema/Sha256";
import { PartyId } from "@beep/shared-domain/identity/Party";
import * as Rpc from "effect/rpc/Rpc";
import * as S from "effect/Schema";
import * as Tuple from "effect/Tuple";
import { UnsupportedMedia } from "../../asset.ts";
import { PartyNotFound, PartyProfile, ReferenceNotHeld } from "../../party.ts";
import { StorageFailed } from "../../storage.ts";

const $I = $SocialMapperId.create("core/rpcs/ReferenceAdd");

const SourceKind = LiteralKit(["upload", "held"]).pipe(
  $I.annoteSchema("SourceKind", {
    description: "Whether a reference image arrives as new bytes or names an asset the lab already holds.",
  })
);

class UploadSource extends S.Opaque<UploadSource, { readonly brand: unique symbol }>()(
  S.Struct({
    from: S.tag("upload"),
    bytes: S.Uint8ArrayFromBase64.pipe(S.annotateKey({ description: "The bytes of the picture, base64 on the wire." })),
  }).pipe($I.annoteSchema("UploadSource", { description: "A reference image the operator hands in." }))
) {}

declare namespace UploadSource {
  export interface Encoded {
    readonly bytes: string;
    readonly from: "upload";
  }
}

class HeldSource extends S.Opaque<HeldSource, { readonly brand: unique symbol }>()(
  S.Struct({
    from: S.tag("held"),
    asset: Sha256.Sha256Hex.pipe(S.annotateKey({ description: "A mapped asset promoted to a reference image." })),
  }).pipe($I.annoteSchema("HeldSource", { description: "A reference image taken from an asset the lab holds." }))
) {}

declare namespace HeldSource {
  export interface Encoded {
    readonly asset: string;
    readonly from: "held";
  }
}

/**
 * **Example** (Promote a held asset)
 *
 * ```ts import.meta.vitest name="Promote a held asset (ReferenceAdd)"
 * import { ReferenceSource } from "@/core/rpcs/ReferenceAdd/ReferenceAdd.contract"
 * import * as Sha256 from "@beep/schema/Sha256"
 *
 * const asset = Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
 * ReferenceSource.guards.held(ReferenceSource.cases.held.make({ asset })) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const ReferenceSource = SourceKind.mapMembers(() => Tuple.make(UploadSource, HeldSource)).pipe(
  S.toTaggedUnion("from"),
  $I.annoteSchema("ReferenceSource", {
    description: "Where a new reference image comes from, discriminated by `from`.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type ReferenceSource = typeof ReferenceSource.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace ReferenceSource {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = UploadSource.Encoded | HeldSource.Encoded;
}

/**
 * **Example** (Hand in a new picture)
 *
 * ```ts import.meta.vitest name="Hand in a new picture (ReferenceAdd)"
 * import { Payload, ReferenceSource } from "@/core/rpcs/ReferenceAdd/ReferenceAdd.contract"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 *
 * const source = ReferenceSource.cases.upload.make({ bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) })
 * Payload.make({ party: PartyId.make(1), source }).source.from // => "upload"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Payload extends S.Opaque<Payload, { readonly brand: unique symbol }>()(
  S.Struct({
    party: PartyId,
    source: ReferenceSource,
  }).pipe($I.annoteSchema("Payload", { description: "The party and the reference image to add to it." }))
) {}

/**
 * **Example** (Refuse an asset the lab does not hold)
 *
 * ```ts import.meta.vitest name="Refuse an asset the lab does not hold (ReferenceAdd)"
 * import { ReferenceNotHeld } from "@/core/party"
 * import { Failure } from "@/core/rpcs/ReferenceAdd/ReferenceAdd.contract"
 * import * as Sha256 from "@beep/schema/Sha256"
 * import * as S from "effect/Schema"
 *
 * const asset = Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
 * S.is(Failure)(ReferenceNotHeld.make({ asset })) // => true
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export const Failure = S.Union([PartyNotFound, ReferenceNotHeld, UnsupportedMedia, StorageFailed]).pipe(
  $I.annoteSchema("Failure", { description: "Why the reference image could not be added." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Failure = typeof Failure.Type;

/**
 * Stores the picture when it is new, adds it to the party's reference set and answers with the profile.
 *
 * **Example** (Read the operation's tag)
 *
 * ```ts import.meta.vitest name="Read the ReferenceAdd operation's tag"
 * import { Contract } from "@/core/rpcs/ReferenceAdd/ReferenceAdd.contract"
 *
 * Contract._tag // => "ReferenceAdd"
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const Contract = Rpc.make("ReferenceAdd", {
  payload: Payload,
  success: PartyProfile,
  error: Failure,
});

export { PartyProfile as Success } from "../../party.ts";
