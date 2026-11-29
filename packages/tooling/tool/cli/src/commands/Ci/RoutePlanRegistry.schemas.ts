/**
 * Versioned rule data for the verification route projections.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import * as S from "effect/Schema";
import { CiOperationalPatterns } from "./CiOperational.schemas.ts";

const $I = $RepoCliId.create("commands/Ci/RoutePlanRegistry.schemas");

/**
 * @internal
 * @category models
 * @since 0.0.0
 */
export const RoutePathRule = S.TaggedUnion({
  Exact: { paths: S.NonEmptyArray(S.NonEmptyString) },
  Prefix: { prefixes: S.NonEmptyArray(S.NonEmptyString) },
  PrefixAndSuffix: { prefix: S.NonEmptyString, suffix: S.NonEmptyString },
  Pattern: { expression: S.NonEmptyString },
  BasenamePattern: { expression: S.NonEmptyString },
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
 * @internal
 * @category models
 * @since 0.0.0
 */
export const LintPolicyPathTrigger = LiteralKit([
  "tsconfig",
  "dependency-manifest",
  "turbo-config",
  "lint-configuration",
  "policy-implementation",
]).pipe(
  $I.annoteSchema("LintPolicyPathTrigger", {
    description: "Escalation triggers that can be decided from a changed path and the policy seal.",
  })
);

/**
 * @internal
 * @category models
 * @since 0.0.0
 */
export type LintPolicyPathTrigger = typeof LintPolicyPathTrigger.Type;

/**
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
    lintPolicy: S.Struct({
      fingerprintPath: S.NonEmptyString,
      orderedTriggers: S.NonEmptyArray(
        S.Struct({
          trigger: LintPolicyPathTrigger.omit(["policy-implementation"]),
          paths: S.NonEmptyArray(RoutePathRule),
        })
      ),
      implementation: S.NonEmptyArray(RoutePathRule),
    }),
  }).pipe(
    $I.annoteSchema("RoutePlanRules", {
      description: "Versioned path rules projected to verification route consumers.",
    })
  )
) {}
