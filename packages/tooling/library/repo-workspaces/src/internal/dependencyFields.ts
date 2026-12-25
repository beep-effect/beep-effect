import type { DependencyBlocks } from "./manifestFields.ts";

/**
 * Lists every dependency map a manifest declares, in manifest order.
 *
 * **Example** (Inspect manifest dependency field order)
 *
 * ```ts
 * import { ALL_DEPENDENCY_FIELDS } from "@beep/repo-workspaces/internal/dependencyFields"
 *
 * console.log(ALL_DEPENDENCY_FIELDS.join(", ")) // dependencies, devDependencies, peerDependencies, optionalDependencies
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const ALL_DEPENDENCY_FIELDS: ReadonlyArray<keyof DependencyBlocks.Encoded> = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
];
