/**
 * Flags of the root policy sweep.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Flag from "effect/cli/Flag";

/** `--base` flag of the root sweep subcommands. @internal @category configuration @since 0.0.0 */
export const lintBaseFlag = Flag.String("base").pipe(Flag.withDefault("origin/main"));
/** `--full` flag of the root sweep subcommands. @internal @category configuration @since 0.0.0 */
export const lintFullFlag = Flag.Boolean("full").pipe(Flag.withDefault(false));
