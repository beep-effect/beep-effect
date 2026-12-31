/**
 * Error mapping and command failure reporting helpers.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import * as O from "effect/Option"
import * as P from "effect/Predicate"
import * as Runtime from "effect/Runtime"

/**
 * Dual data-first/data-last mapper for converting an effect's error channel.
 *
 * The mapper accepts a source effect with error type `Input` followed by configuration arguments `Args`
 * and produces the target error type `Error`.
 *
 * **Example** (Map effect error to class)
 *
 * ```ts
 * import * as Err from "@beep/utils/Errors"
 * import * as Effect from "effect/Effect";
 *
 * class CommandError {
 *   readonly cause: unknown;
 *   readonly message: string;
 *
 *   constructor(cause: unknown, message: string) {
 *     this.cause = cause;
 *     this.message = message;
 *   }
 *
 *   static readonly mapError: Err.ErrorMapper<CommandError, [message: string]> =
 *     Err.mapCauseError((cause, message) => new CommandError(cause, message));
 * }
 *
 * const error = Effect.runSync(
 *   Effect.flip(CommandError.mapError(Effect.fail("spawn failed"), "Failed to spawn command."))
 * );
 * console.log(error.message);
 * ```
 *
 * @category type-level
 */
export type ErrorMapper<Error, Args extends Array<unknown>, Input = unknown> = {
  <A, E extends Input, R>(self: Effect.Effect<A, E, R>, ...args: Args): Effect.Effect<A, Error, R>
  (...args: Args): <A, E extends Input, R>(self: Effect.Effect<A, E, R>) => Effect.Effect<A, Error, R>
}

const isMapErrorDataFirst = (args: IArguments): boolean => Effect.isEffect(args[0])

type ErrorBuilderFromInput<Input, Error> = (input: Input) => Error

const isErrorBuilderFromInput = <Input, Error>(
  value: Error | ErrorBuilderFromInput<Input, Error>
): value is ErrorBuilderFromInput<Input, Error> => P.isFunction(value)

/**
 * Builds a dual mapper that preserves the original failure as constructor input.
 *
 * **Details**
 *
 * Use this when the target error shape has a `cause` field or equivalent
 * provenance slot and should retain the original error-channel value.
 *
 * The builder receives the original failure followed by `Args` and produces the target `Error`.
 *
 * **Example** (Preserve original failure as cause)
 *
 * ```ts
 * import * as Err from "@beep/utils/Errors"
 * import * as Effect from "effect/Effect";
 * import { pipe } from "effect/Function";
 *
 * class CommandError {
 *   readonly cause: unknown;
 *   readonly message: string;
 *
 *   constructor(cause: unknown, message: string) {
 *     this.cause = cause;
 *     this.message = message;
 *   }
 *
 *   static readonly mapError = Err.mapCauseError(
 *     (cause: unknown, message: string) => new CommandError(cause, message)
 *   );
 * }
 *
 * const error = Effect.runSync(
 *   pipe(Effect.fail("spawn failed"), CommandError.mapError("Failed to spawn command."), Effect.flip)
 * );
 * console.log(error.cause);
 * ```
 *
 * @category error-handling
 */
export const mapCauseError = <Error, Args extends Array<unknown>>(
  build: (cause: unknown, ...args: Args) => Error
): ErrorMapper<Error, Args> =>
  dual<
    (...args: Args) => <A, E, R>(self: Effect.Effect<A, E, R>) => Effect.Effect<A, Error, R>,
    <A, E, R>(self: Effect.Effect<A, E, R>, ...args: Args) => Effect.Effect<A, Error, R>
  >(isMapErrorDataFirst, <A, E, R>(self: Effect.Effect<A, E, R>, ...args: Args): Effect.Effect<A, Error, R> =>
    Effect.mapError(self, (cause) => build(cause, ...args))
  )

