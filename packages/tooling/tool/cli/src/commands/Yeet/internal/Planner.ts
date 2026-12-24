/**
 * Yeet v1 repository run planner.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { dual, pipe } from "effect/Function";
import * as Match from "effect/Match";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { ComputeProfile } from "../../../internal/repo-run/ComputeProfile.schemas.ts";
import { YeetProofTier } from "../../../internal/repo-run/QualityScheduler.schemas.ts";
import {
  byRepoPlanStepAscending,
  enforceConservativeResume,
  phaseOrderValue,
  RepoPlanStep,
  RepoPlanWave,
  RepoRunPlan,
  TurboPlanSnapshot,
} from "../../../internal/repo-run/RepoRun.models.ts";
import { repoProofStepDefinition } from "../../../internal/repo-run/RepoRun.proofs.ts";
import { HEAVY_ADMISSION_LABEL } from "../../Ci/HeavyAdmission.ts";
import {
  githubCheckChangesetStatusLane,
  githubCheckCheapGateLanes,
  githubCheckLanePlan,
  githubCheckPrePushLanes,
} from "../../Quality/internal/GithubChecks.ts";
import { HEAD_INSTALL_PREFLIGHT_STEP_ID } from "./HeadInstallPreflight.ts";
import { GIT_PUSH_STEP_ID, YeetPullRequestOpenMode, YeetRunMode } from "./Planner.schemas.ts";
import { DEFAULT_GATE_ORDER_SEED, orderWaveLanes } from "./WaveOrder.ts";
import type { RepoRunContext, TurboPlanTask } from "../../../internal/repo-run/RepoRun.models.ts";
import type { GithubCheckLaneSpec } from "../../Quality/Quality.schemas.ts";

export { YeetProofTier } from "../../../internal/repo-run/QualityScheduler.schemas.ts";

const $I = $RepoCliId.create("commands/Yeet/internal/Planner");

/**
 * Stable step id for the merged-tree CI parity battery.
 *
 * @category configuration
 */
export const CI_PARITY_STEP_ID = "full:02-ci-parity" as const;

/**
 * Turbo tasks used by the Yeet feedback phase.
 *
 * @category configuration
 * @since 0.0.0
 */
export const YEET_FEEDBACK_TASKS = ["build", "check", "lint", "test"] as const;

type YeetFeedbackTask = (typeof YEET_FEEDBACK_TASKS)[number];

/**
 * **Example** (Plan a Yeet run)
 *
 * ```ts
 * import { YeetRunPlanModeOptions } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(
 *   YeetRunPlanModeOptions.make({
 *     amend: false,
 *     mode: "verify",
 *     monitor: false,
 *     noEdit: false,
 *     pushOnly: false,
 *     tier: "full"
 *   }).mode
 * )
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class YeetRunPlanModeOptions extends S.Opaque<YeetRunPlanModeOptions, { readonly brand: unique symbol }>()(
  S.Struct({
    amend: S.Boolean,
    collectAll: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultKey(Effect.succeed(false))
    ),
    ciParity: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultKey(Effect.succeed(false))
    ),
    mode: YeetRunMode,
    monitor: S.Boolean,
    noEdit: S.Boolean,
    noMonitor: S.Boolean.pipe(
      S.annotateKey({ description: "Plan the pull request tail without a readiness monitor." }),
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultKey(Effect.succeed(false))
    ),
    openAs: YeetPullRequestOpenMode.pipe(
      S.withConstructorDefault(Effect.succeed("ready" as const)),
      S.withDecodingDefaultKey(Effect.succeed("ready" as const))
    ),
    pushOnly: S.Boolean,
    reuseVerified: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultKey(Effect.succeed(false))
    ),
    remote: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultKey(Effect.succeed(false))
    ),
    proveFirst: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultKey(Effect.succeed(false))
    ),
    tier: YeetProofTier,
    pr: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultKey(Effect.succeed(false))
    ),
    forceTurbo: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultKey(Effect.succeed(false))
    ),
    hostedProof: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.withDecodingDefaultKey(Effect.succeed(false))
    ),
  }).pipe(
    $I.annoteSchema("YeetRunPlanModeOptions", {
      description: "Options for building a Yeet run plan in a specific mode.",
    })
  )
) {}

const YEET_TURBO_CONCURRENCY = "3" as const;

const sharedFeedbackTurboArgs = [
  `--concurrency=${YEET_TURBO_CONCURRENCY}`,
  "--continue=dependencies-successful",
  "--summarize",
  "--ui=stream",
] as const;

const bunRunStep = (
  context: RepoRunContext,
  id: string,
  label: string,
  phase: RepoPlanStep["phase"],
  script: string,
  args: ReadonlyArray<string>,
  mutability: RepoPlanStep["mutability"],
  scope: RepoPlanStep["scope"],
  task: O.Option<string> = O.none()
): RepoPlanStep =>
  enforceConservativeResume(
    RepoPlanStep.make({
      id,
      label,
      phase,
      command: "bun",
      args: ["run", script, ...args],
      cwd: context.repoRoot,
      scope,
      mutability,
      resume: "never",
      ...(O.isSome(task) ? { task: task.value } : {}),
    })
  );

const gitStep = (
  context: RepoRunContext,
  id: string,
  label: string,
  phase: RepoPlanStep["phase"],
  args: ReadonlyArray<string>,
  env: O.Option<Record<string, string | undefined>> = O.none()
): RepoPlanStep =>
  // KEEP funnel: `gitStep` builds the KEEP (D-18) commit and push steps below; each step records its reason.
  // biome-ignore lint/plugin/no-hand-rolled-git-gh-spawn: KEEP funnel, reason above
  RepoPlanStep.make({
    id,
    label,
    phase,
    command: "git",
    args: [...args],
    cwd: context.repoRoot,
    scope: "git",
    mutability: "publish",
    resume: "never",
    ...(O.isSome(env) ? { env: env.value } : {}),
  });

/**
 * Create an empty Turbo metadata snapshot.
 *
 * **Example** (Plan a Yeet run)
 *
 * ```ts
 * import { emptyTurboPlanSnapshot } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(emptyTurboPlanSnapshot([]).graphHealthStatus)
 * ```
 *
 * @param warnings - Optional graph-health warnings.
 * @returns Empty Turbo snapshot with graph health status.
 * @category constructors
 * @since 0.0.0
 */
