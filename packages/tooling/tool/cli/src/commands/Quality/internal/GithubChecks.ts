/**
 * GitHub check lane planning for Quality commands.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { isCiSync, readTurboCacheEnvironmentSync } from "@beep/repo-cli-kit/cli/EnvConfig";
import { resolveTurboCachePlan, turboCachePlanArgs } from "@beep/repo-cli-kit/cli/TurboCache";
import { QualityTaskStep } from "@beep/repo-cli-kit/process/index";
import { A, Str } from "@beep/utils";
import * as OptionUtils from "@beep/utils/Option";
import { dual, pipe } from "effect/Function";
import * as Match from "effect/Match";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import { CiLocalStepPlan, ciLaneDispatchStep } from "../../Ci/CiLane.ts";
import {
  GithubCheckLaneIsolation,
  GithubCheckLaneSpec,
  GithubCheckLaneTier,
  GithubCheckLaneWave,
  GithubCheckLaneWaveSpec,
} from "../Quality.schemas.ts";
import type { CiLaneId } from "../../Ci/CiLane.ts";
import type {
  FallowQualityFeatureFamily,
  GithubCheckLaneStage,
  GithubCheckLaneWave as GithubCheckLaneWaveType,
  GithubCheckMode,
  GithubChecksFallowFeatureMatrix,
  GithubChecksFallowFeatureMatrixRow,
  QualityConcurrencyPlan,
} from "../Quality.schemas.ts";

const bunRunLane = (repoRoot: string, label: string, args: ReadonlyArray<string>): QualityTaskStep =>
  QualityTaskStep.make({
    label,
    command: "bun",
    args: ["run", ...args],
    cwd: repoRoot,
  });

const bunxLane = (repoRoot: string, label: string, args: ReadonlyArray<string>): QualityTaskStep =>
  QualityTaskStep.make({
    label,
    command: "bunx",
    args,
    cwd: repoRoot,
  });

const rootTaskLane = (repoRoot: string, label: string, task: string, base?: string): QualityTaskStep =>
  QualityTaskStep.make({
    ...bunxLane(repoRoot, label, [
      "turbo",
      "run",
      task,
      ...turboCachePlanArgs(
        resolveTurboCachePlan(readTurboCacheEnvironmentSync(), {
          args: ["--summarize"],
          ci: isCiSync(),
        })
      ),
      "--summarize",
    ]),
    ...OptionUtils.getSomesStruct({
      env: O.map(O.fromUndefinedOr(base), (base) => ({ BEEP_PROOF_BASE: base })),
    }),
  });

const repoCliLane = (repoRoot: string, label: string, args: ReadonlyArray<string>): QualityTaskStep =>
  bunRunLane(repoRoot, label, ["beep", "quality", ...args]);

const PRE_PUSH_CI_LANE_PLAN = CiLocalStepPlan.make({
  affected: true,
  base: "origin/main",
  onMainBranch: false,
});

const ciLaneStep = (repoRoot: string, label: string, laneId: CiLaneId): QualityTaskStep =>
  ciLaneDispatchStep(repoRoot, label, laneId, PRE_PUSH_CI_LANE_PLAN);

const ts2589QuarantineLane = (step: QualityTaskStep): QualityTaskStep =>
  QualityTaskStep.make({
    ...step,
    flakeQuarantine: "ts2589-no-location",
  });

const githubCheckLane = (
  id: string,
  tier: GithubCheckLaneTier,
  stage: GithubCheckLaneStage,
  wave: GithubCheckLaneWaveType,
  step: QualityTaskStep,
  blockedBy: ReadonlyArray<string> = A.empty<string>()
): GithubCheckLaneSpec =>
  GithubCheckLaneSpec.make({
    id,
    tier,
    stage,
    wave,
    blockedBy,
    step,
  });

const githubCheckLaneInTier: {
  (lane: GithubCheckLaneSpec, tier: GithubCheckLaneTier): GithubCheckLaneSpec;
  (tier: GithubCheckLaneTier): (lane: GithubCheckLaneSpec) => GithubCheckLaneSpec;
} = dual(
  2,
  (lane: GithubCheckLaneSpec, tier: GithubCheckLaneTier): GithubCheckLaneSpec =>
    GithubCheckLaneSpec.make({ ...lane, tier })
);

const githubCheckLaneWaves = (lanes: ReadonlyArray<GithubCheckLaneSpec>): ReadonlyArray<GithubCheckLaneWaveSpec> =>
  pipe(
    GithubCheckLaneWave.literals,
    A.map((wave) => {
      const waveLanes = A.filter(lanes, (lane) => lane.wave === wave);
      return A.isReadonlyArrayEmpty(waveLanes)
        ? O.none()
        : GithubCheckLaneWaveSpec.makeOption({ lanes: waveLanes, wave });
    }),
    A.getSomes
  );

const githubCheckOrderedLaneWaves = (
  lanes: ReadonlyArray<GithubCheckLaneSpec>
): ReadonlyArray<GithubCheckLaneWaveSpec> => {
  const waves: Array<GithubCheckLaneWaveSpec> = [];
  for (const lane of lanes) {
    const open = A.last(waves);
    if (O.isSome(open) && open.value.wave === lane.wave) {
      waves[A.length(waves) - 1] = GithubCheckLaneWaveSpec.make({
        lanes: A.append(open.value.lanes, lane),
        wave: lane.wave,
      });
    } else {
      waves.push(GithubCheckLaneWaveSpec.make({ lanes: [lane], wave: lane.wave }));
    }
  }
  return waves;
};

const exclusiveGithubCheckLane = (lane: GithubCheckLaneSpec): GithubCheckLaneSpec =>
  GithubCheckLaneSpec.make({ ...lane, isolation: GithubCheckLaneIsolation.Enum.exclusive });

/**
 * Command-internal GitHub check lane constructors.
 *
 * **Details**
 *
 * `githubCheckLaneWaves` gives the canonical local order: preflight, then heavy
 * (build, lint, check), then test, then documentation. The cheap policy gates
 * fail most often, and JSDoc and docgen are the slowest, rarely failing tail.
 * `githubCheckOrderedLaneWaves` keeps the evidence order, which interleaves
 * the static waves, and folds only consecutive lanes of one static wave into
 * one wave spec; a width of one reproduces the serial runner exactly.
 *
 * A lane id names the command the lane runs and doubles as its step label, so
 * the `[beep-cli] <label>` log prefix, the lane-proof ledger key, the
 * remediation hint needle and the wave-order seed key are one string. The tier
 * is metadata: both local proof tiers may schedule the same id. An exclusive
 * lane runs in a chunk of its own whatever the tier's width: the Turbo graph
 * lanes (`build`, `lint`, `lint-policy`, `check`) share `dist/` outputs and the
 * local Turbo cache, `coverage` writes its shard artifacts, `test-integration`
 * owns the SQL resource and `codegen` rewrites tracked files.
 *
 * **Example** (Inspect GitHub checks)
 *
 * ```ts
 * import { githubCheckLanePlan } from "@beep/repo-cli/test/Quality"
 *
 * console.log(githubCheckLanePlan.bunRunLane("/repo", "quality:check", ["check"]).label)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const githubCheckLanePlan = {
  bunRunLane,
  exclusiveGithubCheckLane,
  githubCheckOrderedLaneWaves,
  githubCheckLane,
  githubCheckLaneInTier,
  githubCheckLaneWaves,
  repoCliLane,
  ts2589QuarantineLane,
} as const;

const tsconfigSyncLane = (repoRoot: string, tier: GithubCheckLaneTier): GithubCheckLaneSpec =>
  githubCheckLane(
    "repo-sanity:tsconfig-sync",
    tier,
    "repo-sanity",
    "preflight",
    rootTaskLane(repoRoot, "repo-sanity:tsconfig-sync", "config-sync:check")
  );

/**
 * Build the repo-quality diagnostic lanes used by GitHub check collectors.
 *
 * **Details**
 *
 * Exclusive lanes run alone. The four Turbo graph lanes share `dist/` outputs
 * and the local Turbo cache (`check` and `lint` both depend on `^build`).
 * Coverage runs its own ten-shard executor under the pinned worker topology
 * its ratchet baseline was measured with. Codegen rewrites tracked files in
 * place before comparing them, and the integration lane owns the shared SQL
 * container.
 *
 * The check lane runs `ci lane check`, the Turbo `check` graph only; the
 * Effect rules run inside its patched tsrs typecheck, and test-file
 * typecheck belongs to `quality:lint-policy`. `lint:shadcn` has no lane here:
 * its one hosted owner is the Repo Sanity CiLane body, which
 * `yeet final-check` replays. Docgen runs bounded (`origin/main...HEAD` plus
 * dirty files) and escalates to the full proof when global docgen inputs
 * changed; the hosted Docgen lane keeps the full-repo proof. Doctest runs the
 * full fleet with no `--affected --base` narrowing, as `heavy.yml` does, and
 * unchanged packages replay from the Turbo cache, so the doctest inputs
 * exclude every nested `node_modules`. Storybook turns the affected shape into
 * its change-profile gate, so a branch without Storybook inputs pays one git
 * diff instead of the build and browser run.
 *
 * **Example** (Inspect GitHub checks)
 *
 * ```ts
 * import { githubCheckQualityLanes } from "@beep/repo-cli/test/Quality"
 *
 * console.log(githubCheckQualityLanes("/repo"))
 * ```
 *
 * @param repoRoot - Repository root path used as every subprocess working directory.
 * @returns Ordered repo-quality lane specifications.
 * @category utilities
 * @since 0.0.0
 */
