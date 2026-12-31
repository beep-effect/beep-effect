/**
 * Check metric labels against the emitting instrument.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import { dual } from "effect/Function"
import * as Metric from "effect/Metric"
import * as O from "effect/Option"
import * as R from "effect/Record"
import * as Str from "effect/String"

import type { TelemetryTier } from "./Catalog.literals.ts"
import { isStricterTier } from "./Catalog.literals.ts"
import type { InstrumentCatalog } from "./Catalog.models.ts"
import { Instrument } from "./Catalog.models.ts"

/**
 * Apply labels only to a registered metric at an admitted tier.
 *
 * **Details**
 *
 * The catalog checks cardinality and tier compatibility when it admits an
 * instrument. Each label must also belong to that instrument and satisfy
 * its declared value set. A rejected label refuses the whole operation.
 * Start with a bare metric. This helper rejects constructor attributes, but
 * it cannot see or reject attributes added earlier by `Metric.withAttributes`
 * or supplied by the ambient Effect context. Those attributes can still
 * appear on the emitted metric.
 *
 * **Example** (Refuse a label for an unregistered metric)
 *
 * ```ts import.meta.vitest name="Refuse a label for an unregistered metric"
 * import * as Metric from "effect/Metric"
 * import * as O from "effect/Option"
 * import { InstrumentCatalog, withMetricLabels } from "@beep/observability/catalog"
 *
 * const catalog = InstrumentCatalog.make({ attributes: [], instruments: [] })
 * const rows = Metric.counter("beep.intake.rows")
 * O.isNone(withMetricLabels(rows, catalog, "shape-only", { "beep.outcome": "started" })) // => true
 * ```
 *
 * @category combinators
 */
export const withMetricLabels: {
  (
    catalog: InstrumentCatalog,
    tier: TelemetryTier,
    labels: Metric.Metric.AttributeSet
  ): <I, S>(metric: Metric.Metric<I, S>) => O.Option<Metric.Metric<I, S>>
  <I, S>(
    metric: Metric.Metric<I, S>,
    catalog: InstrumentCatalog,
    tier: TelemetryTier,
    labels: Metric.Metric.AttributeSet
  ): O.Option<Metric.Metric<I, S>>
} = dual(
  4,
  <I, S>(
    metric: Metric.Metric<I, S>,
    catalog: InstrumentCatalog,
    tier: TelemetryTier,
    labels: Metric.Metric.AttributeSet
  ) => {
    if (metric.attributes !== undefined) return O.none()
    const instrument = A.findFirst(
      catalog.instruments,
      (entry) =>
        Instrument.guards.MetricInstrument(entry) &&
        entry.name === metric.id &&
        (entry.kind === "up-down-counter" ? metric.type === "Counter" : entry.kind === Str.toLowerCase(metric.type)) &&
        !isStricterTier(tier, entry.minTier)
    )
    const entries = R.toEntries(labels)
    return O.exists(instrument, (entry) =>
      A.every(entries, ([key, value]) =>
        A.some(
          catalog.attributes,
          (attribute) =>
            attribute.key === key &&
            A.contains(entry.attributes, attribute.key) &&
            (O.isNone(attribute.values) || A.contains(attribute.values.value, value))
        )
      )
    )
      ? O.some(Metric.withAttributes(metric, entries))
      : O.none()
  }
)
