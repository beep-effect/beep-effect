/**
 * Package identity for the observability package.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives observability identifiers without loading the workspace registry.
 *
 * **Example** (Identify TelemetryDurationBucket)
 *
 * ```ts
 * import { $BeepId } from "@beep/identity/Root"
 *
 * const id = $BeepId.create("observability").create("Observability.instruments")
 * console.log(id.make("TelemetryDurationBucket"))
 * // "@beep/observability/Observability.instruments/TelemetryDurationBucket"
 * ```
 *
 * @category configuration
 */
export const $ObservabilityId = /*#__PURE__*/ $BeepId.create("observability")
