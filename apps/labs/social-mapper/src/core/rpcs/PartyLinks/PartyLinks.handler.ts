/**
 * Serves the `PartyLinks` operation from the links.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Effect from "effect/Effect";
import { Links } from "../../link.ts";
import type * as Rpc from "effect/rpc/Rpc";
import type { Contract, Payload } from "./PartyLinks.contract.ts";

/**
 * **Details**
 *
 * Checked against its contract here, so a drift between the two is reported in
 * this file and not where the layer is assembled.
 *
 * **Example** (Hand the handler to a layer)
 *
 * ```ts import.meta.vitest name="Hand the PartyLinks handler to a layer"
 * import { Handler } from "@/core/rpcs/PartyLinks/PartyLinks.handler"
 * import * as P from "effect/Predicate"
 *
 * P.isFunction(Handler) // => true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const Handler = Effect.fn("PartyRpcs.PartyLinks")(({ party }: Payload) =>
  Links.use((links) => links.linksOf(party))
) satisfies Rpc.ToHandlerFn<typeof Contract>;
