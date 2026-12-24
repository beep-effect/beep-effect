/**
 * Instrument declarations owned by `@beep/professional-desktop`: the desktop
 * operation counters and durations and their operation attribute.
 *
 * **Details**
 *
 * Each orchestrator records one counter with a `beep.outcome` attribute
 * instead of separate started, completed, failed and interrupted counters.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { AttributeKeyName, MetricInstrument, MetricName, PackageName, UcumUnit } from "@beep/observability/catalog";

const owner = PackageName.make("@beep/professional-desktop");
const operationKey = AttributeKeyName.make("beep.desktop.operation");
const outcomeKey = AttributeKeyName.make("beep.outcome");

const operationCounter = (name: string, description: string): MetricInstrument =>
  MetricInstrument.make({
    name: MetricName.make(name),
    owner,
    attributes: [operationKey, outcomeKey],
    minTier: "shape-only",
    description,
    kind: "counter",
    unit: UcumUnit.make("{operation}"),
  });

const operationDuration = (name: string, description: string): MetricInstrument =>
  MetricInstrument.make({
    name: MetricName.make(name),
    owner,
    attributes: [operationKey],
    minTier: "shape-only",
    description,
    kind: "histogram",
    unit: UcumUnit.make("ms"),
  });

/**
 * Document intake operation counter, by operation and outcome.
 *
 * **Example** (Read the intake counter name)
 *
 * ```ts
 * import { IntakeOperations } from "@/ProfessionalDesktop.instruments"
 *
 * console.log(IntakeOperations.name) // "beep.desktop.intake_operations"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const IntakeOperations = operationCounter(
  "beep.desktop.intake_operations",
  "Document intake RPC operations, counted at start and at each terminal outcome."
);

/**
 * Document intake operation duration.
 *
 * **Example** (Read the intake duration name)
 *
 * ```ts
 * import { IntakeOperationDuration } from "@/ProfessionalDesktop.instruments"
 *
 * console.log(IntakeOperationDuration.unit) // "ms"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const IntakeOperationDuration = operationDuration(
  "beep.desktop.intake_operation_duration",
  "Wall time of one document intake RPC operation."
);

/**
 * Ontology operation counter, by operation and outcome.
 *
 * **Example** (Read the ontology counter name)
 *
 * ```ts
 * import { OntologyOperations } from "@/ProfessionalDesktop.instruments"
 *
 * console.log(OntologyOperations.name) // "beep.desktop.ontology_operations"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const OntologyOperations = operationCounter(
  "beep.desktop.ontology_operations",
  "Ontology RPC operations, counted at start and at each terminal outcome."
);

/**
 * Ontology operation duration.
 *
 * **Example** (Read the ontology duration name)
 *
 * ```ts
 * import { OntologyOperationDuration } from "@/ProfessionalDesktop.instruments"
 *
 * console.log(OntologyOperationDuration.kind) // "histogram"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const OntologyOperationDuration = operationDuration(
  "beep.desktop.ontology_operation_duration",
  "Wall time of one ontology RPC operation."
);
