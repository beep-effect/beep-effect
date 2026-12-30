/**
 * Specification-grounded conformance models and schema annotations.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

/**
 * @category specifications
 */
export * from "./Conformance.annotations.ts"
/**
 * Concise canonical names for conformance annotation operations.
 *
 * @category getters
 */
export { annotateConformance as annotate } from "./Conformance.annotations.ts"
/**
 * @category getters
 */
export * from "./Conformance.collector.ts"
/**
 * Concise canonical names for conformance annotation collection.
 *
 * @category getters
 */
export {
  collectConformanceAnnotations as collectAnnotations,
  collectConformanceAnnotationsResult as collectAnnotationsResult
} from "./Conformance.collector.ts"
/**
 * @category specifications
 */
export * from "./Conformance.invariant.schema.ts"
/**
 * Concise canonical names for invariants and their enforcement evidence.
 *
 * @category specifications
 */
export {
  InvariantDescriptor as Invariant,
  InvariantEnforcement as Enforcement
} from "./Conformance.invariant.schema.ts"
/**
 * @category specifications
 */
export * from "./Conformance.profile.schema.ts"
/**
 * Concise canonical name for {@link ConformanceProfile} in the Conformance namespace.
 *
 * @category specifications
 */
export { ConformanceProfile as Profile } from "./Conformance.profile.schema.ts"
/**
 * @category diagnostics
 */
export * from "./Conformance.report.schema.ts"
/**
 * Concise canonical names for conformance diagnostics.
 *
 * @category diagnostics
 */
export { ConformanceIssue as Issue, ConformanceReport as Report } from "./Conformance.report.schema.ts"
/**
 * @category specifications
 */
export * from "./Conformance.source.schema.ts"
/**
 * Concise canonical names for registered specification provenance.
 *
 * @category specifications
 */
export {
  SpecificationReference as Reference,
  SpecificationRevision as Revision,
  SpecificationSource as Source
} from "./Conformance.source.schema.ts"
