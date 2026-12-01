/**
 * Serves the `ReviewQueue` operation from the depictions.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Stream from "effect/Stream";
import { Depictions } from "../../depiction.ts";
import type * as Rpc from "effect/rpc/Rpc";
import type { Contract } from "./ReviewQueue.contract.ts";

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
export const Handler = (({ party }) =>
  Stream.unwrap(Depictions.useSync((depictions) => depictions.queue(party)))) satisfies Rpc.ToHandlerFn<
  typeof Contract
>;
