/**
 * Detection of a transaction DuckDB aborted.
 *
 * **Details**
 *
 * DuckDB aborts an open transaction after many kinds of statement failure
 * (constraint, conversion, interrupt), after which `COMMIT` succeeds and
 * silently discards every write. The service runs {@link ABORT_PROBE_SQL}
 * before it commits a transaction in which a statement failed.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

import { pipe } from "effect/Function";
import * as O from "effect/Option";
import * as P from "effect/Predicate";
import type { SqlError } from "effect/sql/SqlError";

const ABORTED_TRANSACTION_PATTERN = /Current transaction is aborted/;

/**
 * Probe statement that tells whether DuckDB has aborted the open transaction.
 *
 * **Details**
 *
 * Inside an aborted transaction DuckDB rejects it with
 * `TransactionContext Error: Current transaction is aborted (please ROLLBACK)`;
 * inside a healthy one it succeeds.
 *
 * **Example** (Run the probe)
 *
 * ```ts
 * import { ABORT_PROBE_SQL } from "./transaction.ts"
 *
 * console.log(ABORT_PROBE_SQL) // "SELECT 1 AS effect_sql_abort_probe"
 * ```
 *
 * @internal
 * @category utilities
 * @since 0.0.0
 */
export const ABORT_PROBE_SQL = "SELECT 1 AS effect_sql_abort_probe";

const causeMessage = (cause: unknown): O.Option<string> =>
  P.isString(cause)
    ? O.some(cause)
    : P.hasProperty(cause, "message") && P.isString(cause.message)
      ? O.some(cause.message)
      : O.none();

/**
 * Returns `true` when a `SqlError` reports that DuckDB aborted the open
 * transaction.
 *
 * **Details**
 *
 * Matches `Current transaction is aborted` in the message of the reason's raw
 * native `cause`.
 *
 * **Example** (Detect an aborted transaction)
 *
 * ```ts
 * import { SqlError, UnknownError } from "effect/sql/SqlError"
 * import { isAbortedTransactionError } from "./transaction.ts"
 *
 * const error = SqlError.make({
 *   reason: UnknownError.make({
 *     cause: "TransactionContext Error: Current transaction is aborted (please ROLLBACK)"
 *   })
 * })
 * console.log(isAbortedTransactionError(error)) // true
 * ```
 *
 * @internal
 * @category utilities
 * @since 0.0.0
 */
export const isAbortedTransactionError = (error: SqlError): boolean =>
  pipe(
    causeMessage(error.reason.cause),
    O.exists((message) => ABORTED_TRANSACTION_PATTERN.test(message))
  );