export const emptyTurboPlanSnapshot = (warnings: ReadonlyArray<string>): TurboPlanSnapshot =>
  TurboPlanSnapshot.make({
    graphHealthStatus: A.isReadonlyArrayEmpty(warnings) ? "ok" : "warning",
    graphHealthWarnings: [...warnings],
    tasks: [],
  });

// Deterministic auto-fixers run sequentially (runPhase concurrency:1). Code
// rewriters run first, then config generation, then the git-ignored local
// projections (`goals/INDEX.md`, `explorations/ATLAS.md` plus the generated
// README status regions). Those projections are regenerated here so their
// cheap gates prove current bytes instead of a stale copy left behind by a
// pull; hosted lanes never carry the ignored files, so only local proofs were
// going red on them. The collected cheap tier runs before formatting, docgen,
// or affected feedback can consume heavyweight work. terse-effect applies only
// safe rewrites here; its manual candidates stay advisory during verification.
// Schema-first remains excluded from repair.
const repairSteps = (context: RepoRunContext): ReadonlyArray<RepoPlanStep> => [
  bunRunStep(
    context,
    "prepare:01-effect-imports",
    "prepare:laws:effect-imports",
    "prepare",
    "beep",
    ["laws", "effect-imports", "--write"],
    "write",
    "repo"
  ),
  bunRunStep(
    context,
    "prepare:02-terse-effect",
    "prepare:laws:terse-effect",
    "prepare",
    "beep",
    ["laws", "terse-effect", "--write"],
    "write",
    "repo"
  ),
  bunRunStep(context, "prepare:03-config-sync", "prepare:config-sync", "prepare", "config-sync", [], "write", "repo"),
  bunRunStep(
    context,
    "prepare:04-goals-index",
    "prepare:goals:index",
    "prepare",
    "beep",
    ["goals", "index", "--write"],
    "write",
    "repo"
  ),
  bunRunStep(
    context,
    "prepare:05-explore-atlas",
    "prepare:explore:atlas",
    "prepare",
    "beep",
    ["explore", "atlas", "--write"],
    "write",
    "repo"
  ),
];

const packageNameForFeedbackTask =
  (feedbackTask: string) =>
  (task: TurboPlanTask): O.Option<string> =>
    pipe(
      O.fromUndefinedOr(task.packageName),
      O.filter((packageName) => task.task === feedbackTask && packageName !== "//")
    );

const feedbackFilterArgs = (context: RepoRunContext, feedbackTask: YeetFeedbackTask): ReadonlyArray<string> =>
  pipe(
    context.turbo.tasks,
    A.map(packageNameForFeedbackTask(feedbackTask)),
    A.getSomes,
    A.dedupe,
    A.sort(Order.String),
    A.map((packageName) => `--filter=${packageName}`)
  );

const feedbackRunArgs = (feedbackTask: YeetFeedbackTask, filters: ReadonlyArray<string>): ReadonlyArray<string> =>
  // Repair feedback stays on the unit lane; verify/publish use only the full pre-push proof.
  feedbackTask === "test"
    ? ["--unit", ...filters, ...sharedFeedbackTurboArgs]
    : [...filters, ...sharedFeedbackTurboArgs];

const feedbackStep = (
  context: RepoRunContext,
  id: string,
  label: string,
  script: string,
  task: YeetFeedbackTask
): O.Option<RepoPlanStep> => {
  const filters = feedbackFilterArgs(context, task);
  if (A.isReadonlyArrayEmpty(filters)) {
    return O.none();
  }

  return O.some(
    bunRunStep(
      context,
      id,
      label,
      "feedback",
      script,
      ["--", ...feedbackRunArgs(task, filters)],
      "readonly",
      "repo",
      O.some(task)
    )
  );
};

const feedbackSteps = (context: RepoRunContext): ReadonlyArray<RepoPlanStep> =>
  A.getSomes([
    O.some(
      bunRunStep(
        context,
        "feedback:00-heavy:01-lint-fix",
        "feedback:lint:fix",
        "feedback",
        "lint:fix",
        [],
        "write",
        "repo"
      )
    ),
    O.some(
      bunRunStep(context, "feedback:00-heavy:02-docgen", "feedback:docgen", "feedback", "docgen", [], "write", "repo")
    ),
    feedbackStep(context, "feedback:01-build", "feedback:build", "build", "build"),
    feedbackStep(context, "feedback:02-check", "feedback:check", "check", "check"),
    feedbackStep(context, "feedback:03-lint", "feedback:lint", "lint", "lint"),
    feedbackStep(context, "feedback:04-test", "feedback:test", "test", "test"),
  ]);

const fallowAdvisoryFeedbackStep = (context: RepoRunContext): RepoPlanStep =>
  bunRunStep(
    context,
    "advisory:01-fallow-feedback",
    "fallow-advisory-feedback",
    "feedback",
    "beep",
    [
      "yeet",
      "fallow-feedback",
      "--from",
      ".beep/fallow",
      "--emit",
      ".beep/yeet/fallow-quality-issues.json",
      "--advisory",
    ],
    "write",
    "repo"
  );

const proofDefinitionForTier = (tier: YeetProofTier) =>
  YeetProofTier.match(tier, {
    full: () => repoProofStepDefinition("pre-push"),
    "cheap-gates": () => repoProofStepDefinition("cheap-gates"),
    "review-fix": () => repoProofStepDefinition("review-fix"),
  });

const proofArgsForTier = (
  context: RepoRunContext,
  tier: YeetProofTier,
  collectAll: boolean,
  args: ReadonlyArray<string>
): ReadonlyArray<string> =>
  YeetProofTier.match(tier, {
    full: () => [...args, ...(collectAll ? ["--collect-all"] : [])],
    "cheap-gates": () => args,
    "review-fix": () => [...args, "--base", context.base, "--head", context.head],
  });

const changesetStatusLanesForProof = (context: RepoRunContext): ReadonlyArray<GithubCheckLaneSpec> =>
  context.branch === "main" ? [] : [githubCheckChangesetStatusLane(context.repoRoot)];

