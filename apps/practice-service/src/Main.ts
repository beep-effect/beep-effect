/**
 * The practice service command line over its live wiring.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as BunCrypto from "@effect/platform-bun/BunCrypto"
import * as BunServices from "@effect/platform-bun/BunServices"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Logger from "effect/Logger"
import * as Runtime from "effect/Runtime"
import * as Command from "effect/cli/Command"

import { makeCommand } from "./Commands.ts"
import { liveWiring } from "./Wiring.ts"

/**
 * Report command failures before leaving the stderr scope. Interruptions and
 * errors that opt out of runtime reporting stay silent.
 *
 * **Example** (Report a failed command)
 *
 * ```ts
 * import { reportCommandFailure } from "@/Main"
 * import * as Effect from "effect/Effect"
 *
 * const command = Effect.fail("missing settings").pipe(Effect.tapCause(reportCommandFailure))
 * ```
 *
 * @category utilities
 */
export const reportCommandFailure = (cause: Cause.Cause<unknown>): Effect.Effect<void> =>
  Cause.hasInterruptsOnly(cause) || !Runtime.getErrorReported(Cause.squash(cause))
    ? Effect.void
    : Effect.logError(cause)

/**
 * The whole program: parse the command line and run the chosen command. Logs
 * go to standard error, so standard output carries only the JSON lines the
 * commands print.
 *
 * **Example** (Reference the entry program)
 *
 * ```ts
 * import { main } from "@/Main"
 *
 * console.log(main)
 * ```
 *
 * @category utilities
 */
export const main = Layer.effectDiscard(Command.run(makeCommand(liveWiring), { version: "0.0.0" })).pipe(
  Layer.provide(Layer.merge(BunServices.layer, BunCrypto.layer)),
  Layer.build,
  Effect.scoped,
  Effect.tapCause(reportCommandFailure),
  Effect.provideService(Logger.LogToStderr, true)
)
