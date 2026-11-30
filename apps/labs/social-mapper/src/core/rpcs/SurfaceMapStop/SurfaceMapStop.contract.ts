/**
 * The `SurfaceMapStop` operation of the party contract: stop the run over one surface.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as Rpc from "effect/rpc/Rpc";
import * as S from "effect/Schema";
import { StorageFailed } from "../../storage.ts";
import { Surface, SurfaceKey } from "../../surface.ts";

const $I = $SocialMapperId.create("core/rpcs/SurfaceMapStop");

/**
 * **Example** (Name the surface to stop)
 *
 * ```ts import.meta.vitest name="Name the surface to stop (SurfaceMapStop)"
 * import { Payload } from "@/core/rpcs/SurfaceMapStop/SurfaceMapStop.contract"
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
  }).pipe($I.annoteSchema("Payload", { description: "The surface whose run is stopped." }))
) {}

/**
 * Stops the run, if one is reading the surface, and answers with the surface it left.
 *
 * **Example** (Read the operation's tag)
 *
 * ```ts import.meta.vitest name="Read the SurfaceMapStop operation's tag"
 * import { Contract } from "@/core/rpcs/SurfaceMapStop/SurfaceMapStop.contract"
 *
 * Contract._tag // => "SurfaceMapStop"
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const Contract = Rpc.make("SurfaceMapStop", {
  payload: Payload,
  success: Surface,
  error: StorageFailed,
});

export { StorageFailed as Failure } from "../../storage.ts";
export { Surface as Success } from "../../surface.ts";
