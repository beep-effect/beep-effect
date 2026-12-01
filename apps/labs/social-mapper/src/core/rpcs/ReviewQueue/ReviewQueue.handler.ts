/**
 * Serves the `ReviewQueue` operation from the depictions.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Effect from "effect/Effect";
import { Depictions } from "../../depiction.ts";
import type * as Rpc from "effect/rpc/Rpc";
import type { Contract, Payload } from "./ReviewQueue.contract.ts";

/**
 * **Details**
 *
 * Checked against its contract here, so a drift between the two is reported in
 * this file and not where the layer is assembled.
 *
 * **Example** (Hand the handler to a layer)
 *
 * ```ts import.meta.vitest name="Hand the ReviewQueue handler to a layer"
 * import { Handler } from "@/core/rpcs/ReviewQueue/ReviewQueue.handler"
 * import * as P from "effect/Predicate"
 *
 * P.isFunction(Handler) // => true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const Handler = Effect.fn("PartyRpcs.ReviewQueue")(({ party, window }: Payload) =>
  Depictions.use((depictions) => depictions.queue(party, window))
) satisfies Rpc.ToHandlerFn<typeof Contract>;
