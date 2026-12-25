/**
 * MatterId schema and runtime type.
 *
 * @packageDocumentation
 * @category entity-ids
 * @since 0.0.0
 */

import { $LawPracticeDomainId } from "@beep/identity/packages";
import * as S from "effect/Schema";
import { EntityIdValue } from "../../entity/EntityId.ts";

const $I = $LawPracticeDomainId.create("identity/LawPractice");

/**
 * Matter entity identifier.
 *
 * **Example** (Make a matter id)
 *
 * ```ts
 * import * as LawPractice from "@beep/shared-domain/identity/LawPractice"
 *
 * console.log(LawPractice.MatterId.make(1))
 * ```
 *
 * @category entity-ids
 * @since 0.0.0
 */
export const MatterId = EntityIdValue.pipe(
  S.brand("LawPracticeMatterId"),
  $I.annoteSchema("LawPracticeMatterId", {
    description: "Identifier for a law-practice matter entity.",
  })
);

/**
 * Runtime type for {@link MatterId}.
 *
 * @see {@link MatterId} for the runtime schema.
 * @category entity-ids
 * @since 0.0.0
 */
export type MatterId = typeof MatterId.Type;
