/**
 * Package identity for the file-processing package.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives file-processing identifiers without loading the workspace registry.
 *
 * **Example** (Identify ArtifactId)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import { $FileProcessingId } from "./FileProcessingId.ts"
 *
 * const id = $FileProcessingId.create("Artifact")
 * strictEqual(
 *   id.make("ArtifactId"),
 *   "@beep/file-processing/Artifact/ArtifactId"
 * )
 * ```
 *
 * @category configuration
 */
export const $FileProcessingId = /*#__PURE__*/ $BeepId.create("file-processing")
