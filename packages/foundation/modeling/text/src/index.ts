/**
 * Domain-agnostic text identity and anchoring values — the canonical "where in
 * which source text?" substrate that grounding, extraction, and evidence systems share.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

/**
 * Occurrence identity: anchors-table rows and the ids minted from them.
 *
 * @category models
 * @since 0.0.0
 */
export * from "./Occurrence.ts";
/**
 * The quote selector: an exact quote with optional context.
 *
 * @category models
 * @since 0.0.0
 */
export * from "./Selector.ts";
/**
 * Exact extracted-source identity and digest/version schemas.
 *
 * @category models
 * @since 0.0.0
 */
export * from "./SourceTextIdentity.ts";
/**
 * TextAnchor: char-offset anchor into a source document plus the quoted span.
 *
 * @category models
 * @since 0.0.0
 */
export * from "./TextAnchor.ts";
/**
 * Fail-closed verified-anchor construction.
 *
 * @category models
 * @since 0.0.0
 */
export * from "./VerifiedTextAnchor.ts";
