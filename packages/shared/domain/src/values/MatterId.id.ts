/**
 * MatterId schema and runtime type.
 *
 * @packageDocumentation
 * @category entity-ids
 * @since 0.0.0
 */

import * as S from "effect/Schema"

import { StoredIdentity } from "../internal/identity.ts"
import { EntityIdValue } from "./EntityIdValue.id.ts"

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
 */
export const MatterId = EntityIdValue.pipe(S.brand("LawPracticeMatterId")).annotate({
  description: "Identifier for a law-practice matter entity.",
  ...StoredIdentity.MatterId
})

/**
 * Runtime type for {@link MatterId}.
 *
 * @see {@link MatterId} for the runtime schema.
 * @category entity-ids
 */
export type MatterId = typeof MatterId.Type