const proofLanesForTier = (context: RepoRunContext, tier: YeetProofTier): ReadonlyArray<GithubCheckLaneSpec> =>
  YeetProofTier.match(tier, {
    full: () => githubCheckPrePushLanes(context.repoRoot, changesetStatusLanesForProof(context)),
    "cheap-gates": () => [...changesetStatusLanesForProof(context), ...githubCheckCheapGateLanes(context.repoRoot)],
    "review-fix": A.empty<GithubCheckLaneSpec>,
  });

const proofBaseForLanes = (context: RepoRunContext): string =>
  context.base === "origin/main" && context.baseSha !== undefined ? context.baseSha : context.base;

const proofStep = (context: RepoRunContext, tier: YeetProofTier, collectAll: boolean): RepoPlanStep => {
  const proof = proofDefinitionForTier(tier);
  const proofArgs = proofArgsForTier(context, tier, collectAll, proof.args);
  const step = bunRunStep(context, proof.id, proof.label, "full", "beep", proofArgs, "readonly", "repo");
  const lanes = proofLanesForTier(context, tier);
  const orderedLanes = tier === "full" ? orderWaveLanes(DEFAULT_GATE_ORDER_SEED, lanes) : lanes;
  return RepoPlanStep.make({
    ...step,
    env: {
      ...(step.env ?? {}),
      // biome-ignore lint/suspicious/noUndeclaredEnvVars: Declared in turbo.json global.passThroughEnv, which Biome cannot read. Owner: @beep/repo-cli. Exit: Biome reads turbo global.* declarations, or the name joins allowedEnvVars (#1855).
      BEEP_YEET_LANE_PROOF_MODE: Bun.env.BEEP_YEET_LANE_PROOF_MODE ?? "active",
      // The pinned SHA, so every tier of the run identifies lanes against one
      // base and the batteries skip their own `origin/main` refetch. Lanes
      // read `origin/main` by name, so any other base stays a ref.
      BEEP_YEET_PROOF_BASE: proofBaseForLanes(context),
    },
    waves: A.map(
      tier === "full"
        ? githubCheckLanePlan.githubCheckOrderedLaneWaves(orderedLanes)
        : githubCheckLanePlan.githubCheckLaneWaves(orderedLanes),
      (wave) => RepoPlanWave.make({ id: wave.wave, laneIds: A.map(wave.lanes, (lane) => lane.id) })
    ),
  });
};

const fullProofSteps = (context: RepoRunContext, collectAll: boolean): ReadonlyArray<RepoPlanStep> => [
  proofStep(context, "cheap-gates", true),
  proofStep(context, "full", collectAll),
];

