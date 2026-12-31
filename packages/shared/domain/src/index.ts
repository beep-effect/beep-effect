/**
 * Shared domain role package.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

export { CalendarDate } from "./values/CalendarDate.schema.ts"
/**
 * Entity identifier value namespace.
 *
 * **Example** (Log EntityIdValue export)
 *
 * ```ts
 * import { EntityId } from "@beep/shared-domain"
 *
 * console.log(EntityId.EntityIdValue)
 * ```
 *
 * @category entity-ids
 */
export * as EntityId from "./values/EntityIdValue.id.ts"
/**
 * Epistemic entity-id registry namespace.
 *
 * **Example** (Make a candidate claim id)
 *
 * ```ts
 * import { Epistemic } from "@beep/shared-domain"
 *
 * console.log(Epistemic.CandidateClaimId.make(1))
 * ```
 *
 * @category entity-ids
 */
export * as Epistemic from "./identity/Epistemic/index.ts"
/**
 * Law-practice entity-id registry namespace.
 *
 * **Example** (Make a matter id)
 *
 * ```ts
 * import { LawPractice } from "@beep/shared-domain"
 *
 * console.log(LawPractice.MatterId.make(1))
 * ```
 *
 * @category entity-ids
 */
export * as LawPractice from "./identity/LawPractice/index.ts"
/**
 * Shared entity-id registry namespace.
 *
 * **Example** (Make a user id)
 *
 * ```ts
 * import { Shared } from "@beep/shared-domain"
 *
 * console.log(Shared.UserId.make(1))
 * ```
 *
 * @category entity-ids
 */
export * as Shared from "./identity/Shared/index.ts"
/**
 * Admission lifecycle vocabulary for claims.
 *
 * **Example** (Log the admitted state)
 *
 * ```ts
 * import { ClaimLifecycle } from "@beep/shared-domain"
 *
 * console.log(ClaimLifecycle.ClaimLifecycle.Enum.admitted)
 * ```
 *
 * @category value-objects
 */
export * as ClaimLifecycle from "./values/ClaimLifecycle.schema.ts"
export { KgAttributionSource } from "./values/KgAttributionSource.schema.ts"
export { PracticeKgEpistemicStatus } from "./values/PracticeKgEpistemicStatus.schema.ts"
export { AnswerState } from "./values/AnswerState.schema.ts"
export { QuestionOptionId } from "./values/QuestionOptionId.id.ts"
