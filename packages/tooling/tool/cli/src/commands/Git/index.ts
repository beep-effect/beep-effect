/**
 * Git command facade.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

/**
 * @category cli-commands
 * @since 0.0.0
 */
export { gitCommand, regenerateMergeDriverMessage } from "./Git.command.ts";
/**
 * @category models
 * @since 0.0.0
 */
export {
  GoalManifestProjectionPath,
  MergeDriverProjectionFile,
  MergeDriverProjectionPath,
} from "./Git.schemas.ts";
/**
 * @category models
 * @since 0.0.0
 */
export { PushGuardInput } from "./PushGuard.schemas.ts";
/**
 * @category use-cases
 * @since 0.0.0
 */
export { pushGuardMain, pushGuardOutput } from "./PushGuard.ts";