/**
 * Builds a dual mapper that replaces the original failure with a target error.
 *
 * **Gotchas**
 *
 * Static builders receive only the mapper arguments and intentionally discard
 * the original failure. Curried builders may return a function that receives
 * the original failure, which lets dual constructors consume the source
 * error-channel value as their data-last input. Function-valued target errors
 * are treated as curried builders, so wrap function errors in an object before
 * returning them from `build`.
 *
 * The builder takes `Args` and constructs an `Error`. A curried builder receives the source failure of
 * type `Input` in its second call.
 *
 * **Example** (Replace failure with target error)
 *
 * ```ts
 * import * as Err from "@beep/utils/Errors"
 * import * as Effect from "effect/Effect";
 * import { dual, pipe } from "effect/Function";
 *
 * class ExitError {
 *   readonly exitCode: number;
 *
 *   constructor(exitCode: number) {
 *     this.exitCode = exitCode;
 *   }
 *
 *   static readonly mapError = Err.mapToError((exitCode: number) => new ExitError(exitCode));
 * }
 *
 * const error = Effect.runSync(pipe(Effect.fail("ignored"), ExitError.mapError(1), Effect.flip));
 *
 * console.log(error.exitCode);
 *
 * class JoinedError {
 *   static readonly new: {
 *     (prefix: string, suffix: string): string;
 *     (suffix: string): (prefix: string) => string;
 *   } = dual(2, (prefix: string, suffix: string): string => `${prefix}${suffix}`);
 *
 *   static readonly mapError = Err.mapToError(this.new);
 * }
 *
 * const joined = Effect.runSync(
 *   pipe(Effect.fail("hello "), JoinedError.mapError("world"), Effect.flip)
 * );
 * console.log(joined);
 * ```
 *
 * @category error-handling
 */
export function mapToError<Args extends Array<unknown>, Input, Error>(
  build: (...args: Args) => ErrorBuilderFromInput<Input, Error>
): ErrorMapper<Error, Args, Input>
export function mapToError<Error, Args extends Array<unknown>>(
  build: (...args: Args) => Error
): ErrorMapper<Error, Args>
export function mapToError<Error, Args extends Array<unknown>, Input = unknown>(
  build: (...args: Args) => Error | ErrorBuilderFromInput<Input, Error>
): ErrorMapper<Error, Args, Input> {
  return dual<
    (...args: Args) => <A, E extends Input, R>(self: Effect.Effect<A, E, R>) => Effect.Effect<A, Error, R>,
    <A, E extends Input, R>(self: Effect.Effect<A, E, R>, ...args: Args) => Effect.Effect<A, Error, R>
  >(
    isMapErrorDataFirst,
    <A, E extends Input, R>(self: Effect.Effect<A, E, R>, ...args: Args): Effect.Effect<A, Error, R> =>
      Effect.mapError(self, (input) => {
        const errorOrBuild = build(...args)
        return isErrorBuilderFromInput<E, Error>(errorOrBuild) ? errorOrBuild(input) : errorOrBuild
      })
  )
}

/**
 * Select the first typed failure, or the first defect when no typed failure exists.
 * Interruptions and empty causes have no payload. Keep the original cause for rendering.
 *
 * **Example** (Prefer a typed failure)
 *
 * ```ts
 * import { firstFailureOrDefect } from "@beep/utils/Errors"
 * import * as Cause from "effect/Cause"
 * import * as O from "effect/Option"
 *
 * const cause = Cause.combine(Cause.die(new Error("defect")), Cause.fail("missing"))
 * console.log(O.contains(firstFailureOrDefect(cause), "missing"))
 * ```
 *
 * @category utilities
 */
export const firstFailureOrDefect = (cause: Cause.Cause<unknown>): O.Option<unknown> =>
  Cause.findErrorOption(cause).pipe(O.orElse(() => O.getSuccess(Cause.findDefect(cause))))

/**
 * Log the full command failure unless interrupted or suppressed by the runtime marker.
 *
 * **Example** (Report a command failure)
 *
 * ```ts
 * import { reportCommandFailure } from "@beep/utils/Errors"
 * import * as Effect from "effect/Effect"
 *
 * const command = Effect.fail("missing settings").pipe(Effect.tapCause(reportCommandFailure))
 * console.log(Effect.runSyncExit(command)._tag) // => "Failure"
 * ```
 *
 * @category utilities
 */
export const reportCommandFailure = (cause: Cause.Cause<unknown>): Effect.Effect<void> =>
  Cause.hasInterruptsOnly(cause) || !Runtime.getErrorReported(O.getOrUndefined(firstFailureOrDefect(cause)))
    ? Effect.void
    : Effect.logError(cause)

/**
 * Render the first failure or defect, distinguishing interruptions from an empty cause.
 *
 * **Example** (Keep the interruption diagnostic)
 *
 * ```ts
 * import { renderCauseMessage } from "@beep/utils/Errors"
 * import * as Cause from "effect/Cause"
 * import * as Inspectable from "effect/Inspectable"
 *
 * console.log(renderCauseMessage(Inspectable.toStringUnknown)(Cause.interrupt())) // All fibers interrupted without error
 * ```
 *
 * @category utilities
 */
export const renderCauseMessage =
  (render: (payload: unknown) => string) =>
  (cause: Cause.Cause<unknown>): string =>
    O.match(firstFailureOrDefect(cause), {
      onNone: () => (Cause.hasInterruptsOnly(cause) ? "All fibers interrupted without error" : "Empty cause"),
      onSome: render
    })