export const githubCheckQualityLanes = (repoRoot: string): ReadonlyArray<GithubCheckLaneSpec> => [
  exclusiveGithubCheckLane(
    githubCheckLane(
      "quality:build",
      "pre-push",
      "repo-quality",
      "heavy",
      ts2589QuarantineLane(ciLaneStep(repoRoot, "quality:build", "build"))
    )
  ),
  exclusiveGithubCheckLane(
    githubCheckLane("quality:lint", "pre-push", "repo-quality", "heavy", ciLaneStep(repoRoot, "quality:lint", "lint"))
  ),
  exclusiveGithubCheckLane(
    githubCheckLane(
      "quality:lint-policy",
      "pre-push",
      "repo-quality",
      "heavy",
      ciLaneStep(repoRoot, "quality:lint-policy", "lint-policy")
    )
  ),
  exclusiveGithubCheckLane(
    githubCheckLane(
      "quality:check",
      "pre-push",
      "repo-quality",
      "heavy",
      ts2589QuarantineLane(ciLaneStep(repoRoot, "quality:check", "check"))
    )
  ),
  githubCheckLane(
    "quality:jsdoc-ratchet",
    "pre-push",
    "repo-quality",
    "documentation",
    bunRunLane(repoRoot, "quality:jsdoc-ratchet", ["beep", "ci", "lane", "jsdoc-ratchet"])
  ),
  githubCheckLane(
    "quality:docgen",
    "pre-push",
    "repo-quality",
    "documentation",
    ciLaneStep(repoRoot, "quality:docgen", "docgen")
  ),
  githubCheckLane(
    "quality:doctest",
    "pre-push",
    "repo-quality",
    "test",
    ciLaneStep(repoRoot, "quality:doctest", "doctest")
  ),
  exclusiveGithubCheckLane(
    githubCheckLane(
      "quality:coverage",
      "pre-push",
      "repo-quality",
      "test",
      ciLaneStep(repoRoot, "quality:coverage", "coverage")
    )
  ),
  exclusiveGithubCheckLane(
    githubCheckLane(
      "quality:codegen",
      "pre-push",
      "repo-quality",
      "preflight",
      ciLaneStep(repoRoot, "quality:codegen", "codegen")
    )
  ),
  githubCheckLane(
    "quality:commitlint",
    "pre-push",
    "repo-quality",
    "preflight",
    ciLaneStep(repoRoot, "quality:commitlint", "commitlint")
  ),
  githubCheckLane(
    "quality:desktop-ipc",
    "pre-push",
    "repo-quality",
    "test",
    ciLaneStep(repoRoot, "quality:desktop-ipc", "desktop-ipc")
  ),
  githubCheckLane(
    "quality:test-unit",
    "pre-push",
    "repo-quality",
    "test",
    ciLaneStep(repoRoot, "quality:test-unit", "test-unit")
  ),
  exclusiveGithubCheckLane(
    githubCheckLane(
      "quality:test-integration",
      "pre-push",
      "repo-quality",
      "test",
      ciLaneStep(repoRoot, "quality:test-integration", "test-integration")
    )
  ),
  githubCheckLane(
    "quality:storybook",
    "pre-push",
    "repo-quality",
    "test",
    ciLaneStep(repoRoot, "quality:storybook", "storybook")
  ),
];