/**
 * Environment the CI parity battery runs under: the hosted pull-request
 * posture, with credentials blanked and the remote Turbo cache off.
 *
 * **Details**
 *
 * These keys are also the posture half of a proof step's environment
 * identity, so a lane proven under another posture is never reused for the
 * parity battery.
 *
 * **Example** (Read the parity posture)
 *
 * ```ts
 * import { CI_PARITY_POSTURE_ENV } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(CI_PARITY_POSTURE_ENV.CI) // "true"
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const CI_PARITY_POSTURE_ENV: Readonly<Record<string, string | undefined>> = {
  AUTH_SECRET: undefined,
  BEEP_TEST_DATABASE_DRIVER: undefined,
  BEEP_TEST_DATABASE_URL: undefined,
  BETTER_AUTH_SECRET: undefined,
  BETTER_AUTH_URL: undefined,
  CI: "true",
  DATABASE_URL: undefined,
  DATABASE_URL_UNPOOLED: undefined,
  EMAIL_RESEND_API_KEY: undefined,
  GITHUB_ACTIONS: "true",
  LIVEBLOCKS_SECRET_KEY: undefined,
  SECURITY_TRUSTED_ORIGINS: undefined,
  TURBO_API: undefined,
  TURBO_CACHE: "local:rw",
  TURBO_LOG_ORDER: "stream",
  TURBO_TEAM: undefined,
  TURBO_TOKEN: undefined,
};

const ciParityStep = (context: RepoRunContext): RepoPlanStep =>
  RepoPlanStep.make({
    id: CI_PARITY_STEP_ID,
    label: "full:ci-parity",
    phase: "full",
    command: "bun",
    args: ["run", "beep", "ci", "local", "--affected", "--base", context.base],
    cwd: context.repoRoot,
    scope: "repo",
    mutability: "readonly",
    resume: "never",
    verification: "installed-merge-preview-pr-posture",
    env: { ...CI_PARITY_POSTURE_ENV },
  });

const repairCheapGateStep = (context: RepoRunContext): RepoPlanStep => {
  const step = proofStep(context, "cheap-gates", true);
  return RepoPlanStep.make({
    ...step,
    id: "feedback:00-cheap-gates",
    label: "feedback:cheap-gates",
    phase: "feedback",
  });
};

// KEEP (D-18): the commit runs the repo's commit hooks, whose output streams live as a recorded lane step and can outlast the kit's 30 s default.
const commitStep = (
  context: RepoRunContext,
  message: O.Option<string>,
  options: YeetRunPlanModeOptions
): RepoPlanStep =>
  gitStep(
    context,
    "commit:01-git-commit",
    options.amend ? "commit:git:commit:amend" : "commit:git:commit",
    "commit",
    options.amend
      ? options.noEdit
        ? ["commit", "--amend", "--no-edit"]
        : ["commit", "--amend", "-m", O.getOrElse(message, () => "<required-conventional-commit-message>")]
      : ["commit", "-m", O.getOrElse(message, () => "<required-conventional-commit-message>")]
  );

const publishPushRefspec = (): string => {
  // Machine-local dead-owner recovery uses this narrow override to update the
  // original PR branch from a detached fixer worktree.
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: Declared in turbo.json global.passThroughEnv, which Biome cannot read. Owner: @beep/repo-cli. Exit: Biome reads turbo global.* declarations, or the name joins allowedEnvVars (#1855).
  const configured = Bun.env.BEEP_YEET_PUSH_REFSPEC;
  return configured !== undefined && Str.startsWith("HEAD:refs/heads/")(configured) ? configured : "HEAD";
};

// The prove-first push carries the proof-reuse marker it always carried, so its
// plan stays byte-identical to the pre-push-first default; the push-first path
// has no full proof to reuse and pushes without it.
// KEEP (D-18): the pre-push hook reads a per-step env (`BEEP_YEET_REUSE_PRE_PUSH_PROOF`), and the kit has no per-call env.
const pushStep = (context: RepoRunContext, reuseProof: boolean): RepoPlanStep =>
  gitStep(
    context,
    GIT_PUSH_STEP_ID,
    "publish:git:push",
    "publish",
    ["push", "-u", "origin", publishPushRefspec()],
    reuseProof ? O.some({ BEEP_YEET_REUSE_PRE_PUSH_PROOF: "1" }) : O.none()
  );

const headInstallPreflightStep = (context: RepoRunContext, phase: RepoPlanStep["phase"]): RepoPlanStep =>
  RepoPlanStep.make({
    id: HEAD_INSTALL_PREFLIGHT_STEP_ID,
    label: "publish:head-install-preflight",
    phase,
    command: "bun",
    args: ["install", "--frozen-lockfile"],
    cwd: context.repoRoot,
    scope: "repo",
    mutability: "readonly",
    resume: "never",
    verification: "detached-clean-temp-worktree-of-HEAD",
  });

// A publish opens the pull request ready for review (decision
// 2026-11-13, open ready at content-final); the planned create carries
// `--draft` only for the two draft open modes. The title is resolved at
// execution: the `--message` first line, else the first non-merge commit
// subject.
const prCreateStep = (context: RepoRunContext, openAs: YeetPullRequestOpenMode): RepoPlanStep =>
  // not a spawn (W7 census, not a row): a lane record the publish handler hands to kit calls (#250e).
  // biome-ignore lint/plugin/no-hand-rolled-git-gh-spawn: not a spawn (W7 census, not a row), reason above
  RepoPlanStep.make({
    id: "publish:02-pr-create",
    label: "publish:pr-create",
    phase: "publish",
    command: "gh",
    args: [
      "pr",
      "create",
      ...(openAs === "ready" ? [] : ["--draft"]),
      "--base",
      "<default-branch>",
      "--title",
      "<pr-title>",
      "--body-file",
      "<run-artifacts>/pr-body.md",
    ],
    cwd: context.repoRoot,
    scope: "repo",
    mutability: "publish",
    resume: "never",
  });

/**
 * Stable plan-step identifier for the heavy-admission label applied when a
 * publish creates its pull request.
 *
 * **Details**
 *
 * The id sorts between the create and the provenance stamp, so the label lands
 * on the pull request the create just opened. A `--draft` open plans no label
 * step: a draft runs only the cheap hosted tier until `yeet ready` flips it
 * and applies the label. The handler skips the edit when
 * every changed path is docs-only, because the heavy matrix already treats such
 * a diff as satisfied.
 *
 * **Example** (Recognize the label step)
 *
 * ```ts
 * import { PR_HEAVY_ADMISSION_LABEL_STEP_ID } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(PR_HEAVY_ADMISSION_LABEL_STEP_ID) // "publish:02-pr-ready-for-heavy-label"
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const PR_HEAVY_ADMISSION_LABEL_STEP_ID = "publish:02-pr-ready-for-heavy-label" as const;

const prHeavyAdmissionLabelStep = (context: RepoRunContext): RepoPlanStep =>
  // not a spawn (W7 census, not a row): a lane record the publish handler hands to kit calls (#250e).
  // biome-ignore lint/plugin/no-hand-rolled-git-gh-spawn: not a spawn (W7 census, not a row), reason above
  RepoPlanStep.make({
    id: PR_HEAVY_ADMISSION_LABEL_STEP_ID,
    label: "publish:pr-ready-for-heavy-label",
    phase: "publish",
    command: "gh",
    args: [
      "api",
      "-X",
      "POST",
      "repos/{owner}/{repo}/issues/<number>/labels",
      "-f",
      `labels[]=${HEAVY_ADMISSION_LABEL}`,
    ],
    cwd: context.repoRoot,
    scope: "repo",
    mutability: "publish",
    resume: "never",
    verification: "skipped-on-docs-only-diff",
  });

const prProvenanceStampStep = (context: RepoRunContext): RepoPlanStep =>
  // not a spawn (W7 census, not a row): a lane record the publish handler hands to kit calls (#250e).
  // biome-ignore lint/plugin/no-hand-rolled-git-gh-spawn: not a spawn (W7 census, not a row), reason above
  RepoPlanStep.make({
    id: "publish:03-pr-provenance-stamp",
    label: "publish:pr-provenance-stamp",
    phase: "publish",
    command: "gh",
    args: [
      "api",
      "-X",
      "PATCH",
      "repos/{owner}/{repo}/pulls/<number>",
      "-F",
      "body=@<run-artifacts>/pr-provenance-body.md",
    ],
    cwd: context.repoRoot,
    scope: "repo",
    mutability: "publish",
    resume: "never",
    verification: "registry-backed-provenance-footer",
  });

/**
 * Step id of the monitor plan's pull-request context read (`gh pr view --json`).
 *
 * **Details**
 *
 * The monitor decodes this step's output as JSON, so the executor captures its
 * stdout apart from stderr. The planner, the handler and the executor all name
 * the step through this constant, so a rename cannot leave one of them on the
 * merged capture.
 *
 * **Example** (Recognize the context step)
 *
 * ```ts
 * import { MONITOR_CONTEXT_STEP_ID } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(MONITOR_CONTEXT_STEP_ID) // "monitor:01-pr-context"
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const MONITOR_CONTEXT_STEP_ID = "monitor:01-pr-context" as const;

const monitorContextStep = (context: RepoRunContext): RepoPlanStep =>
  // KEEP (D-13): a recorded step that resolves the pull request from the checked-out branch.
  // biome-ignore lint/plugin/no-hand-rolled-git-gh-spawn: KEEP (D-13), reason above
  RepoPlanStep.make({
    id: MONITOR_CONTEXT_STEP_ID,
    label: "monitor:pr-context",
    phase: "monitor",
    command: "gh",
    args: ["pr", "view", "--json", "number,headRefName,state"],
    cwd: context.repoRoot,
    scope: "repo",
    mutability: "readonly",
    resume: "never",
    verification: "current-branch-open-pr",
  });

const monitorChecksStep = (context: RepoRunContext): RepoPlanStep =>
  // KEEP (D-13): a recorded step over gh's checks rollup, which no kit member reads.
  // biome-ignore lint/plugin/no-hand-rolled-git-gh-spawn: KEEP (D-13), reason above
  RepoPlanStep.make({
    id: "monitor:02-pr-checks-watch",
    label: "monitor:pr-checks:watch",
    phase: "monitor",
    command: "gh",
    // `--fail-fast` makes the watch exit on the first failed check instead of
    // holding a T0 red until the last pending lane ends — this repo's tails
    // run 20-30 minutes, so without it the monitor's "exits on the first red"
    // contract was prose, not behavior (ship-velocity A1, research/c2 §1).
    args: ["pr", "checks", "--watch", "--fail-fast"],
    cwd: context.repoRoot,
    scope: "repo",
    mutability: "readonly",
    resume: "never",
    verification: "all-current-pr-checks",
  });

const monitorSteps = (context: RepoRunContext): ReadonlyArray<RepoPlanStep> => [
  monitorContextStep(context),
  monitorChecksStep(context),
];

/**
 * Stable plan-step identifier for the detached readiness monitor the push-first
 * publish submits before it exits.
 *
 * **Details**
 *
 * The step runs the ordinary `monitor --until-ready --detach` submit as a child
 * process, so the job is the same durable unit an operator would submit by
 * hand. Publish reads the job id from the child's JSON record and prints it.
 * Before running it, publish reads the checkout's job registry (the records
 * `yeet job list` prints); when a `submitted` or `running` readiness monitor
 * already follows the pull request, the step is recorded as skipped and that
 * job's id and `job wait` command are printed instead, because a running
 * monitor keeps polling across fix pushes.
 *
 * **Example** (Recognize the submit step)
 *
 * ```ts
 * import { MONITOR_READY_SUBMIT_STEP_ID } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(MONITOR_READY_SUBMIT_STEP_ID) // "monitor:00-until-ready-submit"
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const MONITOR_READY_SUBMIT_STEP_ID = "monitor:00-until-ready-submit" as const;

/**
 * The yeet words a publish submits its detached readiness monitor with.
 *
 * **Details**
 *
 * Publish reuses a live monitor only when that job's readiness argv keys the
 * same as these words (`readyMonitorArgvKey`), so it never hands back a
 * monitor started with other readiness flags.
 *
 * **Example** (The publish monitor's words)
 *
 * ```ts
 * import { MONITOR_READY_SUBMIT_ARGV } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(MONITOR_READY_SUBMIT_ARGV) // ["monitor", "--until-ready", "--detach", "--json"]
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const MONITOR_READY_SUBMIT_ARGV: ReadonlyArray<string> = ["monitor", "--until-ready", "--detach", "--json"];

// A publish that itself runs inside a proof job still submits the monitor as a
// sibling job: the child would otherwise refuse a recursive --detach.
const monitorReadySubmitStep = (context: RepoRunContext): RepoPlanStep =>
  RepoPlanStep.make({
    id: MONITOR_READY_SUBMIT_STEP_ID,
    label: "monitor:until-ready:submit",
    phase: "monitor",
    command: "bun",
    args: ["run", "beep", "yeet", ...MONITOR_READY_SUBMIT_ARGV],
    cwd: context.repoRoot,
    scope: "repo",
    mutability: "readonly",
    resume: "never",
    verification: "detached-until-ready-job",
    env: {
      BEEP_YEET_JOB_ID: undefined,
      BEEP_YEET_JOB_UNIT: undefined,
    },
  });

const closeoutPrContextStep = (context: RepoRunContext): RepoPlanStep =>
  // KEEP (D-13): a recorded step that resolves the pull request from the checked-out branch.
  // biome-ignore lint/plugin/no-hand-rolled-git-gh-spawn: KEEP (D-13), reason above
  RepoPlanStep.make({
    id: "closeout:01-pr-context",
    label: "closeout:pr-context",
    phase: "monitor",
    command: "gh",
    args: ["pr", "view", "--json", "number,headRefName,state,url,headRefOid,isDraft,author"],
    cwd: context.repoRoot,
    scope: "repo",
    mutability: "readonly",
    resume: "never",
    verification: "current-branch-open-pr",
  });

const closeoutReviewGateStep = (context: RepoRunContext): RepoPlanStep =>
  // KEEP (D-13): a recorded closeout step; its query is a placeholder the closeout reader fills.
  // biome-ignore lint/plugin/no-hand-rolled-git-gh-spawn: KEEP (D-13), reason above
  RepoPlanStep.make({
    id: "closeout:02-review-gates",
    label: "closeout:review-gates",
    phase: "monitor",
    command: "gh",
    args: ["api", "graphql", "-f", "query=<yeet-closeout-review-query>"],
    cwd: context.repoRoot,
    scope: "repo",
    mutability: "readonly",
    resume: "never",
    verification: "review-thread-and-bot-closeout",
  });

const closeoutSteps = (context: RepoRunContext): ReadonlyArray<RepoPlanStep> => [
  closeoutPrContextStep(context),
  closeoutReviewGateStep(context),
];

const statusLocalStep = (context: RepoRunContext): RepoPlanStep =>
  // KEEP (D-18): operator-facing step output; the `--branch` header line has no kit model.
  // biome-ignore lint/plugin/no-hand-rolled-git-gh-spawn: KEEP (D-18), reason above
  RepoPlanStep.make({
    id: "status:01-local",
    label: "status:local",
    phase: "monitor",
    command: "git",
    args: ["status", "--short", "--branch"],
    cwd: context.repoRoot,
    scope: "git",
    mutability: "readonly",
    resume: "never",
    verification: "local-branch-and-worktree-status",
  });

const statusRemoteStep = (context: RepoRunContext): RepoPlanStep =>
  // KEEP (D-13): `mergeStateStatus` and `reviewDecision` are GraphQL-only fields.
  // biome-ignore lint/plugin/no-hand-rolled-git-gh-spawn: KEEP (D-13), reason above
  RepoPlanStep.make({
    id: "status:02-remote-pr",
    label: "status:remote-pr",
    phase: "monitor",
    command: "gh",
    args: ["pr", "view", "--json", "number,url,state,mergeable,mergeStateStatus,isDraft,reviewDecision"],
    cwd: context.repoRoot,
    scope: "repo",
    mutability: "readonly",
    resume: "never",
    verification: "current-branch-pr-status",
  });

/**
 * The `gh pr checks --json` fields the remote status collector requests.
 *
 * **Details**
 *
 * One list for the collector and for the dry-run step that shows it, so the
 * plan never names fewer fields than the read makes. It is every field a
 * failure capsule and the push → row → ack timeline read: the classification
 * signal (`state`, `bucket`), the capsule's `link` and `workflow`, and GitHub's
 * `startedAt`/`completedAt` instants.
 *
 * **Example** (Read the field list)
 *
 * ```ts
 * import { YEET_STATUS_CHECK_FIELDS } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(YEET_STATUS_CHECK_FIELDS) // "name,state,bucket,link,workflow,completedAt,startedAt,description"
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const YEET_STATUS_CHECK_FIELDS = "name,state,bucket,link,workflow,completedAt,startedAt,description" as const;

const statusRemoteChecksStep = (context: RepoRunContext): RepoPlanStep =>
  // KEEP (D-13): a recorded step over gh's checks rollup, which no kit member reads.
  // biome-ignore lint/plugin/no-hand-rolled-git-gh-spawn: KEEP (D-13), reason above
  RepoPlanStep.make({
    id: "status:03-remote-checks",
    label: "status:remote-checks",
    phase: "monitor",
    command: "gh",
    args: ["pr", "checks", "--json", YEET_STATUS_CHECK_FIELDS],
    cwd: context.repoRoot,
    scope: "repo",
    mutability: "readonly",
    resume: "never",
    verification: "current-branch-pr-checks",
  });

const statusSteps = (context: RepoRunContext, options: YeetRunPlanModeOptions): ReadonlyArray<RepoPlanStep> => [
  statusLocalStep(context),
  ...(options.remote ? [statusRemoteStep(context), statusRemoteChecksStep(context)] : []),
];

// The pull-request tail every publish path shares (push-first-publish D4, D7):
// the pull request (ready, or a draft for the draft open modes), the
// heavy-admission label unless it opens as a cheap-tier `draft`, the provenance
// stamp, then the detached readiness monitor unless the operator stays attached.
const pullRequestTailSteps = (
  context: RepoRunContext,
  options: YeetRunPlanModeOptions
): ReadonlyArray<RepoPlanStep> => [
  ...(options.pr
    ? [
        prCreateStep(context, options.openAs),
        ...(options.openAs === "draft" ? [] : [prHeavyAdmissionLabelStep(context)]),
        prProvenanceStampStep(context),
      ]
    : []),
  ...(options.monitor
    ? monitorSteps(context)
    : options.pr && !options.noMonitor
      ? [monitorReadySubmitStep(context)]
      : []),
];

// The push of an already-proven commit, shared by `--prove-first` and
// `--push-only`: preflight, push carrying the proof-reuse marker, then the
// same pull-request-and-monitor tail as the push-first default.
const provenPushSteps = (context: RepoRunContext, options: YeetRunPlanModeOptions): ReadonlyArray<RepoPlanStep> => [
  headInstallPreflightStep(context, "publish"),
  pushStep(context, true),
  ...pullRequestTailSteps(context, options),
];

// The pre-push-first default, kept byte-identical behind `--prove-first`: the
// full proof and CI parity hold the push.
const proveFirstPublishSteps = (
  context: RepoRunContext,
  message: O.Option<string>,
  options: YeetRunPlanModeOptions
): ReadonlyArray<RepoPlanStep> => [
  fallowAdvisoryFeedbackStep(context),
  commitStep(context, message, options),
  ...fullProofSteps(context, options.collectAll),
  ciParityStep(context),
  ...provenPushSteps(context, options),
];

// Push-first (push-first-publish D1-D8): only the cheap-gates tier and the
// head-install preflight hold the push. The pull request opens in the planned
// open mode, and the detached readiness monitor is submitted unless the
// operator asked to stay attached with `--monitor`.
const pushFirstPublishSteps = (
  context: RepoRunContext,
  message: O.Option<string>,
  options: YeetRunPlanModeOptions
): ReadonlyArray<RepoPlanStep> => [
  fallowAdvisoryFeedbackStep(context),
  commitStep(context, message, options),
  proofStep(context, "cheap-gates", true),
  headInstallPreflightStep(context, "publish"),
  pushStep(context, false),
  ...pullRequestTailSteps(context, options),
];

// `yeet open` (the constrained-compute escape, operator 2026-10-24): push the
// committed HEAD and run the shared pull-request tail with no cheap gate, so
// the pull request, its heavy-admission label and its provenance footer come
// from Yeet even when local admission is saturated.
const hostedProofPublishSteps = (
  context: RepoRunContext,
  options: YeetRunPlanModeOptions
): ReadonlyArray<RepoPlanStep> => [pushStep(context, false), ...pullRequestTailSteps(context, options)];

const publishSteps = (
  context: RepoRunContext,
  message: O.Option<string>,
  options: YeetRunPlanModeOptions
): ReadonlyArray<RepoPlanStep> =>
  Match.value(options).pipe(
    Match.when(
      ({ hostedProof }) => hostedProof,
      () => hostedProofPublishSteps(context, options)
    ),
    Match.when(
      ({ pushOnly }) => pushOnly,
      () =>
        options.reuseVerified
          ? provenPushSteps(context, options)
          : [
              proofStep(context, "cheap-gates", true),
              headInstallPreflightStep(context, "publish"),
              pushStep(context, false),
              ...pullRequestTailSteps(context, options),
            ]
    ),
    Match.when(
      ({ proveFirst }) => proveFirst,
      () => proveFirstPublishSteps(context, message, options)
    ),
    Match.orElse(() => pushFirstPublishSteps(context, message, options))
  );

const stepsForMode = (
  context: RepoRunContext,
  message: O.Option<string>,
  options: YeetRunPlanModeOptions
): ReadonlyArray<RepoPlanStep> =>
  YeetRunMode.match(options.mode, {
    repair: () => [...repairSteps(context), repairCheapGateStep(context), ...feedbackSteps(context)],
    verify: () => [
      fallowAdvisoryFeedbackStep(context),
      ...(options.ciParity
        ? [ciParityStep(context)]
        : options.tier === "full"
          ? fullProofSteps(context, options.collectAll)
          : [proofStep(context, options.tier, options.collectAll)]),
      ...(!options.ciParity && options.tier === "full" ? [headInstallPreflightStep(context, "prepare")] : []),
    ],
    publish: () => publishSteps(context, message, options),
    monitor: () => monitorSteps(context),
    closeout: () => closeoutSteps(context),
    status: () => statusSteps(context, options),
  });

const withTurboForce = (steps: ReadonlyArray<RepoPlanStep>, forceTurbo: boolean): ReadonlyArray<RepoPlanStep> =>
  forceTurbo
    ? A.map(steps, (step) =>
        step.command === "bun" &&
        (step.phase === "feedback" || step.phase === "full") &&
        step.label !== "fallow-advisory-feedback"
          ? RepoPlanStep.make({ ...step, env: { ...step.env, TURBO_FORCE: "true" } })
          : step
      )
    : steps;

/**
 * Build a yeet run plan for a specific mode.
 *
 * **Example** (Plan a Yeet run)
 *
 * ```ts
 * import {
 *   buildYeetRunPlanWithMode,
 *   RepoRunContext,
 *   TurboPlanSnapshot,
 *   YeetRunPlanModeOptions
 * } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * const context = RepoRunContext.make({
 *   base: "origin/main",
 *   branch: "repo-cli-yeet",
 *   cwd: "/repo",
 *   head: "HEAD",
 *   originalArgv: [],
 *   packetDir: ".beep/yeet",
 *   repoRoot: "/repo",
 *   turbo: TurboPlanSnapshot.make({ graphHealthStatus: "ok", graphHealthWarnings: [], tasks: [] })
 * })
 * console.log(
 *   buildYeetRunPlanWithMode(
 *     context,
 *     O.none(),
 *     YeetRunPlanModeOptions.make({
 *       amend: false,
 *       mode: "verify",
 *       monitor: false,
 *       noEdit: false,
 *       pushOnly: false,
 *       tier: "full"
 *     })
 *   ).steps
 * )
 * ```
 *
 * @param context - Hydrated run context.
 * @param message - Optional conventional commit message; required by publish execution.
 * @param options - Mode selector used to choose repair, verify, or publish steps.
 * @returns Ordered repository run plan.
 * @category workflows
 * @since 0.0.0
 */
