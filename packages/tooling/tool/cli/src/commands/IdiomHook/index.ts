/**
 * The shared idiom `PostToolUse` hook core: the Claude Code payload and output
 * schemas, the scanner contract, the once-per-session seen state and the hook
 * program that runs every registered scanner over one parse of the edited
 * file.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

/**
 * @category models
 */
export * from "./IdiomHook.model.ts"
/**
 * Scanner contract, source parsing and the hook program.
 *
 * @category use-cases
 */
export * from "./IdiomHook.ts"
/**
 * Path acceptance, line numbers and the spans an Edit wrote.
 *
 * @category predicates
 */
export * from "./IdiomSource.ts"
