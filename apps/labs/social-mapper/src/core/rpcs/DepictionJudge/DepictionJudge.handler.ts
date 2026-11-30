/**
 * Serves the `DepictionJudge` operation from the depictions.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { Depiction, Depictions, Judgement, Producer } from "../../depiction.ts";
import type * as Rpc from "effect/rpc/Rpc";
import type { Contract, Payload } from "./DepictionJudge.contract.ts";

/**
 * **Details**
 *
 * Checked against its contract here, so a drift between the two is reported in
 * this file and not where the layer is assembled.
 *
 * **Example** (Hand the handler to a layer)
 *
 * ```ts import.meta.vitest name="Hand the DepictionJudge handler to a layer"
 * import { Handler } from "@/core/rpcs/DepictionJudge/DepictionJudge.handler"
 * import * as P from "effect/Predicate"
 *
 * P.isFunction(Handler) // => true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const Handler = Effect.fn("PartyRpcs.DepictionJudge")(function* ({ asset, party, verdict }: Payload) {
  const at = yield* DateTime.now;
  const judgement = Judgement.make({ verdict, producer: Producer.cases.human.make({ at }) });
  return yield* Depictions.use((depictions) => depictions.judge(Depiction.make({ party, asset, judgement })));
}) satisfies Rpc.ToHandlerFn<typeof Contract>;