export const buildYeetRunPlanWithMode: {
  (context: RepoRunContext, message: O.Option<string>, options: YeetRunPlanModeOptions): RepoRunPlan;
  (message: O.Option<string>, options: YeetRunPlanModeOptions): (context: RepoRunContext) => RepoRunPlan;
} = dual(
  3,
  (context: RepoRunContext, message: O.Option<string>, options: YeetRunPlanModeOptions): RepoRunPlan =>
    RepoRunPlan.make({
      context,
      steps: pipe(
        withTurboForce(stepsForMode(context, message, options), options.forceTurbo),
        A.sort(byRepoPlanStepAscending)
      ),
    })
);

/**
 * Build the publish-mode yeet run plan.
 *
 * **Example** (Plan a Yeet run)
 *
 * ```ts
 * import { buildYeetRunPlan, RepoRunContext, TurboPlanSnapshot } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * const context = RepoRunContext.make({
 *   base: "origin/main",
 *   branch: "repo-cli-yeet",
 *   cwd: "/repo",
 *   head: "HEAD",
 *   originalArgv: [],
 *   packetDir: ".beep/yeet",
 *   repoRoot: "/repo",
 *   turbo: TurboPlanSnapshot.make({ graphHealthStatus: "ok", graphHealthWarnings: [], tasks: [] })
 * })
 * console.log(buildYeetRunPlan(context, O.some("feat(repo-cli): add yeet")))
 * ```
 *
 * @param context - Hydrated run context.
 * @param message - Optional conventional commit message; omitted only for plan mode.
 * @returns Ordered repository run plan.
 * @category workflows
 * @since 0.0.0
 */
