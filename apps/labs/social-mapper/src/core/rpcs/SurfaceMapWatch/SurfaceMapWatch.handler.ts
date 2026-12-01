/**
 * Serves the `SurfaceMapWatch` operation from the surface runs.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Stream from "effect/Stream";
import { SurfaceRuns } from "../../surface.runs.ts";
import type * as Rpc from "effect/rpc/Rpc";
import type { Contract } from "./SurfaceMapWatch.contract.ts";

/**
 * **Details**
 *
 * Checked against its contract here, so a drift between the two is reported in
 * this file and not where the layer is assembled.
 *
 * **Example** (Hand the handler to a layer)
 *
 * ```ts import.meta.vitest name="Hand the SurfaceMapWatch handler to a layer"
 * import { Handler } from "@/core/rpcs/SurfaceMapWatch/SurfaceMapWatch.handler"
 * import * as P from "effect/Predicate"
 *
 * P.isFunction(Handler) // => true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const Handler = (({ key }) =>
  Stream.unwrap(SurfaceRuns.useSync((runs) => runs.watch(key)))) satisfies Rpc.ToHandlerFn<typeof Contract>;
