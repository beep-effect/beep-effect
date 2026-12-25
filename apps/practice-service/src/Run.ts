/**
 * Running one program over one layer.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Effect from "effect/Effect";
import { dual } from "effect/Function";
import * as Layer from "effect/Layer";

/**
 * Run a program over a layer that lives exactly as long as the program.
 *
 * **Details**
 *
 * The layer is released when the program ends, fails or is interrupted. What
 * the layer does not provide stays a requirement of the result.
 *
 * **Example** (Run a program over its service)
 *
 * ```ts
 * import * as Context from "effect/Context"
 * import * as Effect from "effect/Effect"
 * import * as Layer from "effect/Layer"
 * import { runWith } from "@/Run"
 *
 * class Port extends Context.Service<Port, { readonly value: number }>()("example/Port") {}
 *
 * const program = Effect.map(Port, (port) => port.value)
 * console.log(Effect.runSync(runWith(program, Layer.succeed(Port, Port.of({ value: 8787 }))))) // 8787
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const runWith: {
  <ROut, E2, R2>(
    layer: Layer.Layer<ROut, E2, R2>
  ): <A, E, R>(program: Effect.Effect<A, E, R>) => Effect.Effect<A, E | E2, Exclude<R, ROut> | R2>;
  <A, E, R, ROut, E2, R2>(
    program: Effect.Effect<A, E, R>,
    layer: Layer.Layer<ROut, E2, R2>
  ): Effect.Effect<A, E | E2, Exclude<R, ROut> | R2>;
} = dual(
  2,
  <A, E, R, ROut, E2, R2>(
    program: Effect.Effect<A, E, R>,
    layer: Layer.Layer<ROut, E2, R2>
  ): Effect.Effect<A, E | E2, Exclude<R, ROut> | R2> =>
    layer.pipe(
      Layer.build,
      Effect.flatMap((context) => Effect.provide(program, context)),
      Effect.scoped
    )
);
