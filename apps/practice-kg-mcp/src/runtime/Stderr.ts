/**
 * Shape-only stderr logging for the stdio host.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { PracticeKgToolkit } from "@beep/law-practice-server";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import { dual, pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import * as O from "effect/Option";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as Tracer from "effect/Tracer";

const PracticeKgToolSpanPrefixes = ["mcp.tool.call.", "PracticeKgTools."] as const;
type PracticeKgToolId = keyof typeof PracticeKgToolkit.tools;
const isPracticeKgToolId = S.is(S.Literals(R.keys(PracticeKgToolkit.tools)));

const toolIdOfSpan = (span: Tracer.AnySpan): O.Option<PracticeKgToolId> =>
  pipe(
    O.liftPredicate(span, (candidate): candidate is Tracer.Span => candidate._tag === "Span"),
    O.flatMap((current) =>
      A.findFirst(PracticeKgToolSpanPrefixes, (prefix) => Str.startsWith(prefix)(current.name)).pipe(
        O.map((prefix) => Str.slice(Str.length(prefix))(current.name))
      )
    ),
    O.filter(isPracticeKgToolId)
  );

/**
 * Renders one shape-only stderr line: the level, the tool the log came from
 * (or `none`) and the `log-record-dropped` refusal tag. The message and the
 * cause are never read.
 *
 * **Example** (Render a line outside any span)
 *
 * ```ts
 * import { shapeOnlyLogLine } from "./Stderr.ts"
 * import * as O from "effect/Option"
 *
 * console.log(shapeOnlyLogLine("Error", O.none()))
 * // "practice-kg-mcp level=Error tool=none refused=log-record-dropped"
 * ```
 *
 * @category formatting
 * @since 0.0.0
 */
export const shapeOnlyLogLine: {
  (tool: O.Option<PracticeKgToolId>): (level: string) => string;
  (level: string, tool: O.Option<PracticeKgToolId>): string;
} = dual(
  2,
  (level: string, tool: O.Option<PracticeKgToolId>): string =>
    `practice-kg-mcp level=${level} tool=${O.getOrElse(tool, () => "none")} refused=log-record-dropped`
);

const shapeOnlyStderrLogger: Logger.Logger<unknown, void> = Logger.withConsoleError(
  Logger.make((options) =>
    shapeOnlyLogLine(
      options.logLevel,
      O.flatMap(Context.getOption(options.fiber.context, Tracer.ParentSpan), toolIdOfSpan)
    )
  )
);

/**
 * Process-wide stderr pin: replaces every logger with one that writes
 * {@link shapeOnlyLogLine} lines to stderr and turns `LogToStderr` on, so no
 * log ever reaches stdout, the MCP protocol channel.
 *
 * **Example** (Pin stderr for a program)
 *
 * ```ts
 * import { layerShapeOnlyStderr } from "./Stderr.ts"
 * import * as Layer from "effect/Layer"
 *
 * console.log(Layer.isLayer(layerShapeOnlyStderr)) // true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const layerShapeOnlyStderr: Layer.Layer<never> = Layer.mergeAll(
  Logger.layer([shapeOnlyStderrLogger], { mergeWithExisting: false }),
  Layer.succeed(Logger.LogToStderr, true)
);