/**
 * Build the branch-only changeset-status preflight lane.
 *
 * **Details**
 *
 * Routes through the path-aware wrapper — `beep quality changeset-status`
 * with `--since origin/main` — so lab-only branches stay changeset-ceremony exempt
 * (lab-apps-lifecycle P2, ratified row 8). Declared for the pre-push tier; the
 * cheap tier re-homes it with {@link githubCheckLanePlan.githubCheckLaneInTier}.
 *
 * **Example** (Inspect the changeset preflight)
 *
 * ```ts
 * import { githubCheckChangesetStatusLane } from "@beep/repo-cli/test/Quality"
 *
 * console.log(githubCheckChangesetStatusLane("/repo").wave) // "preflight"
 * ```
 *
 * @param repoRoot - Repository root path used as the subprocess working directory.
 * @returns The changeset-status lane assigned to the preflight wave.
 * @category constructors
 * @since 0.0.0
 */
export const githubCheckChangesetStatusLane = (repoRoot: string): GithubCheckLaneSpec =>
  githubCheckLane(
    "quality:changeset-status",
    "pre-push",
    "repo-quality",
    "preflight",
    repoCliLane(repoRoot, "quality:changeset-status", ["changeset-status", "--since", "origin/main"])
  );

/**
 * Build the repo-sanity diagnostic lanes used by GitHub check collectors.
 *
 * **Details**
 *
 * `repo-sanity:config-typecheck` checks the root `tsconfig.configs.json`:
 * every `vitest.*.ts` plus the root config files (syncpack, commitlint), which
 * no package project reaches. `repo-sanity:goals-ops-typecheck` checks
 * `goals/tsconfig.ops.json`, every `goals/*` ops script, as a compiler gate
 * only: the project clears the Effect plugin because those scripts are frozen
 * evidence, not product code. `quality:cache-policy` is not here: the
 * cheap-gates tier owns it, and `yeet publish` and every full verify already
 * run that tier.
 *
 * **Example** (Inspect GitHub checks)
 *
 * ```ts
 * import { githubCheckRepoSanityLanes } from "@beep/repo-cli/test/Quality"
 *
 * console.log(githubCheckRepoSanityLanes("/repo"))
 * ```
 *
 * @param repoRoot - Repository root path used as every subprocess working directory.
 * @returns Ordered repo-sanity lane specifications.
 * @category utilities
 * @since 0.0.0
 */
