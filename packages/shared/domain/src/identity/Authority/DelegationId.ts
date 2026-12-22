/**
 * Authority entity identifier.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $SharedDomainId } from "@beep/identity/packages";
import * as EntityId from "../../entity/EntityId.ts";

const $I = $SharedDomainId.create("identity/Authority");
const make = EntityId.factory("authority", $I);

/**
 * Identifies the delegation through which a principal exercised a grant.
 *
 * **Example** (Identify the delegation resource)
 * ```ts import.meta.vitest name="Identify the delegation resource"
 * import { DelegationId } from "@beep/shared-domain/identity/Authority";
 * DelegationId.resource // => "authority.delegation"
 * ```
 * @category entity-ids
 * @since 0.0.0
 */
export const DelegationId = make("delegation", {
  description: "Identifier of an authority delegation, using the current entity-id representation.",
});
/**
 * The optional link in a grant reference when the holder acted through delegation.
 *
 * @category entity-ids
 * @since 0.0.0
 */
export type DelegationId = typeof DelegationId.Type;
