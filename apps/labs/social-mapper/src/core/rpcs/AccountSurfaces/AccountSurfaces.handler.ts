/**
 * Serves the `AccountSurfaces` operation from the posts.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Effect from "effect/Effect";
import { Posts } from "../../post.ts";
import type * as Rpc from "effect/rpc/Rpc";
import type { Contract, Payload } from "./AccountSurfaces.contract.ts";

/**
 * **Details**
 *
 * Checked against its contract here, so a drift between the two is reported in
 * this file and not where the layer is assembled.
 *
 * **Example** (Hand the handler to a layer)
 *
 * ```ts import.meta.vitest name="Hand the AccountSurfaces handler to a layer"
 * import { Handler } from "@/core/rpcs/AccountSurfaces/AccountSurfaces.handler"
 * import * as P from "effect/Predicate"
 *
 * P.isFunction(Handler) // => true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const Handler = Effect.fn("PartyRpcs.AccountSurfaces")(({ account }: Payload) =>
  Posts.use((posts) => posts.surfaces(account))
) satisfies Rpc.ToHandlerFn<typeof Contract>;