export const githubCheckRepoSanityLanes = (repoRoot: string): ReadonlyArray<GithubCheckLaneSpec> => [
  githubCheckLane(
    "repo-sanity:changeset-graph",
    "pre-push",
    "repo-sanity",
    "preflight",
    repoCliLane(repoRoot, "repo-sanity:changeset-graph", ["changeset-graph"])
  ),
  tsconfigSyncLane(repoRoot, "pre-push"),
  githubCheckLane(
    "repo-sanity:fallow-boundaries-config",
    "pre-push",
    "repo-sanity",
    "preflight",
    rootTaskLane(repoRoot, "repo-sanity:fallow-boundaries-config", "fallow:boundaries:config-check")
  ),
  githubCheckLane(
    "repo-sanity:versions",
    "pre-push",
    "repo-sanity",
    "preflight",
    bunRunLane(repoRoot, "repo-sanity:versions", ["version-sync", "--skip-network"])
  ),
  githubCheckLane(
    "repo-sanity:syncpack",
    "pre-push",
    "repo-sanity",
    "preflight",
    bunxLane(repoRoot, "repo-sanity:syncpack", ["syncpack", "lint"])
  ),
  githubCheckLane(
    "repo-sanity:sherif",
    "pre-push",
    "repo-sanity",
    "preflight",
    bunxLane(repoRoot, "repo-sanity:sherif", ["sherif@1.10.0", "-r", "non-existent-packages"])
  ),
  githubCheckLane(
    "repo-sanity:config-typecheck",
    "pre-push",
    "repo-sanity",
    "preflight",
    bunRunLane(repoRoot, "repo-sanity:config-typecheck", ["check:configs"])
  ),
  githubCheckLane(
    "repo-sanity:goals-ops-typecheck",
    "pre-push",
    "repo-sanity",
    "preflight",
    bunxLane(repoRoot, "repo-sanity:goals-ops-typecheck", [
      "tsrs",
      "-p",
      "goals/tsconfig.ops.json",
      "--noEmit",
      "--pretty",
      "false",
    ])
  ),
  githubCheckLane(
    "repo-sanity:bun-audit",
    "pre-push",
    "repo-sanity",
    "preflight",
    repoCliLane(repoRoot, "repo-sanity:bun-audit", ["bun-audit"])
  ),
];

/**
 * Build the external pre-push diagnostic lanes.
 *
 * **Example** (Inspect GitHub checks)
 *
 * ```ts
 * import { githubCheckPrePushExternalLanes } from "@beep/repo-cli/test/Quality"
 *
 * console.log(githubCheckPrePushExternalLanes("/repo"))
 * ```
 *
 * @param repoRoot - Repository root path used as every subprocess working directory.
 * @returns Ordered pre-push lane specifications for secrets, security, SAST, and Nix.
 * @category utilities
 * @since 0.0.0
 */
export const githubCheckPrePushExternalLanes = (repoRoot: string): ReadonlyArray<GithubCheckLaneSpec> => [
  githubCheckLane(
    "quality:secrets",
    "pre-push",
    "diff-security",
    "preflight",
    ciLaneStep(repoRoot, "quality:secrets", "secrets")
  ),
  githubCheckLane(
    "quality:security",
    "pre-push",
    "diff-security",
    "preflight",
    ciLaneStep(repoRoot, "quality:security", "security")
  ),
  githubCheckLane(
    "quality:sast",
    "pre-push",
    "diff-security",
    "preflight",
    ciLaneStep(repoRoot, "quality:sast", "sast")
  ),
  githubCheckLane("quality:nix", "pre-push", "environment", "preflight", ciLaneStep(repoRoot, "quality:nix", "nix")),
];

/**
 * Lanes one local proof tier runs at once.
 *
 * **Details**
 *
 * Both widths come from the resolved concurrency plan (`Quality.plan.ts`):
 * the detected hardware profile's cheap-gate and pre-push lane widths, with
 * `BEEP_QUALITY_CHEAP_GATE_CONCURRENCY` still overriding the cheap tier
 * (a malformed value warns and clamps to one lane). The width changes neither
 * wave order nor which gates are required, and an `exclusive` lane runs
 * alone whatever the width.
 *
 * **Example** (Read the cheap tier's width)
 *
 * ```ts
 * import { githubCheckTierConcurrency, localQualityConcurrencyPlan } from "@beep/repo-cli/test/Quality"
 *
 * console.log(githubCheckTierConcurrency("cheap-gates", localQualityConcurrencyPlan()) >= 1) // true
 * ```
 *
 * @param tier - Local proof tier.
 * @param plan - Resolved concurrency plan (see `localQualityConcurrencyPlan`).
 * @returns Lane concurrency for one wave of that tier.
 * @category configuration
 * @since 0.0.0
 */
export const githubCheckTierConcurrency: {
  (tier: GithubCheckLaneTier, plan: QualityConcurrencyPlan): number;
  (plan: QualityConcurrencyPlan): (tier: GithubCheckLaneTier) => number;
} = dual(2, (tier: GithubCheckLaneTier, plan: QualityConcurrencyPlan): number =>
  GithubCheckLaneTier.match(tier, {
    "cheap-gates": () => plan.cheapGates,
    "pre-push": () => plan.prePushLanes,
  })
);

