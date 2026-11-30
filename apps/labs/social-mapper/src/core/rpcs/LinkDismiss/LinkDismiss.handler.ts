/**
 * Serves the `LinkDismiss` operation from the links.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Effect from "effect/Effect";
import { Links } from "../../link.ts";
import type * as Rpc from "effect/rpc/Rpc";
import type { Contract, Payload } from "./LinkDismiss.contract.ts";

/**
 * **Details**
 *
 * Checked against its contract here, so a drift between the two is reported in
 * this file and not where the layer is assembled.
 *
 * **Example** (Hand the handler to a layer)
 *
 * ```ts import.meta.vitest name="Hand the LinkDismiss handler to a layer"
 * import { Handler } from "@/core/rpcs/LinkDismiss/LinkDismiss.handler"
 * import * as P from "effect/Predicate"
 *
 * P.isFunction(Handler) // => true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const Handler = Effect.fn("PartyRpcs.LinkDismiss")(({ account, party }: Payload) =>
  Links.use((links) => links.dismiss(party, account))
) satisfies Rpc.ToHandlerFn<typeof Contract>;
