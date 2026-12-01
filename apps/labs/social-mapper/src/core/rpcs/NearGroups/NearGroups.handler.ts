/**
 * Serves the `NearGroups` operation from the duplicates reader.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Effect from "effect/Effect";
import { Duplicates } from "../../duplicate.ts";
import type * as Rpc from "effect/rpc/Rpc";
import type { Contract, Payload } from "./NearGroups.contract.ts";

/**
 * **Details**
 *
 * Checked against its contract here, so a drift between the two is reported in
 * this file and not where the layer is assembled.
 *
 * **Example** (Hand the handler to a layer)
 *
 * ```ts import.meta.vitest name="Hand the NearGroups handler to a layer"
 * import { Handler } from "@/core/rpcs/NearGroups/NearGroups.handler"
 * import * as P from "effect/Predicate"
 *
 * P.isFunction(Handler) // => true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const Handler = Effect.fn("PartyRpcs.NearGroups")(({ party }: Payload) =>
  Duplicates.use((duplicates) => duplicates.groups(party))
) satisfies Rpc.ToHandlerFn<typeof Contract>;