const fallowGithubCheckLaneId = (featureFamily: FallowQualityFeatureFamily): string => `fallow:${featureFamily}`;

/**
 * Build promoted Fallow lanes included in pre-push checks.
 *
 * **Details**
 *
 * These are the lanes whose Fallow feature is promoted to blocking. Dead-code
 * holds the zero regression baseline, health the committed complexity
 * baseline, and audit gates introduced complexity and duplication findings.
 * Audit and dead-code share the base-commit snapshot under the Fallow cache
 * root behind its own lock, so they run abreast, as in the cheap tier.
 *
 * **Example** (Inspect GitHub checks)
 *
 * ```ts
 * import { githubCheckFallowLanes } from "@beep/repo-cli/test/Quality"
 *
 * console.log(githubCheckFallowLanes("/repo"))
 * ```
 *
 * @param repoRoot - Repository root path used as every subprocess working directory.
 * @returns Ordered promoted Fallow lane specifications.
 * @category utilities
 * @since 0.0.0
 */
export const githubCheckFallowLanes = (repoRoot: string): ReadonlyArray<GithubCheckLaneSpec> => [
  githubCheckLane(
    "fallow:audit",
    "pre-push",
    "repo-quality",
    "preflight",
    rootTaskLane(repoRoot, "fallow:audit", "fallow:audit:check", PRE_PUSH_CI_LANE_PLAN.base)
  ),
  githubCheckLane(
    "fallow:dead-code",
    "pre-push",
    "repo-quality",
    "preflight",
    rootTaskLane(repoRoot, "fallow:dead-code", "fallow:dead-code:check", PRE_PUSH_CI_LANE_PLAN.base)
  ),
  githubCheckLane(
    "fallow:health",
    "pre-push",
    "repo-quality",
    "preflight",
    rootTaskLane(repoRoot, "fallow:health", "fallow:health:check", PRE_PUSH_CI_LANE_PLAN.base)
  ),
];

/**
 * Assemble the full-tier pre-push lane set in declaration order.
 *
 * **Details**
 *
 * The declaration order is the changeset-status lanes the caller passes (empty
 * on `main`), then repo-sanity, quality, promoted Fallow and the external
 * diagnostic lanes. The plan and the gate-order fixtures share this one
 * spelling; execution order comes from the gate-order seed. The
 * changeset-status lanes depend on the current branch, so they are appended at
 * runtime and are absent from the static GitHub check mode list; hosted Repo
 * Sanity runs the same check, and the two must stay in parity.
 *
 * A locally replayed hosted lane runs the pull-request shape: affected against
 * the `origin/main` the collector already refreshed, as `check.yml` passes its
 * matrix jobs. The environment stays local on purpose, so the command is
 * identical but `CI=true`, blank pull-request secrets and cache flags belong to
 * the later `--ci-parity` tier.
 *
 * **Example** (Count the non-main pre-push lanes)
 *
 * ```ts
 * import { githubCheckChangesetStatusLane, githubCheckPrePushLanes } from "@beep/repo-cli/test/Quality"
 *
 * console.log(githubCheckPrePushLanes("/repo", [githubCheckChangesetStatusLane("/repo")]).length) // 32
 * ```
 *
 * @param repoRoot - Repository root path used as every subprocess working directory.
 * @param changesetStatusLanes - Changeset-status lanes for the branch; empty on `main`.
 * @returns The pre-push lane specifications in declaration order.
 * @category utilities
 * @since 0.0.0
 */
export const githubCheckPrePushLanes: {
  (changesetStatusLanes: ReadonlyArray<GithubCheckLaneSpec>): (repoRoot: string) => ReadonlyArray<GithubCheckLaneSpec>;
  (repoRoot: string, changesetStatusLanes: ReadonlyArray<GithubCheckLaneSpec>): ReadonlyArray<GithubCheckLaneSpec>;
} = dual(
  2,
  (repoRoot: string, changesetStatusLanes: ReadonlyArray<GithubCheckLaneSpec>): ReadonlyArray<GithubCheckLaneSpec> => [
    ...changesetStatusLanes,
    ...githubCheckRepoSanityLanes(repoRoot),
    ...githubCheckQualityLanes(repoRoot),
    ...githubCheckFallowLanes(repoRoot),
    ...githubCheckPrePushExternalLanes(repoRoot),
  ]
);

