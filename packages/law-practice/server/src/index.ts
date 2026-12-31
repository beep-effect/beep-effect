/**
 * Package entry point for `@beep/law-practice-server`.
 *
 * @packageDocumentation
 * @category layers
 * @since 0.0.0
 */

/**
 * @category use-cases
 */
export * from "./PracticeKg.compare.ts"
/**
 * @category use-cases
 */
export * from "./PracticeKg.contacts.ts"
/**
 * @category use-cases
 */
export * from "./PracticeKg.correspondents.ts"
/**
 * @category errors
 */
export * from "./PracticeKg.errors.ts"
export * from "./PracticeKg.families.ts"
/** DuckDB projection builder. @category use-cases */
export { buildDuckDb, GraphTextSourceSpec, indexDuckDbDocuments } from "./PracticeKg.fts.ts"
/**
 * @category services
 */
export * from "./PracticeKg.host.ts"
/**
 * @category use-cases
 */
export * from "./PracticeKg.mail-index.ts"
export * from "./PracticeKg.matter-lookup.ts"
export * from "./PracticeKg.matters.ts"
/**
 * @category services
 */
export * from "./PracticeKg.projections.ts"
/**
 * @category constants
 */
export * from "./PracticeKg.queries.ts"
export * from "./PracticeKg.references.ts"
/**
 * @category use-cases
 */
export * from "./PracticeKg.register.ts"
/**
 * @category schemas
 */
export * from "./PracticeKg.rows.ts"
/**
 * @category schemas
 */
export * from "./PracticeKg.schemas.ts"
/**
 * @category handlers
 */
export * from "./PracticeKg.tool-handlers.ts"
export * from "./PracticeKg.verify.ts"
export * from "./PracticeKg.wall.ts"
/**
 * @category tools
 */
export * from "./Tools.ts"
