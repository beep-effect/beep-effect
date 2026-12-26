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
 * **Example** (Match a docs directory)
 *
 * ```ts
 * import { RoutePathRule } from "@beep/repo-cli/commands/Ci/RoutePlanRegistry.schemas"
 *
 * const rule = RoutePathRule.cases.Prefix.make({ prefixes: ["docs/"] })
 * console.log(rule.prefixes) // ["docs/"]
 * ```
 *
 * @internal
 * @category models
 * @since 0.0.0
 */
export const RoutePathRule = S.TaggedUnion({
  Exact: { paths: S.NonEmptyArray(S.NonEmptyString) },
  Prefix: { prefixes: S.NonEmptyArray(S.NonEmptyString) },
  PrefixAndSuffix: { prefix: S.NonEmptyString, suffix: S.NonEmptyString },
}).pipe(
  $I.annoteSchema("RoutePathRule", {
    description: "One path criterion used to project the registry's verification obligations.",
  })
);

/**
 * @internal
 * @category models
 * @since 0.0.0
 */
export type RoutePathRule = typeof RoutePathRule.Type;

/**
 * **Example** (Inspect the registry version)
 *
 * ```ts
 * import { RoutePlanRules } from "@beep/repo-cli/commands/Ci/RoutePlanRegistry.schemas"
 * import { routePlanRegistry } from "@beep/repo-cli/commands/Ci/RoutePlanRegistry.service"
 * import * as S from "effect/Schema"
 *
 * const rules = routePlanRegistry.rules
 * console.log(S.is(RoutePlanRules)(rules), rules.version) // true "route-plan-rules/v1"
 * ```
 *
 * @internal
 * @category models
 * @since 0.0.0
 */
export class RoutePlanRules extends S.Opaque<RoutePlanRules, { readonly brand: unique symbol }>()(
  S.Struct({
    version: S.tag("route-plan-rules/v1"),
    changeProfile: CiOperationalPatterns,
    coverage: S.Struct({
      baselinePath: S.NonEmptyString,
      global: S.NonEmptyArray(RoutePathRule),
      noop: S.NonEmptyArray(RoutePathRule),
    }),
  }).pipe(
    $I.annoteSchema("RoutePlanRules", {
      description: "Versioned path rules projected to verification route consumers.",
    })
  )
) {}
