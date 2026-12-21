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
 * **Example** (Identify the grant resource)
 * ```ts import.meta.vitest name="Identify the grant resource"
 * import { GrantId } from "@beep/shared-domain/identity/Authority";
 * GrantId.resource // => "authority.grant"
 * ```
 * @category entity-ids
 * @since 0.0.0
 */
export const GrantId = make("grant", {
  description: "Identifier of an authority grant, using the current entity-id representation.",
});
/** @category entity-ids
 * @since 0.0.0
 */
export type GrantId = typeof GrantId.Type;
