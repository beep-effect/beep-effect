/**
 * Project shared verification path rules into each consumer's path facts.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import { memoize } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as Layer from "effect/Layer";
import * as MutableHashMap from "effect/MutableHashMap";
import * as O from "effect/Option";
import * as Str from "effect/String";
import { CiChangeProfile, CiLaneRelevance, ciOperationalPatterns } from "./CiOperational.schemas.ts";
import { LintPolicyPathTrigger, RoutePathRule, RoutePlanRules } from "./RoutePlanRegistry.schemas.ts";
import type { Predicate } from "effect/Predicate";
import type { CiOperationalPatterns, CiRelevanceLane } from "./CiOperational.schemas.ts";

const $I = $RepoCliId.create("commands/Ci/RoutePlanRegistry.service");

interface RoutePlanRegistryShape {
  readonly changeProfile: (patterns: CiOperationalPatterns, paths: ReadonlyArray<string>) => CiChangeProfile;
  readonly isCoverageNoopInput: (path: string) => boolean;
  readonly isGlobalCoverageInput: (path: string) => boolean;
  readonly isGoalsOnly: (patterns: CiOperationalPatterns, paths: ReadonlyArray<string>) => boolean;
  readonly lintPolicyPathTrigger: (isSealed: Predicate<string>, path: string) => O.Option<LintPolicyPathTrigger>;
  readonly rules: RoutePlanRules;
}

/**
 * The rule data and projections used by verification command handlers.
 *
 * **Example** (Use the configured profile rules)
 *
 * ```ts
 * import { RoutePlanRegistry, RoutePlanRegistryLive } from "@beep/repo-cli/commands/Ci/RoutePlanRegistry.service"
 * import * as Effect from "effect/Effect"
 *
 * const profile = RoutePlanRegistry.useSync(({ changeProfile, rules }) =>
 *   changeProfile(rules.changeProfile, ["docs/guide.md"])
 * ).pipe(Effect.provide(RoutePlanRegistryLive))
 * console.log(Effect.runSync(profile).docsOnly) // true
 * ```
 *
 * @internal
 * @category services
 * @since 0.0.0
 */
export class RoutePlanRegistry extends Context.Service<RoutePlanRegistry, RoutePlanRegistryShape>()(
  $I`RoutePlanRegistry`
) {}

/**
 * Remember what a pure reading of one text key returned, so a path that several
 * rules or change sets name is read once.
 *
 * **Gotchas**
 *
 * The answers live as long as the returned function. A reading that throws is
 * not remembered.
 *
 * **Example** (Read one path twice)
 *
 * ```ts import.meta.vitest name="Read one path twice"
 * import { oncePerKey } from "@beep/repo-cli/commands/Ci/RoutePlanRegistry.service"
 * import * as Str from "effect/String"
 *
 * const isMarkdown = oncePerKey(Str.endsWith(".md"))
 *
 * isMarkdown("README.md") // => true
 * isMarkdown("README.md") // => true
 * ```
 *
 * @param read - Pure function of its key.
 * @returns The same function, computing the answer for each distinct key once.
 * @internal
 * @category utilities
 * @since 0.0.0
 */
export const oncePerKey = <Answer>(read: (key: string) => Answer): ((key: string) => Answer) => {
  const known = MutableHashMap.empty<string, Answer>();
  return (key) =>
    O.getOrElse(MutableHashMap.get(known, key), () => {
      const answer = read(key);
      MutableHashMap.set(known, key, answer);
      return answer;
    });
};

const searchFor = oncePerKey((pattern) => {
  const expression = new RegExp(pattern, "u");
  return (path: string): boolean => expression.test(path);
});

const isGoalsOnly = (patterns: CiOperationalPatterns, paths: ReadonlyArray<string>): boolean =>
  A.isReadonlyArrayNonEmpty(paths) && A.every(paths, searchFor(patterns.goals));

