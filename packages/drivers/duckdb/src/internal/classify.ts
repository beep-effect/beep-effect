/**
 * DuckDB native error classification into `effect/sql` error reasons.
 *
 * **Details**
 *
 * Native `@duckdb/node-api` failures carry their category only in the message
 * text (`Constraint Error: ...`, `TransactionContext Error: ...`). This module
 * strips the node-api wrapper prefix, matches the remaining text against an
 * ordered rule table (first match wins) and wraps the reason in a `SqlError`
 * whose `message` is the human operation message and whose reason `cause` is
 * the raw native value.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import { dual, pipe } from "effect/Function"
import * as O from "effect/Option"
import * as P from "effect/Predicate"
import * as Str from "effect/String"
import type { SqlErrorReason } from "effect/sql/SqlError"
import {
  AuthorizationError,
  ConnectionError,
  ConstraintError,
  LockTimeoutError,
  SerializationError,
  SqlError,
  SqlSyntaxError,
  StatementTimeoutError,
  UniqueViolation,
  UnknownError
} from "effect/sql/SqlError"

type ReasonBase = {
  readonly cause: unknown
  readonly message: string
  readonly operation: string
}

type ClassifyRule = readonly [RegExp, (match: RegExpMatchArray, base: ReasonBase) => SqlErrorReason]

const EXECUTE_MESSAGE = "Failed to execute statement"

const WRAPPER_PREFIX = /^(?:Failed to extract statements|Failed to bind value): /

/**
 * Read the native error text without coercing arbitrary thrown objects.
 *
 * **Example** (Read a native message)
 *
 * ```ts
 * import * as O from "effect/Option"
 * import { nativeMessage } from "./classify.ts"
 *
 * console.log(O.contains(nativeMessage(new Error("disconnected")), "disconnected")) // true
 * ```
 *
 * @category utilities
 */
export const nativeMessage = (cause: unknown): O.Option<string> =>
  O.liftThrowable(() => (P.hasProperty(cause, "message") ? cause.message : cause))().pipe(O.filter(P.isString))

const nativeText = (cause: unknown): string =>
  pipe(
    nativeMessage(cause),
    O.getOrElse(() => ""),
    Str.replace(WRAPPER_PREFIX, "")
  )

const uniqueViolation = (match: RegExpMatchArray, base: ReasonBase): SqlErrorReason =>
  UniqueViolation.make({
    ...base,
    constraint: pipe(
      A.get(match, 1),
      O.getOrElse(() => match[0])
    )
  })

const RULES: ReadonlyArray<ClassifyRule> = [
  [/^INTERRUPT Error:/, (_, base) => StatementTimeoutError.make(base)],
  [/^Constraint Error: Duplicate key "(.+)" violates (?:primary key|unique) constraint/, uniqueViolation],
  [/^Constraint Error: PRIMARY KEY or UNIQUE constraint violation: duplicate key "(.+)"/, uniqueViolation],
  [/^Constraint Error:/, (_, base) => ConstraintError.make(base)],
  [
    /^TransactionContext Error: (?:Conflict on|Failed to commit|Catalog write-write conflict|Transaction conflict)/,
    (_, base) => SerializationError.make(base)
  ],
  [
    /^TransactionContext Error: Cannot write to database .* transaction is launched in read-only mode/,
    (_, base) => AuthorizationError.make(base)
  ],
  [/^TransactionContext Error:/, (_, base) => UnknownError.make(base)],
  [/^IO Error: Could not set lock on file/, (_, base) => LockTimeoutError.make(base)],
  [/^IO Error:.*Permission denied/, (_, base) => AuthorizationError.make(base)],
  [/^Invalid Input Error:.*attached in read-only mode/, (_, base) => AuthorizationError.make(base)],
  [/^Connection Error:/, (_, base) => ConnectionError.make(base)],
  [
    /^(?:(?:Failed to (?:connect|query|prepare): )?(?:instance closed|connection disconnected)|Failed to execute prepared statement)/,
    (_, base) => ConnectionError.make(base)
  ],
  [/^(?:Parser|Catalog|Binder) Error:/, (_, base) => SqlSyntaxError.make(base)]
]

const classifyDuckDbError = (cause: unknown, operation: string): SqlErrorReason => {
  const base: ReasonBase = { cause, message: EXECUTE_MESSAGE, operation }
  const text = nativeText(cause)
  return pipe(
    RULES,
    A.findFirst(([pattern, make]) =>
      pipe(
        Str.match(pattern)(text),
        O.map((match) => make(match, base))
      )
    ),
    O.getOrElse((): SqlErrorReason => UnknownError.make(base))
  )
}

/**
 * Classify a raw DuckDB native failure into an `effect/sql` `SqlError`.
 *
 * **Details**
 *
 * The reason's `message` says that the statement failed; its `cause` is the
 * raw native value, unwrapped, so `reason.cause.message` keeps the native
 * text. One leading `Failed to extract statements: ` or `Failed to bind value: `
 * wrapper prefix is ignored when matching.
 *
 * **Example** (Classifying a duplicate-key failure)
 *
 * ```ts
 * import { toSqlError } from "./classify.ts"
 *
 * const error = toSqlError(
 *   { message: 'Constraint Error: Duplicate key "id: 1" violates primary key constraint.' },
 *   "execute"
 * )
 * // error.reason._tag === "UniqueViolation"
 *
 * // Data-last form for `Effect.mapError`:
 * const toExecuteError = toSqlError("execute")
 * console.log(toExecuteError({ message: "Parser Error: syntax error" }).reason.message)
 * // "Failed to execute statement"
 * ```
 *
 * @category errors
 */
export const toSqlError: {
  (operation: string): (cause: unknown) => SqlError
  (cause: unknown, operation: string): SqlError
} = dual(2, (cause: unknown, operation: string): SqlError =>
  SqlError.make({ reason: classifyDuckDbError(cause, operation) })
)