export const buildYeetRunPlan: {
  (context: RepoRunContext, message: O.Option<string>): RepoRunPlan;
  (message: O.Option<string>): (context: RepoRunContext) => RepoRunPlan;
} = dual(
  2,
  (context: RepoRunContext, message: O.Option<string>): RepoRunPlan =>
    buildYeetRunPlanWithMode(
      context,
      message,
      YeetRunPlanModeOptions.make({
        amend: false,
        mode: "publish",
        monitor: false,
        noEdit: false,
        pushOnly: false,
        tier: "full",
      })
    )
);

/**
 * Return plan phases in execution order.
 *
 * @param plan - Yeet run plan.
 * @returns Ordered unique phase names.
 * @category utilities
 * @since 0.0.0
 */
export const yeetPlanPhases = (plan: RepoRunPlan): ReadonlyArray<RepoPlanStep["phase"]> =>
  pipe(
    plan.steps,
    A.map((step) => step.phase),
    A.dedupe,
    A.sort(Order.mapInput(Order.Number, phaseOrderValue))
  );

/**
 * Which route a `yeet publish` takes: the push-first publish, or the
 * `yeet open` posture (push the committed HEAD, no local gate).
 *
 * **Example** (Recognize the open posture)
 *
 * ```ts
 * import { YeetPublishPosture } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(YeetPublishPosture.is.open("open")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const YeetPublishPosture = LiteralKit(["publish", "open"]).pipe(
  $I.annoteSchema("YeetPublishPosture", {
    description: "Whether a yeet publish runs the push-first publish or takes the yeet open posture.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type YeetPublishPosture = typeof YeetPublishPosture.Type;

/**
 * **Example** (Describe a plain publish on a worker)
 *
 * ```ts
 * import { YeetPublishPostureInput } from "@beep/repo-cli/test/Yeet"
 *
 * const input = YeetPublishPostureInput.make({ profile: "worker", mode: "publish" })
 * console.log(input.forceLocal) // false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class YeetPublishPostureInput extends S.Opaque<YeetPublishPostureInput, { readonly brand: unique symbol }>()(
  S.Struct({
    profile: ComputeProfile,
    mode: YeetRunMode,
    forceLocal: S.Boolean.pipe(S.withConstructorDefault(Effect.succeed(false))),
    // A publish that reuses or amends an existing commit (`--push-only`,
    // `--reuse-verified`, `--amend`, `--no-edit`, `--prove-first`,
    // `--staged-only`) or a detached job keeps its own route: `yeet open`
    // rejects those flags.
    keepsOwnRoute: S.Boolean.pipe(S.withConstructorDefault(Effect.succeed(false))),
  }).pipe(
    $I.annoteSchema("YeetPublishPostureInput", {
      description: "Compute profile, run mode and flags that decide the yeet publish posture.",
    })
  )
) {}

/**
 * Decide whether a `yeet publish` takes the `yeet open` posture.
 *
 * **Details**
 *
 * A plain `publish` on the `worker` compute profile takes `open`: the cheap
 * gates it would run locally are hosted-only there, so it pushes and lets
 * hosted CI prove them. `--force-local`, any other mode, the `workstation`
 * profile, and a publish that reuses or amends a commit keep `publish`.
 *
 * **Example** (Redirect a worker publish)
 *
 * ```ts
 * import { YeetPublishPostureInput, yeetPublishPostureFor } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(yeetPublishPostureFor(YeetPublishPostureInput.make({ profile: "worker", mode: "publish" }))) // "open"
 * console.log(
 *   yeetPublishPostureFor(YeetPublishPostureInput.make({ profile: "worker", mode: "publish", forceLocal: true }))
 * ) // "publish"
 * ```
 *
 * @param input - Profile, mode and flags.
 * @returns The posture the publish takes.
 * @category policies
 * @since 0.0.0
 */