const changeProfile = (patterns: CiOperationalPatterns, paths: ReadonlyArray<string>): CiChangeProfile => {
  const goals = searchFor(patterns.goals);
  const docs = searchFor(patterns.docs);
  const codeRoot = searchFor(patterns.codeRoots);
  const changed = A.isReadonlyArrayNonEmpty(paths);
  const relevant = (lane: CiRelevanceLane): boolean =>
    O.match(O.fromUndefinedOr(patterns.lanes?.[lane]), {
      onNone: () => true,
      onSome: (pattern) => A.some(paths, searchFor(pattern)),
    });
  return CiChangeProfile.make({
    goalsOnly: isGoalsOnly(patterns, paths),
    docsOnly: changed && !A.some(paths, codeRoot) && A.every(paths, (path: string) => goals(path) || docs(path)),
    lanes: CiLaneRelevance.make({
      codegen: relevant("codegen"),
      docgen: relevant("docgen"),
      sast: relevant("sast"),
      security: relevant("security"),
    }),
  });
};

const compilePathRule = (rule: RoutePathRule): ((path: string) => boolean) =>
  RoutePathRule.match(rule, {
    Exact: ({ paths }) => {
      const exact = HashSet.fromIterable(paths);
      return (path: string) => HashSet.has(exact, path);
    },
    Prefix: ({ prefixes }) => {
      const matches = A.map(prefixes, (prefix) => Str.startsWith(prefix));
      return (path: string) => A.some(matches, (matchesPath) => matchesPath(path));
    },
    PrefixAndSuffix:
      ({ prefix, suffix }) =>
      (path: string) =>
        Str.startsWith(prefix)(path) && Str.endsWith(suffix)(path),
    Pattern: ({ expression }) => searchFor(expression),
    BasenamePattern: ({ expression }) => {
      const matches = searchFor(expression);
      return (path: string) => matches(A.lastNonEmpty(Str.split(path, "/")));
    },
  });

const compilePathRules = (rules: ReadonlyArray<RoutePathRule>): ((path: string) => boolean) => {
  const matches = A.map(rules, compilePathRule);
  return (path) => A.some(matches, (matchesPath) => matchesPath(path));
};

const coverageBaselinePath = "standards/coverage.regression-baseline.jsonc";
const lintPolicyFingerprintPath = "standards/policy-tools.fingerprint.json";
const rootWorkspaceInputs = [".bun-version", "bun.lock"] as const;

const rules = RoutePlanRules.make({
  version: "route-plan-rules/v1",
  changeProfile: ciOperationalPatterns,
  coverage: {
    baselinePath: coverageBaselinePath,
    global: [
      {
        _tag: "Exact",
        paths: [
          ...rootWorkspaceInputs,
          "package.json",
          coverageBaselinePath,
          "packages/tooling/library/repo-cli-kit/src/cli/EnvConfig.ts",
          "packages/tooling/tool/cli/src/commands/Quality/Quality.errors.ts",
          "packages/tooling/tool/cli/src/commands/Quality/Quality.schemas.ts",
          "packages/tooling/tool/cli/src/commands/Quality/Tasks.ts",
          "packages/tooling/tool/cli/src/commands/Quality/internal/QualityArtifactSupport.ts",
          "packages/tooling/tool/cli/src/commands/Quality/internal/CoverageEnvironment.ts",
          "packages/tooling/tool/cli/src/internal/repo-run/ChangedFiles.ts",
          "turbo.json",
          "tsconfig.base.json",
          "tsconfig.json",
          "tsconfig.packages.json",
          "vitest.config.ts",
        ],
      },
      {
        _tag: "Prefix",
        prefixes: [
          ".github/",
          "packages/tooling/library/repo-cli-kit/src/artifacts/",
          "packages/tooling/library/repo-cli-kit/src/process/",
          "packages/tooling/test-kit/",
          "packages/tooling/tool/cli/src/commands/Ci/",
          "packages/tooling/tool/cli/src/commands/Quality/internal/Coverage",
          "packages/tooling/tool/cli/src/internal/ratchet/",
        ],
      },
    ],
    noop: [
      { _tag: "Exact", paths: ["AGENTS.md", "CLAUDE.md", "CONTRIBUTING.md", "LICENSE", "README.md", "SECURITY.md"] },
      { _tag: "Prefix", prefixes: ["docs/", "explorations/", "goals/"] },
      { _tag: "PrefixAndSuffix", prefix: "standards/", suffix: ".md" },
    ],
  },
  lintPolicy: {
    fingerprintPath: lintPolicyFingerprintPath,
    orderedTriggers: [
      {
        trigger: "tsconfig",
        paths: [{ _tag: "BasenamePattern", expression: /^(?:ts|js)config(?:\..+)?\.json$/u.source }],
      },
      {
        trigger: "dependency-manifest",
        paths: [
          { _tag: "Exact", paths: [...rootWorkspaceInputs, ".nvmrc", "bunfig.toml"] },
          { _tag: "BasenamePattern", expression: /^package\.json$/u.source },
          { _tag: "Prefix", prefixes: ["patches/"] },
        ],
      },
      {
        trigger: "turbo-config",
        paths: [{ _tag: "BasenamePattern", expression: /^turbo\.json$/u.source }],
      },
      {
        trigger: "lint-configuration",
        paths: [
          {
            _tag: "Exact",
            paths: ["_typos.toml", "tsdoc.json", "standards/lint-policy.sweeps.jsonc", lintPolicyFingerprintPath],
          },
          { _tag: "Pattern", expression: /^(?:\.oxlintrc[^/]*\.jsonc?|biome[^/]*\.jsonc?)$/u.source },
        ],
      },
    ],
    implementation: [
      {
        _tag: "Exact",
        paths: [
          "packages/tooling/tool/cli/src/commands/Ci/PolicyFingerprintGraph.schemas.ts",
          "packages/tooling/tool/cli/src/commands/Ci/PolicyFingerprintGraph.ts",
          "packages/tooling/tool/cli/src/commands/Ci/PolicySources.ts",
        ],
      },
      {
        _tag: "Prefix",
        prefixes: ["packages/tooling/policy-pack/", "packages/tooling/tool/cli/src/commands/Lint/"],
      },
    ],
  },
});

