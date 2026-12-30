/**
 * `@beep/technical-drawing` — product-neutral hidden-line figure sets on
 * 37 CFR 1.84 sheets: geometry and view domain, sheet composition, filing
 * validator, render manifest, and the ports an adapter implements.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

/**
 * Pure confirmation verification for sheet-set approval.
 *
 * @category models
 */
export * from "./Approval.rules.ts"
/**
 * Sheet-set approval domain.
 *
 * @category models
 */
export * from "./Approval.schemas.ts"
/**
 * Sheet-set approval service.
 *
 * @category models
 */
export * from "./Approval.service.ts"
/**
 * Figure-set renderer and validator service.
 *
 * @category services
 */
export * from "./FigureSet.service.ts"
/**
 * Geometry vocabulary: model, primitives, cameras, projected segments.
 *
 * @category models
 */
export * from "./Geometry.schemas.ts"
/**
 * Canonical segment forms for view comparison.
 *
 * @category models
 */
export * from "./Geometry.segments.ts"
/**
 * SHA-256 digests of recorded bytes.
 *
 * @category utilities
 */
export * from "./Manifest.digest.ts"
/**
 * @category models
 */
export * from "./Manifest.schemas.ts"
/**
 * Pure outline-spacing rules: drawn lines side by side closer than a legible
 * spacing, and their separation.
 *
 * @category utilities
 */
export * from "./Outline.rules.ts"
/**
 * Pure 1.84(m) surface-shading rules.
 *
 * @category utilities
 */
export * from "./Shading.rules.ts"
/**
 * Surface-shading facts, classes, tones, and treatments.
 *
 * @category models
 */
export * from "./Shading.schemas.ts"
/**
 * @category models
 */
export * from "./Sheet.compose.ts"
/**
 * Sheet rules and options.
 *
 * @category models
 */
export * from "./Sheet.schemas.ts"
/**
 * @category errors
 */
export * from "./TechnicalDrawing.errors.ts"
/**
 * Ports an adapter implements.
 *
 * @category ports
 */
export * from "./TechnicalDrawing.ports.ts"
/**
 * Pure filing rules.
 *
 * @category validation
 */
export * from "./Validation.rules.ts"
/**
 * Validator inputs and outputs.
 *
 * @category validation
 */
export * from "./Validation.schemas.ts"
/**
 * View domain and figure-set spec.
 *
 * @category models
 */
export * from "./View.schemas.ts"
