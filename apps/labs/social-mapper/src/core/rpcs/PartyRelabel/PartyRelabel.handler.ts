/**
 * Serves the `PartyRelabel` operation from the parties.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Effect from "effect/Effect";
import { Parties } from "../../party.ts";
import type * as Rpc from "effect/rpc/Rpc";
import type { Contract, Payload } from "./PartyRelabel.contract.ts";

/**
 * **Details**
 *
 * Checked against its contract here, so a drift between the two is reported in
 * this file and not where the layer is assembled.
 *
 * **Example** (Hand the handler to a layer)
 *
 * ```ts import.meta.vitest name="Hand the PartyRelabel handler to a layer"
 * import { Handler } from "@/core/rpcs/PartyRelabel/PartyRelabel.handler"
 * import * as P from "effect/Predicate"
 *
 * P.isFunction(Handler) // => true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const Handler = Effect.fn("PartyRpcs.PartyRelabel")(({ label, party }: Payload) =>
  Parties.use((parties) => parties.relabel(party, label))
) satisfies Rpc.ToHandlerFn<typeof Contract>;
