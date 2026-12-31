/**
 * A logger that keeps the log lines of a test block instead of printing them.
 */
import * as A from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import type { LogLevel } from "effect/LogLevel"
import * as Logger from "effect/Logger"

type LogLine = {
  readonly level: LogLevel
  readonly hasCause?: true

  readonly parts: ReadonlyArray<unknown>
}

type CapturedLogsShape = {
  readonly named: (message: string) => Effect.Effect<ReadonlyArray<LogLine>>
}

export class CapturedLogs extends Context.Service<CapturedLogs, CapturedLogsShape>()(
  "@beep/practice-service/test/support/Logs/CapturedLogs"
) {}

export const CapturedLogsLayer = Layer.unwrap(
  Effect.sync(() => {
    const lines: Array<LogLine> = []
    return Layer.merge(
      Layer.succeed(
        CapturedLogs,
        CapturedLogs.of({
          named: Effect.fnUntraced(function* (message) {
            return yield* Effect.sync(() => A.filter(lines, ({ parts }) => A.contains(A.take(parts, 1), message)))
          })
        })
      ),
      Logger.layer([
        Logger.make(({ logLevel, message, cause }) => {
          lines.push({
            level: logLevel,
            parts: A.ensure(message),
            ...(A.isReadonlyArrayNonEmpty(cause.reasons) ? { hasCause: true } : {})
          })
        })
      ])
    )
  })
)
