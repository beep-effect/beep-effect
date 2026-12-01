/**
 * The `SurfacePosts` operation of the party contract: stream the posts stored for one surface.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as Rpc from "effect/rpc/Rpc";
import * as S from "effect/Schema";
import { StoredPost } from "../../post.ts";
import { StorageFailed } from "../../storage.ts";
import { SurfaceKey } from "../../surface.ts";

const $I = $SocialMapperId.create("core/rpcs/SurfacePosts");

/**
 * **Example** (Name the surface whose posts are streamed)
 *
 * ```ts import.meta.vitest name="Name the surface whose posts are streamed (SurfacePosts)"
 * import { Payload } from "@/core/rpcs/SurfacePosts/SurfacePosts.contract"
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
  }).pipe($I.annoteSchema("Payload", { description: "The surface whose posts are streamed." }))
) {}

/**
 * Streams the posts a crawl found on the surface, newest first.
 *
 * **Example** (Read the operation's tag)
 *
 * ```ts import.meta.vitest name="Read the SurfacePosts operation's tag"
 * import { Contract } from "@/core/rpcs/SurfacePosts/SurfacePosts.contract"
 *
 * Contract._tag // => "SurfacePosts"
 * ```
 *
 * @category protocols
 * @since 0.0.0
 */
export const Contract = Rpc.make("SurfacePosts", {
  payload: Payload,
  success: StoredPost,
  error: StorageFailed,
  stream: true,
});

export { StoredPost as Success } from "../../post.ts";
export { StorageFailed as Failure } from "../../storage.ts";
