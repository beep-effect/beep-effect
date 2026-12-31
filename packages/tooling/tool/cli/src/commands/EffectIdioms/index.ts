/**
 * `beep effect-idioms` facade: the generated index of installed Effect
 * modules grouped by need, its curated tables and the command group.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

/**
 * The generated list of recent Effect changes.
 *
 * @category use-cases
 */
export * from "./EffectChanges.extract.ts"
/**
 * The effect idiom tell table and hint schemas.
 *
 * @category models
 */
export * from "./EffectIdiomHints.model.ts"
/**
 * The effect idiom hint scan of one parsed file.
 *
 * @category use-cases
 */
export * from "./EffectIdiomHints.ts"
/**
 * @category cli-commands
 */
export * from "./EffectIdioms.command.ts"
/**
 * @category errors
 */
export * from "./EffectIdioms.errors.ts"
/**
 * Module extraction from the installed Effect packages.
 *
 * @category use-cases
 */
export * from "./EffectIdioms.extract.ts"
/**
 * Registers the missed-module hints with the shared PostToolUse idiom hook.
 *
 * @category configuration
 */
export * from "./EffectIdioms.hook.ts"
/**
 * @category models
 */
export * from "./EffectIdioms.model.ts"
/**
 * Need slice and README rendering.
 *
 * @category formatting
 */
export * from "./EffectIdioms.render.ts"
/**
 * Classification, index write, check and lookup programs.
 *
 * @category use-cases
 */
export * from "./EffectIdioms.ts"
/**
 * The curated needs, exclusion and overlay tables.
 *
 * @category configuration
 */
export * from "./EffectModuleNeeds.model.ts"
/**
 * The change a second look reads.
 *
 * @category use-cases
 */
export * from "./EffectReview.extract.ts"
/**
 * Suggestion, outcome and record schemas of the second look.
 *
 * @category models
 */
export * from "./EffectReview.model.ts"
/**
 * The printed review and outcome.
 *
 * @category formatting
 */
export * from "./EffectReview.render.ts"
/**
 * The second look itself: review, try and answer.
 *
 * @category services
 */
export * from "./EffectReview.service.ts"
