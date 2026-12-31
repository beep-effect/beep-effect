/**
 * Whether this run may prompt a person: a human audience with a terminal on stdin and stdout, and `TERM` not
 * `dumb`.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

import { Audience, TerminalEnv } from "@beep/runtime-env"

import { $CliKitId } from "./internal/CliKitId.ts"
import { canPrompt } from "./internal/canPrompt.ts"

const $I = $CliKitId.create("CliInteractive")

/**
 * Whether this run may prompt a person: a human audience, with a terminal on
 * both standard input and standard output, and a `TERM` that is not `dumb`.
 *
 * **Details**
 *
 * A `Context.Reference`, not a `Context.Service`, for three reasons. It is one
 * boolean with a safe default, which is what a reference is for. A scoped
 * override, {@link CliInteractive.unless}, is a plain
 * `Effect.provideService`, so a command can switch prompting off for one
 * subtree without a layer. And forgetting to provide it is not a type error
 * but a harmless answer, since it reads `false` when no layer is provided: a
 * program that never wired it refuses to prompt rather than hanging on a
 * terminal that is not there. Read it with `yield* CliInteractive`.
 *
 * Because a reference's key type is `never`, {@link CliInteractive.layer} and
 * {@link CliInteractive.layerTest} are typed `Layer<never>`: they set the
 * reference rather than provide a service.
 *
 * **Example** (Read the safe interactivity default)
 *
 * ```ts import.meta.vitest name="Read the safe interactivity default"
 * import { CliInteractive } from "@beep/cli-kit/CliInteractive";
 * import * as Effect from "effect/Effect";
 *
 * Effect.runSync(CliInteractive) // => false
 * ```
 *
 * @category services
 */
export class CliInteractive extends Context.Reference<boolean>($I`CliInteractive`, {
  defaultValue: () => false
}) {
  /**
   * Decide from the audience and the terminal: `true` only for a human audience with a terminal on both
   * standard input and standard output, and a `TERM` that is not `dumb`.
   *
   * **Details**
   *
   * A dumb terminal is a terminal, but it cannot move the cursor or take synchronized output, which a prompt or a
   * screen redrawing in place needs: it gets what a pipe gets. `TERM` is read through the ambient `ConfigProvider`,
   * as `@beep/runtime-env` reads the environment, so it adds no requirement; a test fixes it with
   * `Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ TERM: "dumb" }))`.
   *
   * Bind the layer to a constant and provide it once; `Audience` and `TerminalEnv` come from `@beep/runtime-env`.
   *
   * **Example** (Inspect the audience and terminal decision layer)
   *
   * ```ts import.meta.vitest name="Inspect the audience and terminal decision layer"
   * import { CliInteractive } from "@beep/cli-kit/CliInteractive";
   * import * as Layer from "effect/Layer";
   *
   * Layer.isLayer(CliInteractive.layer) // => true
   * ```
   *
   * @category layers
   */
  static readonly layer: Layer.Layer<never, never, Audience | TerminalEnv> = Layer.effect(
    CliInteractive,
    Effect.gen(function* () {
      const audience = yield* Audience
      const terminal = yield* TerminalEnv
      return audience.kind === "human" && (yield* canPrompt(terminal))
    })
  )

  /**
   * A fixed answer that needs nothing.
   *
   * - `value` — whether the run is interactive
   *
   * **Example** (Enable prompting within a test scope)
   *
   * ```ts import.meta.vitest name="Enable prompting within a test scope"
   * import { CliInteractive } from "@beep/cli-kit/CliInteractive";
   * import * as Effect from "effect/Effect";
   *
   * const program = CliInteractive.pipe(Effect.provide(CliInteractive.layerTest(true)));
   * Effect.runSync(program) // => true
   * ```
   *
   * @category layers
   */
  static readonly layerTest = (value: boolean): Layer.Layer<never> => Layer.succeed(CliInteractive, value)

  /**
   * Run `self` with interactivity switched off when `condition` holds.
   *
   * **Details**
   *
   * It only narrows: `unless(false)` leaves the current value alone and never turns interactivity on, so a
   * non-interactive scope stays non-interactive. The outer value is restored when `self` ends, whether it
   * succeeds, fails or is interrupted.
   *
   * - `condition` — `true` to switch prompting off for `self`
   *
   * **Example** (Disable prompting for one subtree)
   *
   * ```ts import.meta.vitest name="Disable prompting for one subtree"
   * import { CliInteractive } from "@beep/cli-kit/CliInteractive";
   * import * as Effect from "effect/Effect";
   *
   * const program = CliInteractive.pipe(
   *   CliInteractive.unless(true),
   *   Effect.provide(CliInteractive.layerTest(true)),
   * );
   * Effect.runSync(program) // => false
   * ```
   *
   * @category combinators
   */
  static readonly unless = (condition: boolean) =>
    Effect.fnUntraced(function* <A, E, R>(self: Effect.Effect<A, E, R>): Effect.fn.Return<A, E, R> {
      const current = yield* CliInteractive
      return yield* Effect.provideService(self, CliInteractive, current && !condition)
    })
}