/**
 * Build the deterministic cheap-gate tier that precedes local full proofs.
 *
 * **Details**
 *
 * Every lane belongs to the same preflight wave so the caller can collect all
 * failures without scheduling any heavyweight build, lint, check, test, or
 * docgen lane. Lanes that repeat a lint-policy step or a pre-push lane carry
 * that step's id, so one command has one name across tiers (TTC ruling 28).
 * The committed-inventory comparison remains a distinct CLI aggregate; the
 * hosted JSDoc dispatcher generates a fresh Turbo inventory before comparison.
 * `quality:jsdoc-ratchet:regenerated` is the tier's only JSDoc ratchet: it runs
 * the cached root task chain (`//#jsdoc:inventory:check`, then
 * `//#jsdoc:ratchet:check`), and the pre-push `quality:jsdoc-ratchet` lane
 * restores the same inventory output by content hash, so a full verify scans
 * once.
 *
 * **Example** (Inspect cheap gates)
 *
 * ```ts
 * import { githubCheckCheapGateLanes } from "@beep/repo-cli/test/Quality"
 * import * as A from "effect/Array"
 *
 * console.log(A.every(githubCheckCheapGateLanes("/repo"), (lane) => lane.wave === "preflight"))
 * ```
 *
 * @param repoRoot - Repository root used as every subprocess working directory.
 * @returns Ordered cheap-gate lane specifications.
 * @category utilities
 * @since 0.0.0
 */
export const githubCheckCheapGateLanes = (repoRoot: string): ReadonlyArray<GithubCheckLaneSpec> => [
  githubCheckLane(
    "lint:model-first",
    "cheap-gates",
    "repo-quality",
    "preflight",
    bunRunLane(repoRoot, "lint:model-first", ["beep", "lint", "model-first"])
  ),
  githubCheckLane(
    "version-sync:check-runtime",
    "cheap-gates",
    "repo-sanity",
    "preflight",
    bunRunLane(repoRoot, "version-sync:check-runtime", ["beep", "version-sync", "--check-runtime"])
  ),
  githubCheckLane(
    "quality:cache-policy",
    "cheap-gates",
    "repo-quality",
    "preflight",
    repoCliLane(repoRoot, "quality:cache-policy", ["cache-policy"])
  ),
  githubCheckLane(
    "goals:index-check",
    "cheap-gates",
    "repo-sanity",
    "preflight",
    rootTaskLane(repoRoot, "goals:index-check", "goals:index-check")
  ),
  githubCheckLane(
    "explore:atlas-check",
    "cheap-gates",
    "repo-sanity",
    "preflight",
    bunRunLane(repoRoot, "explore:atlas-check", ["beep", "explore", "atlas", "--check"])
  ),
  githubCheckLane(
    "observability:catalog-check",
    "cheap-gates",
    "repo-quality",
    "preflight",
    bunRunLane(repoRoot, "observability:catalog-check", ["beep", "observability", "catalog", "--check"])
  ),
  githubCheckLane(
    "quality:catalog-usage",
    "cheap-gates",
    "repo-sanity",
    "preflight",
    repoCliLane(repoRoot, "quality:catalog-usage", ["catalog-usage"])
  ),
  tsconfigSyncLane(repoRoot, "cheap-gates"),
  githubCheckLane(
    "lint:effect-imports",
    "cheap-gates",
    "repo-quality",
    "preflight",
    rootTaskLane(repoRoot, "lint:effect-imports", "lint:effect-imports")
  ),
  githubCheckLane(
    "lint:effect-imports-markdown",
    "cheap-gates",
    "repo-quality",
    "preflight",
    rootTaskLane(repoRoot, "lint:effect-imports-markdown", "lint:effect-imports-markdown")
  ),
  githubCheckLane(
    "lint:markdown-fences",
    "cheap-gates",
    "repo-quality",
    "preflight",
    rootTaskLane(repoRoot, "lint:markdown-fences", "lint:markdown-fences")
  ),
  githubCheckLane(
    "lint:retired-effect-paths",
    "cheap-gates",
    "repo-quality",
    "preflight",
    rootTaskLane(repoRoot, "lint:retired-effect-paths", "lint:retired-effect-paths")
  ),
  githubCheckLane(
    "lint:entity-kit-freeze",
    "cheap-gates",
    "repo-quality",
    "preflight",
    rootTaskLane(repoRoot, "lint:entity-kit-freeze", "lint:entity-kit-freeze")
  ),
  githubCheckLane(
    "lint:retired-iri-authorities",
    "cheap-gates",
    "repo-quality",
    "preflight",
    rootTaskLane(repoRoot, "lint:retired-iri-authorities", "lint:retired-iri-authorities")
  ),
  githubCheckLane(
    "lint:private-home-paths",
    "cheap-gates",
    "repo-quality",
    "preflight",
    rootTaskLane(repoRoot, "lint:private-home-paths", "lint:private-home-paths")
  ),
  githubCheckLane(
    "lint:tracked-shell-allowlist",
    "cheap-gates",
    "repo-quality",
    "preflight",
    rootTaskLane(repoRoot, "lint:tracked-shell-allowlist", "lint:tracked-shell-allowlist")
  ),
  githubCheckLane(
    "lint:no-tracked-python",
    "cheap-gates",
    "repo-quality",
    "preflight",
    rootTaskLane(repoRoot, "lint:no-tracked-python", "lint:no-tracked-python")
  ),
  githubCheckLane(
    "lint:schema-tag-idioms",
    "cheap-gates",
    "repo-quality",
    "preflight",
    rootTaskLane(repoRoot, "lint:schema-tag-idioms", "lint:schema-tag-idioms")
  ),
  githubCheckLane(
    "lint:holds",
    "cheap-gates",
    "repo-quality",
    "preflight",
    rootTaskLane(repoRoot, "lint:holds", "lint:holds")
  ),
  githubCheckLane(
    "lint:schema-first",
    "cheap-gates",
    "repo-quality",
    "preflight",
    rootTaskLane(repoRoot, "lint:schema-first", "lint:schema-first")
  ),
  githubCheckLane(
    "lint:effect-vitest",
    "cheap-gates",
    "repo-quality",
    "preflight",
    rootTaskLane(repoRoot, "lint:effect-vitest", "lint:effect-vitest")
  ),
  githubCheckLane(
    "lint:allowlist",
    "cheap-gates",
    "repo-sanity",
    "preflight",
    rootTaskLane(repoRoot, "lint:allowlist", "lint:allowlist")
  ),
  githubCheckLane(
    "goals:doctor",
    "cheap-gates",
    "repo-sanity",
    "preflight",
    rootTaskLane(repoRoot, "goals:doctor", "goals:doctor")
  ),
  githubCheckLane(
    "lint:schema-catalog",
    "cheap-gates",
    "repo-sanity",
    "heavy",
    rootTaskLane(repoRoot, "lint:schema-catalog", "lint:schema-catalog")
  ),
  githubCheckLane(
    "lint:oxlint",
    "cheap-gates",
    "repo-quality",
    "preflight",
    bunRunLane(repoRoot, "lint:oxlint", ["lint:oxlint"])
  ),
  githubCheckLane(
    "lint:comment-law",
    "cheap-gates",
    "repo-quality",
    "preflight",
    rootTaskLane(repoRoot, "lint:comment-law", "lint:comment-law", PRE_PUSH_CI_LANE_PLAN.base)
  ),
  githubCheckLane(
    "quality:jsdoc-ratchet:regenerated",
    "cheap-gates",
    "repo-quality",
    "preflight",
    rootTaskLane(repoRoot, "quality:jsdoc-ratchet:regenerated", "jsdoc:ratchet:check")
  ),
  ...A.map(githubCheckFallowLanes(repoRoot), githubCheckLaneInTier("cheap-gates")),
];

