/**
 * Root flags that take a value before the command name.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

/**
 * Built-in root flags that take their value as the next token.
 *
 * **Example** (Recognize a flag with an argument)
 *
 * ```ts
 * import * as A from "effect/Array"
 * import { ROOT_VALUE_FLAG_NAMES } from "@beep/repo-cli/test/Dispatch"
 *
 * console.log(A.contains(ROOT_VALUE_FLAG_NAMES, "--log-level")) // true
 * ```
 *
 * @category configuration
 */
export const ROOT_VALUE_FLAG_NAMES: ReadonlyArray<string> = ["--completions", "--log-level"]
