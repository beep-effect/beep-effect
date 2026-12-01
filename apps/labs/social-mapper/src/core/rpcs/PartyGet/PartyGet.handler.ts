/**
 * Serves the `PartyGet` operation from the parties.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Effect from "effect/Effect";
import { Parties, PartyNotFound } from "../../party.ts";
import type * as Rpc from "effect/rpc/Rpc";
import type { Contract, Payload } from "./PartyGet.contract.ts";

/**
 * **Details**
 *
 * Checked against its contract here, so a drift between the two is reported in
 * this file and not where the layer is assembled.
 *
 * **Example** (Hand the handler to a layer)
 *
 * ```ts import.meta.vitest name="Hand the PartyGet handler to a layer"
 * import { Handler } from "@/core/rpcs/PartyGet/PartyGet.handler"
 * import * as P from "effect/Predicate"
 *
 * P.isFunction(Handler) // => true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const Handler = Effect.fn("PartyRpcs.PartyGet")(function* ({ party }: Payload) {
  const found = yield* Parties.use((parties) => parties.get(party));
  return yield* Effect.fromOption(found).pipe(Effect.mapError(() => PartyNotFound.make({ party })));
}) satisfies Rpc.ToHandlerFn<typeof Contract>;