export const yeetPublishPostureFor = (input: YeetPublishPostureInput): YeetPublishPosture =>
  input.mode === "publish" && input.profile === "worker" && !input.forceLocal && !input.keepsOwnRoute
    ? "open"
    : "publish";

/**
 * Publish flags that keep the local `yeet publish` route on a worker: the
 * commit-reusing or amending flags and `--detach`, which `yeet open` rejects.
 *
 * **Example** (Describe a push-only publish)
 *
 * ```ts
 * import { YeetPublishOwnRouteFlags } from "@beep/repo-cli/test/Yeet"
 *
 * const flags = YeetPublishOwnRouteFlags.make({ pushOnly: true })
 * console.log(flags.amend) // false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class YeetPublishOwnRouteFlags extends S.Opaque<YeetPublishOwnRouteFlags, { readonly brand: unique symbol }>()(
  S.Struct({
    detach: S.Boolean.pipe(S.withConstructorDefault(Effect.succeed(false))),
    proveFirst: S.Boolean.pipe(S.withConstructorDefault(Effect.succeed(false))),
    pushOnly: S.Boolean.pipe(S.withConstructorDefault(Effect.succeed(false))),
    reuseVerified: S.Boolean.pipe(S.withConstructorDefault(Effect.succeed(false))),
    amend: S.Boolean.pipe(S.withConstructorDefault(Effect.succeed(false))),
    noEdit: S.Boolean.pipe(S.withConstructorDefault(Effect.succeed(false))),
    stagedOnly: S.Boolean.pipe(S.withConstructorDefault(Effect.succeed(false))),
  }).pipe(
    $I.annoteSchema("YeetPublishOwnRouteFlags", {
      description: "The yeet publish flags that keep the local publish route on a worker compute profile.",
    })
  )
) {}

/**
 * Decide whether a publish keeps its own route because it reuses or amends an
 * existing commit or runs as a detached job (`yeet open` rejects those flags).
 *
 * **Example** (A push-only publish keeps its route)
 *
 * ```ts
 * import { YeetPublishOwnRouteFlags, yeetPublishKeepsOwnRoute } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(yeetPublishKeepsOwnRoute(YeetPublishOwnRouteFlags.make({}))) // false
 * console.log(yeetPublishKeepsOwnRoute(YeetPublishOwnRouteFlags.make({ pushOnly: true }))) // true
 * ```
 *
 * @param flags - Which of `--detach`, `--prove-first`, `--push-only`, `--reuse-verified`, `--amend`, `--no-edit` and `--staged-only` the publish was given.
 * @returns `true` when any flag keeps the local publish route.
 * @category policies
 * @since 0.0.0
 */
