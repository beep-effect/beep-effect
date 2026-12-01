/**
 * Serves the `SurfaceDownload` operation from the slot downloads.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Effect from "effect/Effect";
import { SlotDownloads } from "../../surface.download.ts";
import type * as Rpc from "effect/rpc/Rpc";
import type { Contract, Payload } from "./SurfaceDownload.contract.ts";

/**
 * **Details**
 *
 * Checked against its contract here, so a drift between the two is reported in
 * this file and not where the layer is assembled.
 *
 * **Example** (Hand the handler to a layer)
 *
 * ```ts import.meta.vitest name="Hand the SurfaceDownload handler to a layer"
 * import { Handler } from "@/core/rpcs/SurfaceDownload/SurfaceDownload.handler"
 * import * as P from "effect/Predicate"
 *
 * P.isFunction(Handler) // => true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const Handler = Effect.fn("PartyRpcs.SurfaceDownload")(({ key }: Payload) =>
  SlotDownloads.use((downloads) => downloads.surface(key))
) satisfies Rpc.ToHandlerFn<typeof Contract>;
