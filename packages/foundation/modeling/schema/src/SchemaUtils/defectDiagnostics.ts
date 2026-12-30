/**
 * Diagnostics extracted from an unknown failure for errors that carry an
 * optional `cause` and an optional `message`.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Effect from "effect/Effect"
import { flow } from "effect/Function"
import * as O from "effect/Option"
import * as P from "effect/Predicate"
import * as S from "effect/Schema"

import { $SchemaId } from "../internal/SchemaId.ts"

const $I = $SchemaId.create("SchemaUtils/defectDiagnostics")

const decodeMessage = S.decodeUnknownOption(S.NonEmptyString)

const errorMessage: (cause: unknown) => O.Option<string> = flow(
  O.liftPredicate(P.isError),
  O.flatMap((error) => decodeMessage(error.message))
)

/**
 * Optional non-empty `message` field extracted from an originating failure.
 *
 * **Details**
 *
 * Pair it with `optionalDefect` for the `cause` field and fill both from
 * {@link defectDiagnostics}. A missing key decodes to `None`, and the
 * constructor defaults it to `None`.
 *
 * - `description` — Field description attached to the property key.
 *
 * Returns the optional message field schema.
 *
 * **Example** (Declare an optional message field)
 *
 * ```ts import.meta.vitest name="Default the message field to none"
 * import { optionalDefectMessage } from "@beep/schema/SchemaUtils/defectDiagnostics"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const Failure = S.Struct({ message: optionalDefectMessage("Message of the failure.") })
 * O.isNone(Failure.make({}).message) // => true
 * ```
 *
 * @category utilities
 */
export const optionalDefectMessage = (description: string) =>
  S.OptionFromOptionalKey(S.NonEmptyString).pipe(S.withConstructorDefault(Effect.succeedNone)).annotateKey({
    description
  })

/**
 * **Example** (Build diagnostics by hand)
 *
 * ```ts
 * import { DefectDiagnostics } from "@beep/schema/SchemaUtils/defectDiagnostics"
 * import * as O from "effect/Option"
 *
 * const diagnostics = DefectDiagnostics.make({ cause: O.none(), message: O.some("disk full") })
 *
 * console.log(O.getOrUndefined(diagnostics.message)) // "disk full"
 * ```
 *
 * @category models
 */
export class DefectDiagnostics extends S.Opaque<DefectDiagnostics, { readonly brand: unique symbol }>()(
  S.Struct({
    cause: S.Option(S.Unknown).annotateKey({
      description: "Original failure when one was supplied; none when the cause was undefined."
    }),
    message: S.Option(S.NonEmptyString).annotateKey({
      description: "Non-empty message extracted from an Error cause."
    })
  }).pipe(
    $I.annoteSchema("DefectDiagnostics", {
      description: "Optional cause and message recovered from an unknown failure for tagged-error constructors."
    })
  )
) {}

/**
 * Splits an unknown failure into the `cause` and `message` options an error
 * built from `optionalDefect` and {@link optionalDefectMessage} expects.
 *
 * **Details**
 *
 * `cause` is the failure itself when one was supplied. `message` is the
 * failure's message when it is an `Error` with a non-empty message.
 *
 * - `cause` — The failure to inspect, or `undefined` when there was none.
 *
 * Returns the optional cause and message of the failure.
 *
 * **Example** (Read the diagnostics of a thrown error)
 *
 * ```ts import.meta.vitest name="Extract the message of an Error"
 * import { defectDiagnostics } from "@beep/schema/SchemaUtils/defectDiagnostics"
 * import * as O from "effect/Option"
 *
 * O.getOrUndefined(defectDiagnostics(new Error("disk full")).message) // => "disk full"
 * O.isNone(defectDiagnostics(undefined).cause) // => true
 * ```
 *
 * @category utilities
 */
export const defectDiagnostics = (cause: unknown): DefectDiagnostics =>
  DefectDiagnostics.make({
    cause: O.fromUndefinedOr(cause),
    message: errorMessage(cause)
  })