export const yeetPublishKeepsOwnRoute = (flags: YeetPublishOwnRouteFlags): boolean =>
  A.some(
    [flags.detach, flags.proveFirst, flags.pushOnly, flags.reuseVerified, flags.amend, flags.noEdit, flags.stagedOnly],
    Boolean
  );

/**
 * The sentence a redirected worker publish records in its synthesized PR body.
 *
 * @category constants
 * @since 0.0.0
 */
export const YEET_WORKER_PUBLISH_BODY_SENTENCE =
  "Local proof deferred: compute-profile=worker (hosted CI is the proof)";

/**
 * Render the PR body a redirected worker publish opens its draft with when no
 * `--body-file` was given: the trimmed commit message, when present, followed
 * by {@link YEET_WORKER_PUBLISH_BODY_SENTENCE}.
 *
 * **Example** (Synthesize a worker publish body)
 *
 * ```ts
 * import { yeetWorkerPublishBody } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(yeetWorkerPublishBody("  feat: add x  "))
 * // "feat: add x\n\nLocal proof deferred: compute-profile=worker (hosted CI is the proof).\n"
 * ```
 *
 * @param message - The publish commit message, possibly blank.
 * @returns The synthesized Markdown body.
 * @category formatting
 * @since 0.0.0
 */
export const yeetWorkerPublishBody = (message: string): string => {
  const trimmed = Str.trim(message);
  return Str.isNonEmpty(trimmed)
    ? `${trimmed}\n\n${YEET_WORKER_PUBLISH_BODY_SENTENCE}.\n`
    : `${YEET_WORKER_PUBLISH_BODY_SENTENCE}.\n`;
};
