/**
 * Barrel re-exports for `@beep/observability`.
 *
 * **Details**
 *
 * Provides diagnostics, HTTP errors, metric helpers and transport-safe schemas
 * for Effect causes and exits.
 *
 * **Example** (Classify cause)
 *
 * ```ts
 * import * as Cause from "effect/Cause";
 * import { classifyCause } from "@beep/observability/CauseDiagnostics"
 *
 * const classification = classifyCause(Cause.fail(new Error("boom")))
 * console.log(classification)
 * ```
 *
 * @packageDocumentation
 * @since 0.0.0
 */

/**
 * Cause and exit diagnostic utilities.
 *
 * @since 0.0.0
 * @category diagnostics
 */
export * from "./CauseDiagnostics.ts";
/**
 * Redaction of secrets and home paths in text for logs, reports and clients.
 *
 * @since 0.0.0
 * @category diagnostics
 */
export * from "./CauseRedaction.ts";
/**
 * Browser-safe shared observability configuration.
 *
 * @since 0.0.0
 * @category configuration
 */
export * from "./CoreConfig.ts";
/**
 * Typed HTTP error classes and convenience constructors.
 *
 * @since 0.0.0
 * @category error-handling
 */
export * from "./HttpError.ts";
/**
 * Effect metric observation helpers.
 *
 * @since 0.0.0
 * @category observability
 */
export * from "./Metric.ts";
/**
 * Transport-safe schemas for errors, defects, causes, and exits.
 *
 * @since 0.0.0
 * @category observability
 */
export * from "./Observed.ts";
