import * as Domain from "@alchemy.run/domain"

import { UserId } from "@beep/shared-domain/identity/Shared"

import { Target } from "./MatterWall.rules.ts"
import { MatterAccess } from "./values/MatterAccess.value.ts"

/** Resolve a principal's request against the configured matter wall.
 * @category queries
 */
export class Authorize extends Domain.Query("Authorize", {
  input: { principal: UserId, target: Target },
  success: MatterAccess
}) {}
