/**
 * Serves the `SurfacePosts` operation from the posts.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Stream from "effect/Stream";
import { Posts } from "../../post.ts";
import type * as Rpc from "effect/rpc/Rpc";
import type { Contract } from "./SurfacePosts.contract.ts";

/**
 * **Details**
 *
 * Checked against its contract here, so a drift between the two is reported in
 * this file and not where the layer is assembled.
 *
 * **Example** (Hand the handler to a layer)
 *
 * ```ts import.meta.vitest name="Hand the SurfacePosts handler to a layer"
 * import { Handler } from "@/core/rpcs/SurfacePosts/SurfacePosts.handler"
 * import * as P from "effect/Predicate"
 *
 * P.isFunction(Handler) // => true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const Handler = (({ key }) =>
  Stream.unwrap(Posts.useSync((posts) => posts.postsOn(key)))) satisfies Rpc.ToHandlerFn<typeof Contract>;
