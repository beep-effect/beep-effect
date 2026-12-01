/**
 * The `SurfaceMapWatch` operation of the party contract: follow a surface while a run fills it.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as Rpc from "effect/rpc/Rpc";
import * as S from "effect/Schema";
import { StorageFailed } from "../../storage.ts";
import { Surface, SurfaceKey } from "../../surface.ts";

const $I = $SocialMapperId.create("core/rpcs/SurfaceMapWatch");

/**
 * **Example** (Name the surface to follow)
 *
 * ```ts import.meta.vitest name="Name the surface to follow (SurfaceMapWatch)"
 * import { Payload } from "@/core/rpcs/SurfaceMapWatch/SurfaceMapWatch.contract"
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
  }).pipe($I.annoteSchema("Payload", { description: "The surface whose crawl is followed." }))
) {}

/**
 * Streams the surface as it stands and then after every stored page, ending when the run does.
 *
 * **Example** (Read the operation's tag)
 *
 * ```ts import.meta.vitest name="Read the SurfaceMapWatch operation's tag"
 * import { Contract } from "@/core/rpcs/SurfaceMapWatch/SurfaceMapWatch.contract"
 *
 * Contract._tag // => "SurfaceMapWatch"
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const Contract = Rpc.make("SurfaceMapWatch", {
  payload: Payload,
  success: Surface,
  error: StorageFailed,
  stream: true,
});

export { StorageFailed as Failure } from "../../storage.ts";
export { Surface as Success } from "../../surface.ts";
