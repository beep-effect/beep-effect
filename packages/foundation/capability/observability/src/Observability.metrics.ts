/**
 * Metric declarations for observability itself.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { MetricInstrument } from "./catalog/Catalog.models.ts"
import { MetricName, UcumUnit } from "./catalog/Catalog.names.ts"
import { SchemaFailureTagKey, owner } from "./internal/ObservabilityKeys.ts"

/**
 * Counter of telemetry an emitter refused, labelled by
 * `beep.schema_failure_tag`.
 *
 * **Details**
 *
 * A refusal means the emitter met telemetry its tier does not allow; it
 * carries no content, so it is safe at every tier.
 *
 * **Example** (Read the refusal counter name)
 *
 * ```ts import.meta.vitest name="Read the refusal counter name"
 * import { TelemetryRefused } from "@beep/observability/catalog"
 *
 * TelemetryRefused.name // => "beep.telemetry.refused"
 * TelemetryRefused.kind // => "counter"
 * ```
 *
 * @category constants
 */
export const TelemetryRefused = MetricInstrument.make({
  name: MetricName.make("beep.telemetry.refused"),
  owner,
  attributes: [SchemaFailureTagKey],
  minTier: "shape-only",
  description: "Telemetry an emitter refused, by schema failure tag.",
  kind: "counter",
  unit: UcumUnit.make("{attribute}")
})
