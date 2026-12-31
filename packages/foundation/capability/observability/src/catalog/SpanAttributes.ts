/**
 * Catalog checks for attributes written to the current span.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import * as O from "effect/Option"
import * as S from "effect/Schema"
import type { Span } from "effect/Tracer"

import type { AttributeValueType, TelemetryTier } from "./Catalog.literals.ts"
import { isStricterTier } from "./Catalog.literals.ts"
import type { AttributeKey, InstrumentCatalog } from "./Catalog.models.ts"
import { Instrument } from "./Catalog.models.ts"
import type { AttributeKeyName } from "./Catalog.names.ts"

const accepts = {
  string: S.is(S.String),
  boolean: S.is(S.Boolean),
  int: S.is(S.Int),
  double: S.is(S.Finite),
  "string-array": S.is(S.Array(S.String))
} satisfies Record<AttributeValueType, (value: unknown) => boolean>

const admitted = (attribute: AttributeKey, value: unknown) =>
  accepts[attribute.type](value) &&
  O.match(attribute.values, {
    onNone: () => true,
    onSome: (tokens) => A.every(A.ensure<unknown>(value), (item) => S.is(S.String)(item) && A.contains(tokens, item))
  })

const declared = (catalog: InstrumentCatalog, span: Span, tier: TelemetryTier, key: AttributeKeyName) => {
  const matches = A.filter(
    catalog.instruments,
    (entry) => Instrument.guards.SpanInstrument(entry) && entry.name === span.name
  )
  const entry = matches[0]
  return (
    matches.length === 1 &&
    Instrument.guards.SpanInstrument(entry) &&
    entry.kind === span.kind &&
    !isStricterTier(tier, entry.minTier) &&
    A.contains(entry.attributes, key)
  )
}

/**
 * Write a registered attribute to the active span and return whether the write was accepted.
 *
 * **Details**
 *
 * Supply the effective telemetry tier. The span name must identify one catalog
 * span and its kind must match. Ambiguous protocol names are refused. String
 * enumerations apply to every element of a string array. The helper copies
 * arrays before checking and writing them. It leaves existing attributes alone
 * on refusal and does not inspect attributes written by other instrumentation.
 *
 * **Example** (Refuse an unregistered span attribute)
 *
 * ```ts import.meta.vitest name="Refuse an unregistered span attribute"
 * import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
 * import { AttributeKeyName, InstrumentCatalog, annotateCatalogSpan } from "@beep/observability/catalog"
 *
 * const catalog = InstrumentCatalog.make({ attributes: [], instruments: [] })
 * const key = AttributeKeyName.make("beep.outcome")
 * const write = annotateCatalogSpan(catalog, "shape-only", key, "started")
 * Effect.runSync(Effect.withSpan(write, "Parcels.read")) // => false
 * ```
 *
 * @category combinators
 */
export const annotateCatalogSpan: {
  (tier: TelemetryTier, key: AttributeKeyName, value: unknown): (catalog: InstrumentCatalog) => Effect.Effect<boolean>
  (catalog: InstrumentCatalog, tier: TelemetryTier, key: AttributeKeyName, value: unknown): Effect.Effect<boolean>
} = dual(
  4,
  (catalog: InstrumentCatalog, tier: TelemetryTier, key: AttributeKeyName, value: unknown): Effect.Effect<boolean> =>
    Effect.map(Effect.option(Effect.currentSpan), (current) => {
      if (O.isNone(current) || !declared(catalog, current.value, tier, key)) return false
      const snapshot = A.isArray(value) ? A.copy(value) : value
      if (!A.some(catalog.attributes, (attribute) => attribute.key === key && admitted(attribute, snapshot)))
        return false
      current.value.attribute(key, snapshot)
      return true
    })
)
