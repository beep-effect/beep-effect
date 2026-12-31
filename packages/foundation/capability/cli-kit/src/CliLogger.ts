/**
 * A logger that writes plain lines, with no timestamp, level or fiber id, to stderr by default, so stdout carries
 * only the program's output.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as Console from "effect/Console"
import type * as Fiber from "effect/Fiber"
import { dual, pipe } from "effect/Function"
import type * as Layer from "effect/Layer"
import * as LogLevel from "effect/LogLevel"
import * as Logger from "effect/Logger"
import * as P from "effect/Predicate"
import * as References from "effect/References"
import * as S from "effect/Schema"

import { CommandNeutralizer } from "@beep/github-commands/CommandNeutralizer"

import { sanitize } from "./Fmt.ts"
import { $CliKitId } from "./internal/CliKitId.ts"
import { cliLoggerLayer } from "./internal/cliLoggerLayer.ts"
import { TrustedLine, sanitizeParts, underActionsIn } from "./internal/logSafety.ts"

const $I = $CliKitId.create("CliLogger")
const CliLoggerOptionsRender = S.declare<(message: unknown) => string>((value): value is (message: unknown) => string =>
  P.isFunction(value)
).pipe(
  $I.annoteSchema("CliLoggerOptionsRender", { description: "A callback that renders one log message to its line." })
)

/**
 * How a log record is turned into a line.
 *
 * **Example** (Validate plain options)
 *
 * ```ts import.meta.vitest name="Validate plain options"
 * import { CliLoggerOptions } from "@beep/cli-kit/CliLogger"
 * import * as S from "effect/Schema"
 *
 * S.is(CliLoggerOptions)({ render: String }) // => true
 * ```
 *
 * @category models
 */
export class CliLoggerOptions extends S.Opaque<CliLoggerOptions, { readonly brand: unique symbol }>()(
  S.Struct({
    /**
     * Render one message. Defaults to joining an array with spaces and
     * `String`-ing anything else.
     *
     * **Details**
     *
     * An array arrives because `Effect.log("synced", 3, "repos")` is variadic.
     *
     * The text is sanitised, because it is whatever the program logged: with the default render, the line has its
     * escape sequences and control characters removed (a line break stays one, a tab becomes a space); with yours, you
     * receive the string parts already sanitised and own what you add, a colour included. Under GitHub Actions, where
     * `CurrentRuntimeEnv` says so, a line the runner would read as a workflow command is neutralized either way.
     *
     * The logger reads `CurrentRuntimeEnv` from the logging fiber's context, so a line logged outside its scope
     * (`CliLogger.layer()` provided alone, with no `CurrentRuntimeEnv`, or the warnings logged while `CliRuntime.main`
     * builds its environment) is sanitised but not neutralized. Provide the environment around the program, as `main`
     * does, for the neutralizing to apply.
     */
    render: S.optionalKey(CliLoggerOptionsRender).pipe(
      $I.annoteKey("CliLoggerOptions.render", { description: "The render field of CliLoggerOptions." })
    ),
    /**
     * The level at and above which output goes to stderr. Defaults to `"All"`,
     * so every log level is a diagnostic and stdout carries only what the
     * program writes with `Console.log`.
     *
     * **Details**
     *
     * Pass `"Error"` to send only errors to stderr, for a tool whose output *is*
     * its log lines rather than a separate document written with
     * `Console.log`.
     */
    stderrFrom: S.optionalKey(S.Literals(["All", "Fatal", "Error", "Warn", "Info", "Debug", "Trace", "None"])).pipe(
      $I.annoteKey("CliLoggerOptions.stderrFrom", { description: "The stderrFrom field of CliLoggerOptions." })
    )
  }).pipe($I.annoteSchema("CliLoggerOptions", { description: "Plain CliLoggerOptions data." }))
) {}
/**
 * **Example** (Refer to the plain input)
 *
 * ```ts import.meta.vitest name="Refer to the plain input"
 * import { CliLoggerOptions } from "@beep/cli-kit/CliLogger"
 * import * as S from "effect/Schema"
 *
 * const plain: CliLoggerOptions.Encoded = { render: String }
 * S.is(CliLoggerOptions)(plain) // => true
 * ```
 *
 * @category type-level
 */
export declare namespace CliLoggerOptions {
  /** The plain, unbranded shape callers pass, so an object literal works.
   * @category type-level
   */
  export type Encoded = typeof CliLoggerOptions.Encoded
}

const defaultRender = (message: unknown): string =>
  A.isArray(message) ? pipe(message, A.map(String), A.join(" ")) : String(message)

/**
 * A `Logger` that renders CLI output rather than service logs: no timestamp, level or fiber id, with every level
 * going to stderr by default so stdout carries only what the program writes.
 *
 * **Details**
 *
 * Effect's default logger emits `[00:33:56.619] INFO (#2): message`. That is
 * the right shape for a long-running service being scraped and the wrong one
 * for a tool a person is watching: the timestamp, level and fiber id are noise
 * in front of output a human is reading, and they make a formatted block — a
 * permissions table, a summary — unreadable.
 *
 * **A program that never installs a CLI logger looks correct in review and
 * ships timestamps to its users**, so install this one at the program's
 * boundary.
 *
 * It writes through the `Console` reference read off the logging fiber,
 * synchronously, as core's own default logger does: `Logger.make` takes a
 * synchronous callback, and a `Stdio` sink write is an `Effect` a logger cannot
 * `yield*`. `Console.Console` is a `Context.Reference`, so it never appears in
 * `R`, and a test swaps the reference rather than stubbing a global.
 *
 * `stderrFrom` defaults to `"All"`: a CLI's stdout is its product, so every
 * log level is a diagnostic unless a consumer narrows the threshold. Write
 * program output with `Console.log`, never `Effect.log`. Pass
 * `stderrFrom: "Error"` for a tool whose output *is* its log lines.
 *
 * **Example** (Separate diagnostics from program output)
 *
 * ```ts import.meta.vitest name="Separate diagnostics from program output"
 * import { CliLogger } from "@beep/cli-kit/CliLogger"
 * import * as Console from "effect/Console"
 * import * as Effect from "effect/Effect"
 *
 * const program = Effect.gen(function* () {
 *   yield* Effect.log("synced 3 repos")    // stderr, no timestamp — a diagnostic
 *   yield* Console.log("3 repos synced")   // stdout — the program's actual output
 *   yield* Effect.logError("one failed")   // stderr
 * }).pipe(Effect.provide(CliLogger.layer()))
 * Effect.isEffect(program) // => true
 * ```
 *
 * @category services
 */
