/**
 * CandidateClaimId schema and runtime type.
 *
 * @packageDocumentation
 * @category entity-ids
 * @since 0.0.0
 */

import { $SharedDomainId } from "@beep/identity/packages";
import * as S from "effect/Schema";
import { EntityIdValue } from "../../entity/EntityId.ts";

const $I = $SharedDomainId.create("identity/Epistemic");

/**
 * Candidate claim entity identifier.
 *
 * **Example** (Make a candidate claim id)
 *
 * ```ts
 * import * as Epistemic from "@beep/shared-domain/identity/Epistemic"
 *
 * console.log(Epistemic.CandidateClaimId.make(1))
 * ```
 *
 * @category entity-ids
 * @since 0.0.0
 */
export const CandidateClaimId = EntityIdValue.pipe(
  S.brand("EpistemicCandidateClaimId"),
  $I.annoteSchema("EpistemicCandidateClaimId", {
    description: "Identifier for a candidate claim entity.",
  })
);

/**
 * Runtime type for {@link CandidateClaimId}.
 *
 * **Example** (Decode CandidateClaimId value)
 *
 * ```ts
 * import * as Effect from "effect/Effect";
 * import * as Epistemic from "@beep/shared-domain/identity/Epistemic"
 * import * as S from "effect/Schema"
 *
 * const program = Effect.gen(function* () {
 *   const id: Epistemic.CandidateClaimId = yield* S.decodeUnknownEffect(Epistemic.CandidateClaimId)(1)
 *   return id
 * })
 * console.log(program)
 * ```
 *
 * @category entity-ids
 * @since 0.0.0
 */
export type CandidateClaimId = typeof CandidateClaimId.Type;
