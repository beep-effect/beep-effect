/**
 * Serves the `ReferenceAdd` operation from the asset store and the parties.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Effect from "effect/Effect";
import { Parties } from "../../party.ts";
import { upload } from "../Upload.ts";
import { ReferenceSource } from "./ReferenceAdd.contract.ts";
import type * as Rpc from "effect/rpc/Rpc";
import type { Contract, Payload } from "./ReferenceAdd.contract.ts";

const assetOf = ReferenceSource.match({
  upload: ({ bytes }) => upload(bytes),
  held: ({ asset }) => Effect.succeed(asset),
});

/**
 * **Details**
 *
 * Checked against its contract here, so a drift between the two is reported in
 * this file and not where the layer is assembled.
 *
 * **Example** (Hand the handler to a layer)
 *
 * ```ts import.meta.vitest name="Hand the ReferenceAdd handler to a layer"
 * import { Handler } from "@/core/rpcs/ReferenceAdd/ReferenceAdd.handler"
 * import * as P from "effect/Predicate"
 *
 * P.isFunction(Handler) // => true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const Handler = Effect.fn("PartyRpcs.ReferenceAdd")(function* ({ party, source }: Payload) {
  const asset = yield* assetOf(source);
  return yield* Parties.use((parties) => parties.addReference(party, asset));
}) satisfies Rpc.ToHandlerFn<typeof Contract>;