export abstract class CliLogger {
  /**
   * The logger itself, for composing into an existing `Logger.layer` set.
   *
   * **Details**
   *
   * Prefer {@link CliLogger.layer}. Reach for this only when you are building
   * the logger set yourself and want this one among several. In this example,
   * `Logger.tracerLogger` sends the message, annotations, fiber ID, log level
   * and any formatted cause to the active local span. Use `CliLogger.layer`
   * when the span should receive only the level.
   *
   * **Example** (Compose a CLI logger into a logger set)
   *
   * ```ts import.meta.vitest name="Compose a CLI logger into a logger set"
   * import { CliLogger } from "@beep/cli-kit/CliLogger"
   * import * as Layer from "effect/Layer"
   * import * as Logger from "effect/Logger"
   *
   * const live = Logger.layer([CliLogger.make({ stderrFrom: "Error" }), Logger.tracerLogger])
   * Layer.isLayer(live) // => true
   * ```
   *
   * @category constructors
   */
  static readonly make = (options: CliLoggerOptions.Encoded = {}): Logger.Logger<unknown, void> =>
    makeCliLogger(options)

  /**
   * Replace the default logger with this one.
   *
   * **Details**
   *
   * The layer replaces inherited loggers and records one `cli.log` event per log on an active local span.
   * Only the log level reaches the span, keeping messages, annotations and causes private.
   *
   * Merge this into the layer you provide to the whole program rather than
   * providing it beneath: merged, it also covers lines emitted during layer
   * construction, which is exactly where a startup failure prints.
   *
   * **Example** (Install plain CLI logging)
   *
   * ```ts import.meta.vitest name="Install plain CLI logging"
   * import { CliLogger } from "@beep/cli-kit/CliLogger"
   * import * as Layer from "effect/Layer"
   *
   * const live = CliLogger.layer()
   * Layer.isLayer(live) // => true
   * ```
   *
   * @category layers
   */
  static readonly layer = (options: CliLoggerOptions.Encoded = {}): Layer.Layer<never> =>
    cliLoggerLayer([CliLogger.make(options)])
}

/**
 * `CliLogger.make`, with the neutralizing decision as a parameter: `CliLog.layer` passes its own (the fiber's
 * `CurrentRuntimeEnv`, else the one captured at build, or its `neutralize` option), so its plain line and its
 * diagnostics line are neutralized alike.
 *
 * Neutralization applies to terminal output. The separate tracer below sends
 * the original message, annotations, fiber ID, level and any formatted cause
 * to the active local span. Use `CliLogger.layer` for level-only span events.
 *
 * **Example** (Compose a neutralized CLI logger)
 *
 * ```ts import.meta.vitest name="Compose a neutralized CLI logger"
 * import { makeCliLogger } from "@/CliLogger"
 * import * as Layer from "effect/Layer"
 * import * as Logger from "effect/Logger"
 *
 * const live = Logger.layer([makeCliLogger({ stderrFrom: "All" }, () => true), Logger.tracerLogger])
 * Layer.isLayer(live) // => true
 * ```
 *
 * @category constructors
 */
export const makeCliLogger: {
  (options?: CliLoggerOptions.Encoded): Logger.Logger<unknown, void>
  (
    options: CliLoggerOptions.Encoded | undefined,
    underActions: (fiber: Fiber.Fiber<unknown, unknown>) => boolean
  ): Logger.Logger<unknown, void>
  (
    underActions: (fiber: Fiber.Fiber<unknown, unknown>) => boolean
  ): (options?: CliLoggerOptions.Encoded) => Logger.Logger<unknown, void>
} = dual(
  (args) => !P.isFunction(args[0]),
  (
    options: CliLoggerOptions.Encoded = {},
    underActions: (fiber: Fiber.Fiber<unknown, unknown>) => boolean = underActionsIn
  ): Logger.Logger<unknown, void> => {
    const custom = options.render
    const render = custom ?? defaultRender
    const stderrFrom = options.stderrFrom ?? "All"

    return Logger.make<unknown, void>(({ fiber, logLevel, message }) => {
      const console = fiber.getRef(Console.Console)

      const forced = fiber.getRef(References.LogToStderr)

      const diagnostic = forced || LogLevel.isGreaterThanOrEqualTo(logLevel, stderrFrom)

      const write = diagnostic ? console.error : console.log
      const trusted = fiber.getRef(TrustedLine)
      const rendered = trusted
        ? render(message)
        : custom === undefined
          ? sanitize(render(message))
          : render(sanitizeParts(message))
      write(underActions(fiber) ? CommandNeutralizer.text(rendered) : rendered)
    })
  }
)
