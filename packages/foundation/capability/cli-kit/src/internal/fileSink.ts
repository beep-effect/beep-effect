import * as A from "effect/Array"
import * as Cause from "effect/Cause"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as FileSystem from "effect/FileSystem"
import { dual, pipe } from "effect/Function"
import type * as LogLevel from "effect/LogLevel"
import * as Logger from "effect/Logger"
import * as O from "effect/Option"
import * as Path from "effect/Path"
import * as P from "effect/Predicate"
import * as Queue from "effect/Queue"
import * as Result from "effect/Result"
import type * as Scope from "effect/Scope"

import { CommandNeutralizer } from "@beep/github-commands/CommandNeutralizer"
import { firstFailureOrDefect } from "@beep/utils/Errors"

import { sanitize } from "../Fmt.ts"
import { formatNdjson, passes } from "./diagnostics.ts"

const CLOSE_TIMEOUT = "2 seconds"

/**
 * An asynchronous NDJSON file logger.
 *
 * **Gotchas**
 *
 * `Logger.make` takes a synchronous callback, so the logger only offers the line to a queue; a fiber scoped to the
 * layer drains it and appends each batch with `FileSystem.writeFileString(..., { flag: "a" })`. The first write
 * error prints one stderr line and disables the sink: later lines, including any still queued, are discarded
 * without a message. A defect from the filesystem counts as a write error. Closing the scope ends the queue and
 * waits for the drain for at most two seconds, so lines queued before the close are flushed unless the sink had
 * already disabled itself or the filesystem hangs; past the bound the drain is interrupted and the rest is lost.
 *
 * The stderr line is held to the rules of every other kit write: the path (which a workflow can set through an env
 * var) and the error's message are sanitised, and the line is neutralized when `underActions` says the drain's fiber
 * runs under GitHub Actions, the same decision the diagnostics sink makes.
 *
 * **Example** (Construct a scoped diagnostics file sink)
 *
 * ```ts import.meta.vitest name="Construct a scoped diagnostics file sink"
 * import { makeFileSink } from "./fileSink.ts"
 * import * as Effect from "effect/Effect"
 *
 * const program = makeFileSink("logs/diagnostics.ndjson", "Info", () => false)
 * Effect.isEffect(program) // => true
 * ```
 *
 * @category constructors
 */
export const makeFileSink: {
  (
    path: string,
    installed: LogLevel.LogLevel,
    underActions: (fiber: Fiber.Fiber<unknown, unknown>) => boolean
  ): Effect.Effect<Logger.Logger<unknown, void>, never, FileSystem.FileSystem | Path.Path | Scope.Scope>
  (
    installed: LogLevel.LogLevel,
    underActions: (fiber: Fiber.Fiber<unknown, unknown>) => boolean
  ): (
    path: string
  ) => Effect.Effect<Logger.Logger<unknown, void>, never, FileSystem.FileSystem | Path.Path | Scope.Scope>
} = dual(
  3,
  Effect.fn("FileSink.make")(function* (
    path: string,
    installed: LogLevel.LogLevel,
    underActions: (fiber: Fiber.Fiber<unknown, unknown>) => boolean
  ): Effect.fn.Return<Logger.Logger<unknown, void>, never, FileSystem.FileSystem | Path.Path | Scope.Scope> {
    const fs = yield* FileSystem.FileSystem
    const location = yield* Path.Path
    const queue = yield* Queue.unbounded<string, Cause.Done>()
    let disabled = false

    let directoryMade = false
    const append = Effect.fn("FileSink.append")(function* (lines: ReadonlyArray<string>) {
      if (!directoryMade) {
        yield* fs.makeDirectory(location.dirname(path), { recursive: true })
        directoryMade = true
      }
      yield* fs.writeFileString(
        path,
        pipe(
          lines,
          A.map((line) => `${line}\n`),
          A.join("")
        ),
        { flag: "a" }
      )
    })

    const drain = Effect.gen(function* () {
      while (true) {
        const batch = yield* Queue.takeAll(queue)
        if (disabled) continue
        const exit = yield* Effect.exit(append(batch))
        if (Exit.isFailure(exit)) {
          disabled = true
          const message = Result.try(() =>
            O.match(firstFailureOrDefect(exit.cause), {
              onNone: () =>
                Cause.hasInterruptsOnly(exit.cause) ? "All fibers interrupted without error" : "Empty cause",
              onSome: (error) => String(P.isError(error) ? error.message : error)
            })
          ).pipe(Result.getOrElse(() => "unprintable filesystem error"))
          const line = sanitize(`diagnostics log file ${path} failed: ${message}; further file logging disabled`)
          yield* Effect.withFiber((self) => Console.error(underActions(self) ? CommandNeutralizer.text(line) : line))
        }
      }
    }).pipe(Effect.ignore)

    const fiber = yield* Effect.forkScoped(drain)
    // hazard: End the queue before interrupting its drain and bound the wait for a stalled filesystem.
    yield* Effect.addFinalizer(() =>
      Queue.end(queue).pipe(Effect.andThen(Fiber.join(fiber).pipe(Effect.timeout(CLOSE_TIMEOUT))), Effect.ignore)
    )

    return Logger.make<unknown, void>((record) => {
      if (!passes(record, installed)) return
      Queue.offerUnsafe(queue, formatNdjson(record))
    })
  })
)