const isBlockingFallowMatrixRow = (row: GithubChecksFallowFeatureMatrixRow): boolean =>
  row.promotionStatus === "candidate-blocking" || row.promotionStatus === "blocking" || row.ciMode === "blocking-check";

/**
 * Derive the GitHub check lane ids required by currently promoted Fallow matrix rows.
 *
 * **Example** (Inspect GitHub checks)
 *
 * ```ts
 * import { GithubChecksFallowFeatureMatrix, promotedFallowGithubCheckLaneIdsForTesting } from "@beep/repo-cli/test/Quality"
 *
 * const matrix = GithubChecksFallowFeatureMatrix.make({ features: [] })
 * console.log(promotedFallowGithubCheckLaneIdsForTesting(matrix))
 * ```
 *
 * @param matrix - Minimal Fallow feature matrix.
 * @returns Sorted lane ids for feature families marked as blocking.
 * @category testing
 * @since 0.0.0
 */
export const promotedFallowGithubCheckLaneIdsForTesting = (
  matrix: GithubChecksFallowFeatureMatrix
): ReadonlyArray<string> =>
  pipe(
    matrix.features,
    A.filter(isBlockingFallowMatrixRow),
    A.map((row) => fallowGithubCheckLaneId(row.featureFamily)),
    A.dedupe,
    A.sort(Order.String)
  );

/**
 * Return the static GitHub check collector lanes for a mode.
 *
 * **Example** (Inspect GitHub checks)
 *
 * ```ts
 * import { githubCheckLanesForModeForTesting } from "@beep/repo-cli/test/Quality"
 *
 * console.log(githubCheckLanesForModeForTesting("/repo", "pre-push").map((lane) => lane.id))
 * ```
 *
 * @param repoRoot - Repository root used for subprocess working directories.
 * @param mode - GitHub check mode.
 * @returns Static lane specs owned by the mode.
 * @category testing
 * @since 0.0.0
 */
export const githubCheckLanesForModeForTesting: {
  (repoRoot: string, mode: GithubCheckMode): ReadonlyArray<GithubCheckLaneSpec>;
  (mode: GithubCheckMode): (repoRoot: string) => ReadonlyArray<GithubCheckLaneSpec>;
} = dual(2, (repoRoot: string, mode: GithubCheckMode): ReadonlyArray<GithubCheckLaneSpec> => {
  const externalLanes = githubCheckPrePushExternalLanes(repoRoot);
  const externalLane = (id: string): ReadonlyArray<GithubCheckLaneSpec> =>
    pipe(
      externalLanes,
      A.findFirst((lane) => lane.id === id),
      O.match({
        onNone: A.empty<GithubCheckLaneSpec>,
        onSome: A.of,
      })
    );

  return pipe(
    Match.value(mode),
    Match.when("cheap-gates", () => githubCheckCheapGateLanes(repoRoot)),
    Match.when("quality", () => [...githubCheckQualityLanes(repoRoot), ...githubCheckRepoSanityLanes(repoRoot)]),
    Match.when("repo-sanity", () => githubCheckRepoSanityLanes(repoRoot)),
    Match.when("secrets", () => externalLane("quality:secrets")),
    Match.when("security", () => externalLane("quality:security")),
    Match.when("sast", () => externalLane("quality:sast")),
    Match.when("nix", () => externalLane("quality:nix")),
    Match.when("pre-push", () => [
      ...githubCheckQualityLanes(repoRoot),
      ...githubCheckFallowLanes(repoRoot),
      ...githubCheckRepoSanityLanes(repoRoot),
      ...githubCheckPrePushExternalLanes(repoRoot),
    ]),
    Match.when("review-fix", A.empty<GithubCheckLaneSpec>),
    Match.exhaustive
  );
});

