import * as Clock from "effect/Clock"
import * as Context from "effect/Context"
import * as Logger from "effect/Logger"
import * as O from "effect/Option"
import * as Tracer from "effect/Tracer"

const spanLogger = Logger.make<unknown, void>(({ fiber, logLevel }) => {
  const current = Context.getOption(fiber.context, Tracer.ParentSpan)
  if (O.isNone(current) || current.value._tag !== "Span" || current.value.status._tag === "Ended") return
  current.value.event("cli.log", fiber.getRef(Clock.Clock).currentTimeNanosUnsafe(), { "effect.logLevel": logLevel })
})

/**
 * Install CLI sinks with one span event per log record. Only the level crosses into tracing.
 *
 * **Example** (Install tracing without console output)
 *
 * ```ts
 * import { cliLoggerLayer } from "./cliLoggerLayer.ts"
 * import * as Layer from "effect/Layer"
 *
 * console.log(Layer.isLayer(cliLoggerLayer([]))) // true
 * ```
 *
 * @category layers
 */
export const cliLoggerLayer = (sinks: ReadonlyArray<Logger.Logger<unknown, unknown>>) =>
  Logger.layer([spanLogger, ...sinks])
