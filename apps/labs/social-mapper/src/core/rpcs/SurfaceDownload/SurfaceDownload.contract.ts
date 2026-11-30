/**
 * The `SurfaceDownload` operation of the party contract: save the files a surface's posts still lack.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as Rpc from "effect/rpc/Rpc";
import * as S from "effect/Schema";
import { StorageFailed } from "../../storage.ts";
import { SlotReport } from "../../surface.download.ts";
import { SurfaceKey } from "../../surface.ts";

const $I = $SocialMapperId.create("core/rpcs/SurfaceDownload");

/**
 * **Example** (Name the surface to save)
 *
 * ```ts import.meta.vitest name="Name the surface to save (SurfaceDownload)"
 * import { Payload } from "@/core/rpcs/SurfaceDownload/SurfaceDownload.contract"
 * import { SurfaceKey, SurfaceListing } from "@/core/surface"
 * import * as Ids from "@beep/party-domain/Ids"
 *
 * Payload.make({
 *   key: SurfaceKey.make({ account: Ids.AccountId.make("party-acct:redgifs:1"), listing: SurfaceListing.cases.redgifs.make({}) }),
 * }).key.listing.platform // => "redgifs"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Payload extends S.Opaque<Payload, { readonly brand: unique symbol }>()(
  S.Struct({
    key: SurfaceKey,
  }).pipe($I.annoteSchema("Payload", { description: "The surface whose pending media slots are saved." }))
) {}

/**
 * Saves every media slot of the surface's posts that has no file yet and answers with what was saved, already held and refused; a refused slot is reported, not raised.
 *
 * **Example** (Read the operation's tag)
 *
 * ```ts import.meta.vitest name="Read the SurfaceDownload operation's tag"
 * import { Contract } from "@/core/rpcs/SurfaceDownload/SurfaceDownload.contract"
 *
 * Contract._tag // => "SurfaceDownload"
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const Contract = Rpc.make("SurfaceDownload", {
  payload: Payload,
  success: SlotReport,
  error: StorageFailed,
});

export { StorageFailed as Failure } from "../../storage.ts";
export { SlotReport as Success } from "../../surface.download.ts";
