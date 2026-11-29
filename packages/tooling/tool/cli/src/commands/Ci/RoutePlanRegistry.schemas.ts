/**
 * Versioned rule data for the verification route projections.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import * as S from "effect/Schema";
import { CiOperationalPatterns } from "./CiOperational.schemas.ts";

const $I = $RepoCliId.create("commands/Ci/RoutePlanRegistry.schemas");

/**
 * @internal
 * @category models
 * @since 0.0.0
 */
export class RoutePlanRules extends S.Opaque<RoutePlanRules, { readonly brand: unique symbol }>()(
  S.Struct({
    version: S.tag("route-plan-rules/v1"),
    changeProfile: CiOperationalPatterns,
  }).pipe(
    $I.annoteSchema("RoutePlanRules", {
      description: "Versioned path rules projected to verification route consumers.",
    })
  )
) {}