const lintPolicyPathRules = A.map(rules.lintPolicy.orderedTriggers, ({ trigger, paths }) => ({
  trigger,
  matches: compilePathRules(paths),
}));
const isPolicyImplementation = compilePathRules(rules.lintPolicy.implementation);

const lintPolicyPathTriggersUnderSeal = memoize((isSealed: Predicate<string>) =>
  oncePerKey(
    (path): O.Option<LintPolicyPathTrigger> =>
      A.findFirst(lintPolicyPathRules, ({ matches }) => matches(path)).pipe(
        O.map(({ trigger }) => trigger),
        O.orElse(() =>
          O.liftPredicate(
            LintPolicyPathTrigger.Enum["policy-implementation"],
            () => isSealed(path) || isPolicyImplementation(path)
          )
        )
      )
  )
);

const lintPolicyPathTrigger = (isSealed: Predicate<string>, path: string): O.Option<LintPolicyPathTrigger> =>
  lintPolicyPathTriggersUnderSeal(isSealed)(path);

/**
 * Shared registry for the synchronous planner adapters.
 *
 * **Example** (Classify a root coverage input)
 *
 * ```ts
 * import { routePlanRegistry } from "@beep/repo-cli/commands/Ci/RoutePlanRegistry.service"
 *
 * console.log(routePlanRegistry.isGlobalCoverageInput("bun.lock")) // true
 * ```
 *
 * @internal
 * @category services
 * @since 0.0.0
 */
export const routePlanRegistry: RoutePlanRegistryShape = {
  rules,
  isGlobalCoverageInput: compilePathRules(rules.coverage.global),
  isCoverageNoopInput: compilePathRules(rules.coverage.noop),
  isGoalsOnly,
  lintPolicyPathTrigger,
  changeProfile,
};

/**
 * Provide the same registry to Effect command handlers.
 *
 * **Example** (Provide the registry to a coverage query)
 *
 * ```ts
 * import { RoutePlanRegistry, RoutePlanRegistryLive } from "@beep/repo-cli/commands/Ci/RoutePlanRegistry.service"
 * import * as Effect from "effect/Effect"
 *
 * const query = RoutePlanRegistry.useSync(({ isCoverageNoopInput }) => isCoverageNoopInput("README.md"))
 * console.log(Effect.runSync(query.pipe(Effect.provide(RoutePlanRegistryLive)))) // true
 * ```
 *
 * @internal
 * @category layers
 * @since 0.0.0
 */
export const RoutePlanRegistryLive = Layer.succeed(RoutePlanRegistry, routePlanRegistry);
