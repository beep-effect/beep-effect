/**
 * Package entry point for `@beep/ontology`.
 *
 * @since 0.0.0
 */

/**
 * Assembly walk and fold entrypoint for the identity-backed ontology fold.
 *
 * @category constructors
 * @since 0.0.0
 */
export * from "./Fold.assembly.ts";
/**
 * Pure Markdown projection over assembled ontologies.
 *
 * @category projections
 * @since 0.0.0
 */
export * from "./Fold.markdown.ts";
/**
 * Schema-first models for the ontology fold.
 *
 * @category models
 * @since 0.0.0
 */
export * from "./Fold.models.ts";
/**
 * The ground RDF dataset projection of an assembled ontology.
 *
 * @category projections
 * @since 0.0.0
 */
export * from "./Fold.projections.ts";
/**
 * gUFO typing of registry terms and the audit of a typed specialization hierarchy.
 *
 * @category models
 * @since 0.0.0
 */
export * from "./Gufo.ts";
/**
 * The repository-owned annotation-to-DoCO and NIF mapping set.
 *
 * @category constructors
 * @since 0.0.0
 */
export * from "./Mapping.annotation.ts";
/**
 * SKOS mapping predicates and their registry expansion.
 *
 * @category models
 * @since 0.0.0
 */
export * from "./Mapping.ts";
