/**
 * Shared programs for generated Markdown idiom index directories: compare a
 * committed directory with generated files, rewrite it, read the installed
 * effect manifest, and the `index` subcommand that reports on them.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

/**
 * The flags and handler of the shared `index [--write | --check]` subcommand.
 *
 * @category cli-commands
 * @since 0.0.0
 */
export * from "./IdiomIndex.command.ts";
/**
 * @category models
 * @since 0.0.0
 */
export * from "./IdiomIndex.model.ts";
/**
 * Directory diff and rewrite programs and the installed effect manifest reader.
 *
 * @category use-cases
 * @since 0.0.0
 */
export * from "./IdiomIndex.ts";
