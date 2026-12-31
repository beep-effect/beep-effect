/**
 * Internal helpers shared by Next.js config schemas.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as P from "effect/Predicate"
import * as S from "effect/Schema"

/**
 * Preserve a schema decoder issue or error at the public SchemaError boundary.
 *
 * **Details**
 *
 * - `cause` — Schema issue or error reported by an Effect schema decoder.
 * - Result — Schema error suitable for Result and decoding boundaries.
 *
 * **Example** (Convert issue to SchemaError)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import * as SchemaIssue from "effect/SchemaIssue"
 * import { schemaIssueToError } from "@/next/internal"
 * const error = schemaIssueToError(new SchemaIssue.InvalidValue())
 * console.log(error instanceof S.SchemaError)
 * ```
 *
 * @category utilities
 */
export const schemaIssueToError = (cause: S.SchemaError | S.SchemaError["issue"]): S.SchemaError =>
  cause instanceof S.SchemaError ? cause : new S.SchemaError(cause)

/**
 * Guard unknown values that must be callable plugin/config hooks.
 *
 * **Details**
 *
 * - `value` — Unknown value to test for callability.
 * - Result — Whether the value is a JavaScript function.
 *
 * **Example** (Test function callability)
 *
 * ```ts
 * import { isFunctionValue } from "@/next/internal"
 * console.log(isFunctionValue(() => undefined))
 * console.log(isFunctionValue("not a function"))
 * ```
 *
 * @category predicates
 */
export const isFunctionValue = <A extends Function>(value: unknown): value is A => P.isFunction(value)
