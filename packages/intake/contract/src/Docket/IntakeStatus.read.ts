import * as S from "effect/Schema"

import { LiteralKit } from "@beep/schema/LiteralKit"

import { $IntakeContractId } from "../internal/identity.ts"

const $I = $IntakeContractId.create("Docket/IntakeStatus.read")

/**
 * **Example** (Select one provider message)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import { IntakeStatusRequest } from "@beep/intake-contract"
 *
 * const request = IntakeStatusRequest.make({ messageId: "mail-1" })
 * strictEqual(request.messageId, "mail-1")
 * ```
 *
 * @category schemas
 */
export const IntakeStatusRequest = S.Struct({ messageId: S.NonEmptyString }).pipe(
  $I.annoteSchema("IntakeStatusRequest", { description: "Provider message selected for an authorized status read." })
)

/**
 * **Example** (Recognize a retry)
 *
 * ```ts
 * import { strictEqual } from "node:assert"
 * import { IntakeStatus } from "@beep/intake-contract"
 * import * as S from "effect/Schema"
 *
 * const status = S.decodeUnknownSync(IntakeStatus)("retry")
 * strictEqual(status, "retry")
 * ```
 *
 * @category schemas
 */
export const IntakeStatus = LiteralKit(["unseen", "retry", "entered", "not-docket", "review-requested"]).pipe(
  $I.annoteSchema("IntakeStatus", { description: "Assessment status returned for a provider message." })
)
