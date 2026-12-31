/**
 * Package identity for the alchemy-aws-extras package.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Derives alchemy-aws-extras identifiers without loading the workspace registry.
 *
 * **Example** (Identify ComputeOptimizerEnrollmentAttributes)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import { $AlchemyAwsExtrasId } from "./AlchemyAwsExtrasId.ts"
 *
 * const id = $AlchemyAwsExtrasId.create("ComputeOptimizerEnrollment")
 * strictEqual(
 *   id.make("ComputeOptimizerEnrollmentAttributes"),
 *   "@beep/alchemy-aws-extras/ComputeOptimizerEnrollment/ComputeOptimizerEnrollmentAttributes"
 * )
 * ```
 *
 * @category configuration
 */
export const $AlchemyAwsExtrasId = /*#__PURE__*/ $BeepId.create("alchemy-aws-extras")
