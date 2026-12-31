import * as Context from "effect/Context"
import { dual } from "effect/Function"
import * as LogLevel from "effect/LogLevel"
import * as Logger from "effect/Logger"
import * as References from "effect/References"

import { $CliKitId } from "./CliKitId.ts"

const $I = $CliKitId.create("internal/diagnostics")

/**
 * The diagnostics threshold reference behind `CliLog.Level`. Lives here so the stderr sink and the file sink share
 * one definition without `CliLog` importing itself.
 *
 * **Example** (Read the default diagnostics threshold)
 *
 * ```ts import.meta.vitest name="Read the default diagnostics threshold"
 * import { Level } from "./diagnostics.ts"
 * import * as Effect from "effect/Effect"
 *
 * Effect.runSync(Level) // => "None"
 * ```
 *
 * @category configuration
 */
export const Level: Context.Reference<LogLevel.LogLevel> = Context.Reference<LogLevel.LogLevel>($I`Level`, {
  defaultValue: () => "None"
})

/**
 * Whether a diagnostics sink writes `record`. `installed` is the `MinimumLogLevel` the diagnostics layer put in
 * place: while the fiber still sees that value the sink filters on its own {@link Level}; a different value is taken
 * to be core's `--log-level` flag and the sink follows it. A flag whose value EQUALS `installed` cannot be told from
 * no flag, so the sink keeps filtering on its own level; the plain `CliLogger` prints those records anyway.
 *
 * **Example** (Filter an informational record at the default level)
 *
 * ```ts import.meta.vitest name="Filter an informational record at the default level"
 * import { passes } from "./diagnostics.ts"
 * import * as Effect from "effect/Effect"
 * import * as Cause from "effect/Cause"
 * import type * as Logger from "effect/Logger"
 *
 * const program = Effect.withFiber((fiber) => {
 *   const record: Logger.Options<string> = {
 *     message: "ready", logLevel: "Info", cause: Cause.empty, fiber,
 *     date: new Date("2026-01-01T00:00:00.000Z"),
 *   }
 *   return Effect.succeed(passes(record, "Info"))
 * })
 * Effect.runSync(program) // => false
 * ```
 *
 * @category predicates
 */
export const passes: {
  (installed: LogLevel.LogLevel): (record: Logger.Options<unknown>) => boolean
  (record: Logger.Options<unknown>, installed: LogLevel.LogLevel): boolean
} = dual(2, (record: Logger.Options<unknown>, installed: LogLevel.LogLevel): boolean => {
  const current = record.fiber.getRef(References.MinimumLogLevel)
  const threshold = current === installed ? record.fiber.getRef(Level) : current
  return LogLevel.isGreaterThanOrEqualTo(record.logLevel, threshold)
})

/**
 * The NDJSON line for a record, the one shape every diagnostics sink writes.
 *
 * **Example** (Serialize the diagnostic message)
 *
 * ```ts import.meta.vitest name="Serialize the diagnostic message"
 * import { formatNdjson } from "./diagnostics.ts"
 * import * as Effect from "effect/Effect"
 * import * as Cause from "effect/Cause"
 * import type * as Logger from "effect/Logger"
 *
 * const program = Effect.withFiber((fiber) => {
 *   const record: Logger.Options<string> = {
 *     message: "ready", logLevel: "Info", cause: Cause.empty, fiber,
 *     date: new Date("2026-01-01T00:00:00.000Z"),
 *   }
 *   return Effect.succeed(formatNdjson(record).includes('"message":"ready"'))
 * })
 * Effect.runSync(program) // => true
 * ```
 *
 * @category formatting
 */
export const formatNdjson = (record: Logger.Options<unknown>): string => Logger.formatJson.log(record)
