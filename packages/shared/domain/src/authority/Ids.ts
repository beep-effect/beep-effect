/**
 * Pure authority kernel language.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $SharedDomainId } from "@beep/identity/packages";
import * as S from "effect/Schema";

export { DelegationId, GrantId } from "../identity/Authority/index.ts";

const $I = $SharedDomainId.create("authority/Ids");

/**
 * **Example** (Recognize a capability name)
 * ```ts import.meta.vitest name="Recognize a capability name"
 * import { CapabilityId } from "@beep/shared-domain/authority/Ids";
 * import * as S from "effect/Schema";
 * S.is(CapabilityId)("party.review") // => true
 * ```
 * @category identifiers
 * @since 0.0.0
 */
export const CapabilityId = S.NonEmptyString.pipe(
  S.brand("CapabilityId"),
  $I.annoteSchema("CapabilityId", {
    description: "Stable name of a capability declared by a context, rather than a persisted entity id.",
  })
);
/** @category identifiers
 * @since 0.0.0
 */
export type CapabilityId = typeof CapabilityId.Type;