/**
 * Compare promoted Fallow matrix rows against static GitHub check lanes.
 *
 * **Example** (Inspect GitHub checks)
 *
 * ```ts
 * import { GithubChecksFallowFeatureMatrix, githubCheckPromotedFallowLaneDiagnosticsForTesting } from "@beep/repo-cli/test/Quality"
 *
 * const matrix = GithubChecksFallowFeatureMatrix.make({ features: [] })
 * console.log(githubCheckPromotedFallowLaneDiagnosticsForTesting("/repo", "pre-push", matrix))
 * ```
 *
 * @param repoRoot - Repository root used for lane construction.
 * @param mode - GitHub check mode to inspect.
 * @param matrix - Minimal Fallow feature matrix.
 * @returns Diagnostics explaining missing or premature Fallow pre-push lanes.
 * @category testing
 * @since 0.0.0
 */
export const githubCheckPromotedFallowLaneDiagnosticsForTesting: {
  (repoRoot: string, mode: GithubCheckMode, matrix: GithubChecksFallowFeatureMatrix): ReadonlyArray<string>;
  (mode: GithubCheckMode, matrix: GithubChecksFallowFeatureMatrix): (repoRoot: string) => ReadonlyArray<string>;
} = dual(
  3,
  (repoRoot: string, mode: GithubCheckMode, matrix: GithubChecksFallowFeatureMatrix): ReadonlyArray<string> => {
    const promotedLaneIds = promotedFallowGithubCheckLaneIdsForTesting(matrix);
    const actualLaneIds = pipe(
      githubCheckLanesForModeForTesting(repoRoot, mode),
      A.map((lane) => lane.id),
      A.dedupe,
      A.sort(Order.String)
    );
    const actualFallowLaneIds = A.filter(actualLaneIds, Str.startsWith("fallow:"));
    const missingPromotedLaneIds = A.filter(promotedLaneIds, (laneId) => !A.contains(actualLaneIds, laneId));
    const unpromotedLaneIds = A.filter(actualFallowLaneIds, (laneId) => !A.contains(promotedLaneIds, laneId));

    return [
      ...A.map(missingPromotedLaneIds, (laneId) => `missing promoted Fallow GitHub check lane ${laneId}`),
      ...A.map(unpromotedLaneIds, (laneId) => `unpromoted Fallow GitHub check lane is wired: ${laneId}`),
    ];
  }
);

/**
 * Build the repo-quality diagnostic lanes used by GitHub check collectors.
 *
 * **Example** (Inspect GitHub checks)
 *
 * ```ts
 * import { githubCheckQualityLanesForTesting } from "@beep/repo-cli/test/Quality"
 *
 * console.log(githubCheckQualityLanesForTesting("/repo"))
 * ```
 *
 * @param repoRoot - Repository root path used as every subprocess working directory.
 * @returns Ordered repo-quality lane specifications.
 * @category testing
 * @since 0.0.0
 */
export const githubCheckQualityLanesForTesting = githubCheckQualityLanes;

/**
 * Build the repo-sanity diagnostic lanes used by GitHub check collectors.
 *
 * **Example** (Inspect GitHub checks)
 *
 * ```ts
 * import { githubCheckRepoSanityLanesForTesting } from "@beep/repo-cli/test/Quality"
 *
 * console.log(githubCheckRepoSanityLanesForTesting("/repo"))
 * ```
 *
 * @param repoRoot - Repository root path used as every subprocess working directory.
 * @returns Ordered repo-sanity lane specifications.
 * @category testing
 * @since 0.0.0
 */
export const githubCheckRepoSanityLanesForTesting = githubCheckRepoSanityLanes;

/**
 * Build the external pre-push diagnostic lanes used by GitHub check collectors.
 *
 * **Example** (Inspect GitHub checks)
 *
 * ```ts
 * import { githubCheckPrePushExternalLanesForTesting } from "@beep/repo-cli/test/Quality"
 *
 * console.log(githubCheckPrePushExternalLanesForTesting("/repo"))
 * ```
 *
 * @param repoRoot - Repository root path used as every subprocess working directory.
 * @returns Ordered pre-push lane specifications for secrets, security, SAST, and Nix.
 * @category testing
 * @since 0.0.0
 */
export const githubCheckPrePushExternalLanesForTesting = githubCheckPrePushExternalLanes;
