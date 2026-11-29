/**
 * Project shared verification path rules into each consumer's path facts.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import { CiChangeProfile, CiLaneRelevance, ciOperationalPatterns } from "./CiOperational.schemas.ts";
import { RoutePlanRules } from "./RoutePlanRegistry.schemas.ts";
import type { CiOperationalPatterns } from "./CiOperational.schemas.ts";

const $I = $RepoCliId.create("commands/Ci/RoutePlanRegistry.service");

interface RoutePlanRegistryShape {
  readonly changeProfile: (patterns: CiOperationalPatterns, paths: ReadonlyArray<string>) => CiChangeProfile;
  readonly rules: RoutePlanRules;
}

/**
 * The rule data and projections used by verification command handlers.
 *
 * @internal
 * @category services
 * @since 0.0.0
 */
export class RoutePlanRegistry extends Context.Service<RoutePlanRegistry, RoutePlanRegistryShape>()(
  $I`RoutePlanRegistry`
) {}

const searchFor = (pattern: string) => {
  const expression = new RegExp(pattern, "u");
  return (path: string): boolean => expression.test(path);
};

const changeProfile = (patterns: CiOperationalPatterns, paths: ReadonlyArray<string>): CiChangeProfile => {
  const goals = searchFor(patterns.goals);
  const docs = searchFor(patterns.docs);
  const codeRoot = searchFor(patterns.codeRoots);
  const desktop = searchFor(patterns.desktop);
  const changed = A.isReadonlyArrayNonEmpty(paths);
  const relevant = (pattern: string | undefined): boolean =>
    O.match(O.fromUndefinedOr(pattern), { onNone: () => true, onSome: (row) => A.some(paths, searchFor(row)) });
  const lanes = patterns.lanes;
  return CiChangeProfile.make({
    goalsOnly: changed && A.every(paths, goals),
    docsOnly: changed && !A.some(paths, codeRoot) && A.every(paths, (path) => goals(path) || docs(path)),
    desktopRustRelevant: changed && A.some(paths, desktop),
    lanes: CiLaneRelevance.make({
      codegen: relevant(lanes?.codegen),
      ecosystem: relevant(lanes?.ecosystem),
      nix: relevant(lanes?.nix),
      desktop_ipc: relevant(lanes?.desktop_ipc),
      sast: relevant(lanes?.sast),
      security: relevant(lanes?.security),
    }),
  });
};

/**
 * Shared registry for the synchronous planner adapters.
 *
 * @internal
 * @category services
 * @since 0.0.0
 */
export const routePlanRegistry: RoutePlanRegistryShape = {
  rules: RoutePlanRules.make({ version: "route-plan-rules/v1", changeProfile: ciOperationalPatterns }),
  changeProfile,
};

/**
 * Provide the same registry to Effect command handlers.
 *
 * @internal
 * @category layers
 * @since 0.0.0
 */
export const RoutePlanRegistryLive = Layer.succeed(RoutePlanRegistry, routePlanRegistry);
