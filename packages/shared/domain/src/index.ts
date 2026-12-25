/**
 * Shared domain role package.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

/**
 * Entity identifier constructor namespace.
 *
 * **Example** (Log EntityIdValue export)
 *
 * ```ts
 * import { EntityId } from "@beep/shared-domain"
 *
 * console.log(EntityId.EntityIdValue)
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export * as EntityId from "./entity/EntityId.ts";
/**
 * Epistemic entity-id registry namespace.
 *
 * **Example** (Log CandidateClaimId resource)
 *
 * ```ts
 * import { Epistemic } from "@beep/shared-domain"
 *
 * console.log(Epistemic.CandidateClaimId.resource)
 * ```
 *
 * @category entity-ids
 * @since 0.0.0
 */
export * as Epistemic from "./identity/Epistemic/index.ts";
/**
 * Law-practice entity-id registry namespace.
 *
 * **Example** (Log MatterId resource)
 *
 * ```ts
 * import { LawPractice } from "@beep/shared-domain"
 *
 * console.log(LawPractice.MatterId.resource)
 * ```
 *
 * @category entity-ids
 * @since 0.0.0
 */
export * as LawPractice from "./identity/LawPractice/index.ts";
/**
 * Shared entity-id registry namespace.
 *
 * **Example** (Log UserId resource)
 *
 * ```ts
 * import { Shared } from "@beep/shared-domain"
 *
 * console.log(Shared.UserId.resource)
 * ```
 *
 * @category entity-ids
 * @since 0.0.0
 */
export * as Shared from "./identity/Shared/index.ts";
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
 * @since 0.0.0
 */
export * as ClaimLifecycle from "./values/ClaimLifecycle/index.ts";
