/**
 * Tagged errors for the Laws command suite.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Inspectable from "effect/Inspectable"
import * as S from "effect/Schema"

import { Err } from "@beep/utils"

import { $RepoCliId } from "../../internal/RepoCliId.ts"

const $I = $RepoCliId.create("commands/Laws/Laws.errors")

const messageWithCause = (message: string, cause: unknown): string =>
  `${message}: ${Inspectable.toStringUnknown(cause, 0)}`

/**
 * Failure raised when the private home path law cannot list or read the tracked files.
 *
 * **Example** (Read a private home paths execution error)
 *
 * ```ts
 * import { PrivateHomePathsExecutionError } from "@beep/repo-cli/commands/Laws/Laws.errors"
 *
 * const error = PrivateHomePathsExecutionError.new("Could not list tracked files.")
 * console.log(error.message) // "Could not list tracked files."
 * ```
 *
 * @category errors
 */
export class PrivateHomePathsExecutionError extends S.TaggedError<
  PrivateHomePathsExecutionError,
  { readonly brand: unique symbol }
>($I`PrivateHomePathsExecutionError`)(
  "PrivateHomePathsExecutionError",
  {
    message: S.String
  },
  $I.annoteError<PrivateHomePathsExecutionError>("PrivateHomePathsExecutionError", {
    description: "The private home path law could not list or read the git-tracked files."
  })
) {
  static readonly new = (message: string): PrivateHomePathsExecutionError =>
    PrivateHomePathsExecutionError.make({ message })

  static readonly mapError = Err.mapCauseError<PrivateHomePathsExecutionError, [message: string]>((cause, message) =>
    PrivateHomePathsExecutionError.new(messageWithCause(message, cause))
  )
}

/**
 * Failure raised when the conflict marker law cannot list or read the tracked files.
 *
 * **Example** (Read a conflict markers execution error)
 *
 * ```ts
 * import { ConflictMarkersExecutionError } from "@beep/repo-cli/commands/Laws/Laws.errors"
 *
 * const error = ConflictMarkersExecutionError.new("Could not list tracked files.")
 * console.log(error.message) // "Could not list tracked files."
 * ```
 *
 * @category errors
 */
export class ConflictMarkersExecutionError extends S.TaggedError<
  ConflictMarkersExecutionError,
  { readonly brand: unique symbol }
>($I`ConflictMarkersExecutionError`)(
  "ConflictMarkersExecutionError",
  {
    message: S.String
  },
  $I.annoteError<ConflictMarkersExecutionError>("ConflictMarkersExecutionError", {
    description: "The conflict marker law could not list or read the git-tracked files."
  })
) {
  static readonly new = (message: string): ConflictMarkersExecutionError =>
    ConflictMarkersExecutionError.make({ message })

  static readonly mapError = Err.mapCauseError<ConflictMarkersExecutionError, [message: string]>((cause, message) =>
    ConflictMarkersExecutionError.new(messageWithCause(message, cause))
  )
}

/**
 * Failure to inspect a candidate for discarded work.
 *
 * **Example** (Identify the missing project)
 *
 * ```ts
 * import { DiscardedNestedEffectError } from "@beep/repo-cli/commands/Laws/Laws.errors"
 *
 * const error = DiscardedNestedEffectError.new("No project for test/example.ts")
 * console.log(error.message)
 * ```
 *
 * @category errors
 */
export class DiscardedNestedEffectError extends S.TaggedError<
  DiscardedNestedEffectError,
  { readonly brand: unique symbol }
>($I`DiscardedNestedEffectError`)(
  "DiscardedNestedEffectError",
  {
    message: S.String
  },
  $I.annoteError<DiscardedNestedEffectError>("DiscardedNestedEffectError", {
    description: "The discarded Effect check could not read or type a tracked file."
  })
) {
  static readonly new = (message: string): DiscardedNestedEffectError => DiscardedNestedEffectError.make({ message })

  static readonly fromCause = (cause: unknown, message: string) =>
    DiscardedNestedEffectError.new(messageWithCause(message, cause))

  static readonly mapError = Err.mapCauseError<DiscardedNestedEffectError, [message: string]>(
    DiscardedNestedEffectError.fromCause
  )
}
