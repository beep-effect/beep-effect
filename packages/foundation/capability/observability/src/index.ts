/**
 * Browser-safe root entrypoint of `@beep/observability`.
 *
 * **Example** (Sanitize a message)
 *
 * ```ts
 * import { sanitizeSensitiveText } from "@beep/observability"
 *
 * const message = sanitizeSensitiveText("request failed")
 * console.log(message)
 * ```
 *
 * @packageDocumentation
 * @since 0.0.0
 */

/**
 * Redaction of secrets and home paths in text for logs, reports and clients.
 *
 * @since 0.0.0
 * @category diagnostics
 */
export * from "./CauseRedaction.ts";
