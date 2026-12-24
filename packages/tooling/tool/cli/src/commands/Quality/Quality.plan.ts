/**
 * Planning helpers for Quality command profiles and local concurrency.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as NodeOS from "node:os";
import { $RepoCliId } from "@beep/identity/packages";
import { isCiSync } from "@beep/repo-cli-kit/cli/EnvConfig";
import { A, Str } from "@beep/utils";
import * as Console from "effect/Console";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { dual, pipe } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import { readQualityHostBudgetFile } from "../../internal/repo-run/MemoryStats.service.ts";
import { invokerAncestryPids } from "../../internal/repo-run/ProcessAttachment.ts";
import type * as FileSystem from "effect/FileSystem";
import type * as Path from "effect/Path";

export { QUALITY_HOST_BUDGET_FILE, readQualityHostBudgetFile } from "../../internal/repo-run/MemoryStats.service.ts";

import { QualityScheduler } from "../../internal/repo-run/QualityScheduler.service.ts";
import { MemoryStats } from "../../internal/repo-run/QualityScheduler.ts";
import {
  QualityAdmissionLoad,
  QualityCheckConcurrency,
  QualityConcurrencyPlan,
  QualityHardwareProfile,
  QualityHostBudget,
  QualityHostRunAdmission,
  QualityLocalConcurrencyOverride,
  QualityPositiveWidth,
  QualityProfileConfig,
  QualityProfileDetection,
  QualityProfileDetectionInput,
} from "./Quality.schemas.ts";
import { joinQualityHostRuns } from "./QualityHostRuns.service.ts";
import type * as Digest from "effect/crypto/Digest";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import type * as Scope from "effect/Scope";
import type { AdmissionSnapshot } from "../../internal/repo-run/QualityScheduler.schemas.ts";
import type { QualityHostBudgetFile } from "./Quality.schemas.ts";

const $I = $RepoCliId.create("commands/Quality/Quality.plan");

/**
 * The part of an admission snapshot the concurrency plan reads.
 *
 * @category models
 * @since 0.0.0
 */
export type QualityAdmissionSnapshotView = Pick<AdmissionSnapshot, "capacityTokens"> & {
  readonly leases: ReadonlyArray<{ readonly pid: number; readonly weightTokens: number }>;
};

const gibibytes = (bytes: number): number => Math.round((bytes / 1024 / 1024 / 1024) * 10) / 10;

/**
 * Return static quality scheduling settings for a hardware profile.
 *
 * **Details**
 *
 * The `ci` profile carries the hosted values verbatim: the heavy-fleet root
 * Turbo cap, the four-worker policy lint budget, four cheap-gate lanes, serial
 * pre-push lanes and the four-thread oxlint sweep. `current` keeps those same
 * local values an 8-vCPU machine ran before concurrency was profile-derived.
 * `workstation` (32 effective CPUs and 64 GiB or more) widens every local knob.
 *
 * The `ci` Turbo cap of 4 is tuned for the 8-vCPU shapes of the heavy-fleet
 * workers that run the heavy lanes; the hosted 16 GB Lint and Test Unit lanes
 * keep their own cap in `Ci/CiLane.ts`. `workstation` keeps the oxlint sweep at
 * 8 threads: the deprecated-API sweep keeps only 4-5 cores busy, so more
 * threads add CPU time and peak memory without shortening the sweep.
 *
 * **Example** (Workstation scheduling settings)
 *
 * ```ts
 * import { qualityProfileConfigForTesting } from "@beep/repo-cli/test/Quality"
 *
 * console.log(qualityProfileConfigForTesting("workstation").reviewFixSlots)
 * ```
 *
 * @param profile - Quality hardware profile to map to scheduling settings.
 * @returns Static quality scheduling configuration for the profile.
 * @category configuration
 * @since 0.0.0
 */
export const qualityProfileConfigForTesting = (profile: QualityHardwareProfile): QualityProfileConfig =>
  QualityHardwareProfile.match(profile, {
    ci: () =>
      QualityProfileConfig.make({
        profile,
        turboConcurrency: 4,
        policyLintConcurrency: 4,
        cheapGateConcurrency: 4,
        prePushLaneConcurrency: 1,
        oxlintThreads: 4,
        docgenParallel: 3,
        fullProofSlots: 1,
        reviewFixSlots: 1,
        notes: ["CI keeps conservative parallelism and relies on hosted job sharding."],
      }),
    current: () =>
      QualityProfileConfig.make({
        profile,
        turboConcurrency: 3,
        policyLintConcurrency: 4,
        cheapGateConcurrency: 4,
        prePushLaneConcurrency: 1,
        oxlintThreads: 4,
        docgenParallel: 3,
        fullProofSlots: 1,
        reviewFixSlots: 1,
        notes: ["Current local profile keeps one heavyweight proof active at a time."],
      }),
    workstation: () =>
      QualityProfileConfig.make({
        profile,
        turboConcurrency: 8,
        policyLintConcurrency: 8,
        cheapGateConcurrency: 8,
        prePushLaneConcurrency: 4,
        oxlintThreads: 8,
        docgenParallel: 6,
        fullProofSlots: 1,
        reviewFixSlots: 3,
        notes: ["Workstation profile allows parallel review-fix loops while keeping full proofs serialized."],
      }),
  });

const GIB = 1024 * 1024 * 1024;
const HOST_BUDGET_RESERVE_FRACTION = 0.15;
const HOST_BUDGET_MEMORY_BASE_GIB = 4;
const HOST_BUDGET_MEMORY_PER_WORKER_GIB = 1.5;
const HOST_BUDGET_RUN_CPU_CEILING = 16;

/**
 * Derive the host budget of one local check run from effective CPUs and memory.
 *
 * **Details**
 *
 * The derivation is the fleet host-budget contract's fallback, used when
 * neither the environment nor `~/.config/beep/host-budget.json` names the
 * widths: `reserve = max(1, ceil(0.15 p))`, `pool = max(1, p - reserve)`,
 * `byMemory = max(2, floor((GiB - 4) / 1.5))`,
 * `run = min(pool, byMemory, 16)`, `turbo = max(2, round(sqrt(run)))` with
 * half-up rounding and `vitest = max(1, floor(run / turbo))`.
 *
 * **Example** (A 12-CPU, 48 GiB host)
 *
 * ```ts
 * import { deriveQualityHostBudget } from "@beep/repo-cli/test/Quality"
 *
 * const budget = deriveQualityHostBudget(12, 48 * 1024 ** 3)
 * console.log([budget.turboConcurrency, budget.vitestMaxWorkers]) // [3, 3]
 * ```
 *
 * @param effectiveCpus - `os.availableParallelism()` of the running process.
 * @param totalMemoryBytes - `os.totalmem()` of the host.
 * @returns The derived budget.
 * @category configuration
 * @since 0.0.0
 */
export const deriveQualityHostBudget: {
  (effectiveCpus: number, totalMemoryBytes: number): QualityHostBudget;
  (totalMemoryBytes: number): (effectiveCpus: number) => QualityHostBudget;
} = dual(2, (effectiveCpus: number, totalMemoryBytes: number): QualityHostBudget => {
  const cpus = Math.max(1, Math.floor(effectiveCpus));
  const reserve = Math.max(1, Math.ceil(cpus * HOST_BUDGET_RESERVE_FRACTION));
  const pool = Math.max(1, cpus - reserve);
  const byMemory = Math.max(
    2,
    Math.floor((totalMemoryBytes / GIB - HOST_BUDGET_MEMORY_BASE_GIB) / HOST_BUDGET_MEMORY_PER_WORKER_GIB)
  );
  const runCpus = Math.min(pool, byMemory, HOST_BUDGET_RUN_CPU_CEILING);
  const turboConcurrency = Math.max(2, Math.floor(Math.sqrt(runCpus) + 0.5));
  return QualityHostBudget.make({
    source: "derived",
    runCpus,
    turboConcurrency,
    vitestMaxWorkers: Math.max(1, Math.floor(runCpus / turboConcurrency)),
  });
});

const hostBudgetOfFile = (file: QualityHostBudgetFile): QualityHostBudget => {
  const runCpus = file.budget.run_cpus;
  const turboConcurrency = Math.min(file.budget.turbo_concurrency, runCpus);
  return QualityHostBudget.make({
    source: "host-file",
    runCpus,
    turboConcurrency,
    vitestMaxWorkers: Math.min(file.budget.vitest_max_workers, Math.max(1, Math.floor(runCpus / turboConcurrency))),
  });
};

/**
 * Detect the quality hardware profile from host facts.
 *
 * **Details**
 *
 * A local detection also carries the host budget: the fleet host-budget file
 * when one was read, otherwise the derivation from `cpuCount` and memory. A
 * `ci` detection carries none, so hosted widths stay the profile constants.
 *
 * **Example** (Detect from host facts)
 *
 * ```ts
 * import { QualityProfileDetectionInput } from "@beep/repo-cli/commands/Quality"
 * import { detectQualityProfileForTesting } from "@beep/repo-cli/test/Quality"
 *
 * const profile = detectQualityProfileForTesting(
 *   QualityProfileDetectionInput.make({
 *     ci: false,
 *     cpuCount: 64,
 *     totalMemoryBytes: 128 * 1024 * 1024 * 1024
 *   })
 * )
 * console.log(profile.profile)
 * ```
 *
 * @param input - Host and CI facts used for profile detection.
 * @returns Detected quality profile with derived scheduling configuration.
 * @category configuration
 * @since 0.0.0
 */
export const detectQualityProfileForTesting = (input: QualityProfileDetectionInput): QualityProfileDetection => {
  const profile: QualityHardwareProfile = input.ci
    ? "ci"
    : input.cpuCount >= 32 && input.totalMemoryBytes >= 64 * 1024 * 1024 * 1024
      ? "workstation"
      : "current";

  return QualityProfileDetection.make({
    profile,
    cpuCount: input.cpuCount,
    memoryGiB: gibibytes(input.totalMemoryBytes),
    config: qualityProfileConfigForTesting(profile),
    hostBudget: QualityHardwareProfile.is.ci(profile)
      ? O.none()
      : O.some(
          O.match(input.hostBudgetFile, {
            onNone: () => deriveQualityHostBudget(input.cpuCount, input.totalMemoryBytes),
            onSome: hostBudgetOfFile,
          })
        ),
  });
};

/**
 * Detect the quality hardware profile from the current process environment.
 *
 * **Details**
 *
 * Capacity is the process's effective CPU count, `os.availableParallelism()`,
 * which honours a CPU quota on an ancestor slice and the cpuset, not the
 * installed core count.
 *
 * **Example** (Detect from environment)
 *
 * ```ts
 * import { detectQualityProfile } from "@beep/repo-cli/commands/Quality/Quality.plan"
 *
 * console.log(detectQualityProfile().profile)
 * ```
 *
 * @param hostBudgetFile - The decoded fleet host-budget file, when one was read.
 * @returns Detected quality profile with derived scheduling configuration.
 * @category configuration
 * @since 0.0.0
 */
export const detectQualityProfile = (
  hostBudgetFile: O.Option<QualityHostBudgetFile> = O.none()
): QualityProfileDetection =>
  detectQualityProfileForTesting(
    QualityProfileDetectionInput.make({
      ci: isCiSync(),
      cpuCount: NodeOS.availableParallelism(),
      totalMemoryBytes: NodeOS.totalmem(),
      hostBudgetFile,
    })
  );

/**
 * Environment name of the Turbo task width the fleet host budget exports.
 *
 * **Example** (Read the variable name)
 *
 * ```ts
 * import { TURBO_CONCURRENCY_ENV } from "@beep/repo-cli/test/Quality"
 *
 * console.log(TURBO_CONCURRENCY_ENV) // "TURBO_CONCURRENCY"
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const TURBO_CONCURRENCY_ENV = "TURBO_CONCURRENCY";

/**
 * Environment name of the per-task Vitest worker count the fleet host budget exports.
 *
 * **Example** (Read the variable name)
 *
 * ```ts
 * import { VITEST_MAX_WORKERS_ENV } from "@beep/repo-cli/test/Quality"
 *
 * console.log(VITEST_MAX_WORKERS_ENV) // "VITEST_MAX_WORKERS"
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const VITEST_MAX_WORKERS_ENV = "VITEST_MAX_WORKERS";

/**
 * Environment name of the Check and policy lint width override.
 *
 * **Example** (Read the override name)
 *
 * ```ts
 * import { QUALITY_CHECK_CONCURRENCY_ENV } from "@beep/repo-cli/test/Quality"
 *
 * console.log(QUALITY_CHECK_CONCURRENCY_ENV) // "BEEP_QUALITY_CHECK_CONCURRENCY"
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const QUALITY_CHECK_CONCURRENCY_ENV = "BEEP_QUALITY_CHECK_CONCURRENCY";
/**
 * Environment name of the cheap-gate lane width override.
 *
 * **Example** (Read the override name)
 *
 * ```ts
 * import { QUALITY_CHEAP_GATE_CONCURRENCY_ENV } from "@beep/repo-cli/test/Quality"
 *
 * console.log(QUALITY_CHEAP_GATE_CONCURRENCY_ENV) // "BEEP_QUALITY_CHEAP_GATE_CONCURRENCY"
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const QUALITY_CHEAP_GATE_CONCURRENCY_ENV = "BEEP_QUALITY_CHEAP_GATE_CONCURRENCY";

const HostedPolicyLintConcurrency = S.Literals([...QualityCheckConcurrency.literals, "4", "6"]);
const HostedCheapGateConcurrency = S.Literals(["1", "2", "3", "4"]);
const decodeHostedPolicyLintConcurrency = S.decodeUnknownOption(HostedPolicyLintConcurrency);
const decodeHostedCheapGateConcurrency = S.decodeUnknownOption(HostedCheapGateConcurrency);
const decodeLocalConcurrencyOverride = S.decodeUnknownOption(QualityLocalConcurrencyOverride);

type ConcurrencyOverrideOutcome = {
  readonly width: O.Option<number>;
  readonly note: O.Option<string>;
};

const noOverride: ConcurrencyOverrideOutcome = { width: O.none(), note: O.none() };

const decodePositiveWidthString = S.decodeUnknownOption(S.FiniteFromString.pipe(S.decodeTo(QualityPositiveWidth)));

const hostBudgetEnvOutcome = (
  name: string,
  env: Readonly<Record<string, string | undefined>>
): ConcurrencyOverrideOutcome =>
  O.match(O.fromUndefinedOr(env[name]), {
    onNone: () => noOverride,
    onSome: (raw) =>
      O.match(decodePositiveWidthString(raw), {
        onNone: () => ({
          width: O.none(),
          note: O.some(`[quality] Invalid ${name}; expected a positive integer. Using the host budget.`),
        }),
        onSome: (width) => ({ width: O.some(width), note: O.none() }),
      }),
  });

const overrideOutcome = (
  name: string,
  value: string | undefined,
  decode: (value: string) => O.Option<string>,
  domain: string,
  onMalformed: O.Option<number>
): ConcurrencyOverrideOutcome =>
  O.match(O.fromUndefinedOr(value), {
    onNone: () => noOverride,
    onSome: (raw) =>
      O.match(decode(raw), {
        onNone: () => ({
          width: onMalformed,
          note: O.some(
            `[quality] Invalid ${name}; expected ${domain}. ${O.match(onMalformed, {
              onNone: () => "Using the profile width.",
              onSome: (width) => `Using ${width} lane.`,
            })}`
          ),
        }),
        onSome: (literal) => ({ width: O.some(Number(literal)), note: O.none() }),
      }),
  });

/**
 * Scale a profile width by the admission tokens other heavy runs hold.
 *
 * **Details**
 *
 * The width keeps the fraction of the host's token capacity other runs leave
 * free, rounded up and never below one; {@link resolveQualityConcurrencyPlan}
 * then floors the result at the `current` profile's width, so an idle host
 * runs the profile width and a fully leased host runs the pre-profile widths.
 *
 * **Example** (Half the capacity is leased elsewhere)
 *
 * ```ts
 * import { QualityAdmissionLoad } from "@beep/repo-cli/commands/Quality"
 * import { scaleQualityWidthByAdmission } from "@beep/repo-cli/test/Quality"
 *
 * console.log(scaleQualityWidthByAdmission(8, QualityAdmissionLoad.make({ activeTokens: 4, capacityTokens: 8 }))) // 4
 * ```
 *
 * @param width - Profile width before admission scaling.
 * @param load - Tokens other runs hold and the host capacity.
 * @returns The scaled width, at least one.
 * @category configuration
 * @since 0.0.0
 */
export const scaleQualityWidthByAdmission: {
  (width: number, load: QualityAdmissionLoad): number;
  (load: QualityAdmissionLoad): (width: number) => number;
} = dual(2, (width: number, load: QualityAdmissionLoad): number => {
  const capacity = Math.max(load.capacityTokens, load.activeTokens);
  if (capacity <= 0) return 1;
  const free = Math.max(0, capacity - load.activeTokens);
  return Math.max(1, Math.ceil((width * free) / capacity));
});

/**
 * Resolve the concurrency plan for a detected profile, environment and admission load.
 *
 * **Details**
 *
 * A `ci` detection yields the hosted widths verbatim, except that a runner of
 * the heavy class (8 CPUs and 48 GiB or more) runs the policy lint at six. The
 * policy lint override keeps its hosted domain (2, 3, 4 or 6), the cheap-gate
 * override keeps its pre-profile domain (1 to 4) although hosted runs never run
 * cheap gates, and admission load is ignored. A local
 * detection takes the profile widths, honours `BEEP_QUALITY_CHECK_CONCURRENCY`
 * for the policy lint phases and `BEEP_QUALITY_CHEAP_GATE_CONCURRENCY` for the
 * cheap-gate lanes over the one-to-sixteen local domain (a malformed value
 * warns in `notes` and clamps to one lane, as before), then scales every width
 * that no override pinned by the admission tokens other runs hold, never
 * below the `current` profile's width (the value every local run used before).
 *
 * A local plan takes its Turbo width and Vitest worker count from the host
 * budget: `TURBO_CONCURRENCY` and `VITEST_MAX_WORKERS` each win when set to a
 * positive integer, otherwise the detection's budget (the fleet host-budget
 * file, else the derivation) supplies them. The policy lint, cheap-gate,
 * pre-push and oxlint widths that no override pinned stay within the budget's
 * `runCpus`. A host-budget file whose `turbo_concurrency` exceeds its own
 * `run_cpus` contradicts itself, so its Turbo width is clamped to `run_cpus`,
 * and its Vitest width is clamped so that the two multiplied stay within
 * `run_cpus`; the derivation keeps its two-task minimum. An explicit
 * `TURBO_CONCURRENCY` or `VITEST_MAX_WORKERS` is the operator's value and is
 * not clamped to `runCpus`. A `ci` plan ignores all of these and has no Vitest
 * worker count.
 *
 * Local plans split the Turbo and Vitest widths, including environment
 * widths, among the observed host runs before admission can further reduce
 * Turbo. A caller's `--concurrency` remains the width passed to Turbo, and
 * `BEEP_QUALITY_*` overrides fix their respective widths outright.
 *
 * **Example** (Workstation plan on an idle host)
 *
 * ```ts
 * import { QualityProfileDetectionInput } from "@beep/repo-cli/commands/Quality"
 * import { detectQualityProfileForTesting, resolveQualityConcurrencyPlan } from "@beep/repo-cli/test/Quality"
 * import * as O from "effect/Option"
 *
 * const detection = detectQualityProfileForTesting(
 *   QualityProfileDetectionInput.make({ ci: false, cpuCount: 64, totalMemoryBytes: 128 * 1024 ** 3 })
 * )
 * console.log(resolveQualityConcurrencyPlan(detection, {}, O.none()).rootTurbo) // 4
 * ```
 *
 * @param detection - Detected hardware profile.
 * @param env - Environment record holding the overrides.
 * @param admission - Admission tokens other runs hold, when the host was read.
 * @returns The resolved plan.
 * @category configuration
 * @since 0.0.0
 */
export const resolveQualityConcurrencyPlan: {
  (
    detection: QualityProfileDetection,
    env: Readonly<Record<string, string | undefined>>,
    admission: O.Option<QualityAdmissionLoad>
  ): QualityConcurrencyPlan;
  (
    env: Readonly<Record<string, string | undefined>>,
    admission: O.Option<QualityAdmissionLoad>
  ): (detection: QualityProfileDetection) => QualityConcurrencyPlan;
} = dual(
  3,
  (
    detection: QualityProfileDetection,
    env: Readonly<Record<string, string | undefined>>,
    admission: O.Option<QualityAdmissionLoad>
  ): QualityConcurrencyPlan => resolveQualityConcurrencyPlanInternal(detection, env, admission)
);

const HOSTED_HEAVY_RUNNER_CPUS = 8;
const HOSTED_HEAVY_RUNNER_MEMORY_GIB = 48;
// decision: hosted-policy-steps-run-abreast
const HOSTED_HEAVY_RUNNER_POLICY_LINT_WIDTH = 6;

const hostedPolicyLintWidth = ({ config, cpuCount, memoryGiB }: QualityProfileDetection): number =>
  cpuCount >= HOSTED_HEAVY_RUNNER_CPUS && memoryGiB >= HOSTED_HEAVY_RUNNER_MEMORY_GIB
    ? HOSTED_HEAVY_RUNNER_POLICY_LINT_WIDTH
    : config.policyLintConcurrency;

const QualityHostRunsShare = {
  alone: (turbo: number, vitest: O.Option<number>) => ({ turbo, vitest, note: O.none<string>() }),
};

const shareQualityWidthsAmongHostRuns = (turbo: number, vitest: O.Option<number>, runs: number) =>
  pipe(
    vitest,
    O.filter(() => runs > 1),
    O.map((workers) => {
      const part = Math.max(1, Math.floor((turbo * workers) / runs));
      const sharedTurbo = Math.min(turbo, Math.max(2, Math.floor(Math.sqrt(part) + 0.5)));
      const sharedWorkers = Math.min(workers, Math.max(1, Math.floor(part / sharedTurbo)));
      return {
        turbo: sharedTurbo,
        vitest: O.some(sharedWorkers),
        note: O.liftPredicate(
          `[quality] host runs: ${runs} quality or check runs share this host; widths take this run's part.`,
          () => sharedTurbo !== turbo || sharedWorkers !== workers
        ),
      };
    }),
    O.getOrElse(() => QualityHostRunsShare.alone(turbo, vitest))
  );

const resolveQualityConcurrencyPlanInternal = (
  detection: QualityProfileDetection,
  env: Readonly<Record<string, string | undefined>>,
  admission: O.Option<QualityAdmissionLoad>
): QualityConcurrencyPlan => {
  const config = detection.config;
  const hosted = QualityHardwareProfile.is.ci(config.profile);
  const policyLint = hosted
    ? overrideOutcome(
        QUALITY_CHECK_CONCURRENCY_ENV,
        env[QUALITY_CHECK_CONCURRENCY_ENV],
        decodeHostedPolicyLintConcurrency,
        "2, 3, 4 or 6",
        O.none()
      )
    : overrideOutcome(
        QUALITY_CHECK_CONCURRENCY_ENV,
        env[QUALITY_CHECK_CONCURRENCY_ENV],
        decodeLocalConcurrencyOverride,
        "an integer from 1 to 16",
        O.none()
      );
  const cheapGates = hosted
    ? overrideOutcome(
        QUALITY_CHEAP_GATE_CONCURRENCY_ENV,
        env[QUALITY_CHEAP_GATE_CONCURRENCY_ENV],
        decodeHostedCheapGateConcurrency,
        "1, 2, 3 or 4",
        O.some(1)
      )
    : overrideOutcome(
        QUALITY_CHEAP_GATE_CONCURRENCY_ENV,
        env[QUALITY_CHEAP_GATE_CONCURRENCY_ENV],
        decodeLocalConcurrencyOverride,
        "an integer from 1 to 16",
        O.some(1)
      );
  const turboEnv = hosted ? noOverride : hostBudgetEnvOutcome(TURBO_CONCURRENCY_ENV, env);
  const vitestEnv = hosted ? noOverride : hostBudgetEnvOutcome(VITEST_MAX_WORKERS_ENV, env);
  const hostBudget = hosted ? O.none<QualityHostBudget>() : detection.hostBudget;
  const withinRunCpus = (width: number): number =>
    O.match(hostBudget, { onNone: () => width, onSome: (budget) => Math.min(width, budget.runCpus) });
  const turboWidth = pipe(
    turboEnv.width,
    O.orElse(() => O.map(hostBudget, (budget) => budget.turboConcurrency)),
    O.getOrElse(() => config.turboConcurrency)
  );
  const vitestMaxWorkers = pipe(
    vitestEnv.width,
    O.orElse(() => O.map(hostBudget, (budget) => budget.vitestMaxWorkers))
  );
  const shared = hosted
    ? QualityHostRunsShare.alone(turboWidth, vitestMaxWorkers)
    : shareQualityWidthsAmongHostRuns(turboWidth, vitestMaxWorkers, detection.hostRuns);
  const floor = qualityProfileConfigForTesting(QualityHardwareProfile.Enum.current);
  const scale = (width: number, floorWidth: number): number =>
    hosted
      ? width
      : O.match(admission, {
          onNone: () => width,
          onSome: (load) => Math.max(Math.min(width, floorWidth), scaleQualityWidthByAdmission(width, load)),
        });
  const admissionNote = pipe(
    admission,
    O.filter(() => !hosted),
    O.filter((load) => load.activeTokens > 0),
    O.map(
      (load) =>
        `[quality] admission: ${load.activeTokens}/${load.capacityTokens} tokens held by other runs; local widths scaled.`
    )
  );
  return QualityConcurrencyPlan.make({
    profile: config.profile,
    rootTurbo: scale(shared.turbo, floor.turboConcurrency),
    policyLint: O.getOrElse(policyLint.width, () =>
      hosted
        ? hostedPolicyLintWidth(detection)
        : scale(withinRunCpus(config.policyLintConcurrency), floor.policyLintConcurrency)
    ),
    cheapGates: O.getOrElse(cheapGates.width, () =>
      scale(withinRunCpus(config.cheapGateConcurrency), floor.cheapGateConcurrency)
    ),
    prePushLanes: scale(withinRunCpus(config.prePushLaneConcurrency), floor.prePushLaneConcurrency),
    oxlintThreads: scale(withinRunCpus(config.oxlintThreads), floor.oxlintThreads),
    vitestMaxWorkers: shared.vitest,
    admission: hosted ? O.none() : admission,
    notes: A.getSomes([policyLint.note, cheapGates.note, turboEnv.note, vitestEnv.note, shared.note, admissionNote]),
  });
};

/**
 * Resolve the concurrency plan from the live environment without reading admission state.
 *
 * **Details**
 *
 * Synchronous planners (root Turbo args, policy lint phases, tier widths)
 * default to this plan; the effectful {@link QualityConcurrency} service
 * supplies the admission-scaled plan where a runner can provide it. Malformed
 * override notes are printed once per call, as the previous readers did. This
 * synchronous plan does not read the host-budget file: the environment, then
 * the derived budget, supply its Turbo and Vitest widths.
 *
 * **Example** (Read the live local plan)
 *
 * ```ts
 * import { localQualityConcurrencyPlan } from "@beep/repo-cli/test/Quality"
 *
 * console.log(localQualityConcurrencyPlan().rootTurbo > 0) // true
 * ```
 *
 * @returns The plan the live environment resolves to.
 * @category configuration
 * @since 0.0.0
 */
export const localQualityConcurrencyPlan = (): QualityConcurrencyPlan => {
  const plan = resolveQualityConcurrencyPlan(detectQualityProfile(), Bun.env, O.none());
  for (const note of plan.notes) {
    Effect.runSync(Console.warn(note));
  }
  return plan;
};

/**
 * Fold an admission snapshot into the load other runs put on the host.
 *
 * **Details**
 *
 * Leases whose pid is in `ownPids` (this process and its ancestors, so the
 * proof that admitted this lane) do not count against the width.
 *
 * **Example** (Exclude this run's own lease)
 *
 * ```ts
 * import { qualityAdmissionLoadOf } from "@beep/repo-cli/test/Quality"
 * import * as HashSet from "effect/HashSet"
 *
 * const snapshot = {
 *   capacityTokens: 8,
 *   leases: [
 *     { pid: 10, weightTokens: 3 },
 *     { pid: 20, weightTokens: 3 }
 *   ]
 * }
 * console.log(qualityAdmissionLoadOf(snapshot, HashSet.make(10)).activeTokens) // 3
 * ```
 *
 * @param snapshot - Lease pids, lease weights and the host capacity.
 * @param ownPids - Pids of this process and its ancestors.
 * @returns Tokens other runs hold and the host capacity.
 * @category configuration
 * @since 0.0.0
 */
export const qualityAdmissionLoadOf: {
  (snapshot: QualityAdmissionSnapshotView, ownPids: HashSet.HashSet<number>): QualityAdmissionLoad;
  (ownPids: HashSet.HashSet<number>): (snapshot: QualityAdmissionSnapshotView) => QualityAdmissionLoad;
} = dual(
  2,
  (snapshot: QualityAdmissionSnapshotView, ownPids: HashSet.HashSet<number>): QualityAdmissionLoad =>
    QualityAdmissionLoad.make({
      activeTokens: A.reduce(snapshot.leases, 0, (total, lease) =>
        HashSet.has(ownPids, lease.pid) ? total : total + lease.weightTokens
      ),
      capacityTokens: snapshot.capacityTokens,
    })
);

/**
 * Environment name that keeps a local quality run out of the host run registry.
 *
 * **Details**
 *
 * Set to `true`, the run neither registers under `~/.cache/beep/host-runs/`
 * nor shares its widths with the runs registered there. The package's own
 * tests set it, so a suite's widths do not depend on what else the host runs.
 *
 * **Example** (Read the variable name)
 *
 * ```ts
 * import { QUALITY_HOST_RUNS_DISABLED_ENV } from "@beep/repo-cli/test/Quality"
 *
 * console.log(QUALITY_HOST_RUNS_DISABLED_ENV) // "BEEP_QUALITY_HOST_RUNS_DISABLED"
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const QUALITY_HOST_RUNS_DISABLED_ENV = "BEEP_QUALITY_HOST_RUNS_DISABLED";

const unregisteredHostRun = QualityHostRunAdmission.make({ divisor: 1, admitted: false });

/**
 * Resolve the admission-aware plan from the live host.
 *
 * **Details**
 *
 * Off CI the fleet host-budget file is read first; a missing or invalid file
 * leaves the derived budget. The calling scope holds the host registration
 * through the execution of the steps using this plan. Off CI, entry points
 * that provide `MemoryStats` and `QualityScheduler` also apply admission
 * scaling. These include the root quality-task route and command groups that
 * declare `memory-stats`.
 *
 * **Example** (Build the resolver effect)
 *
 * ```ts
 * import { resolveLiveQualityConcurrencyPlan } from "@beep/repo-cli/test/Quality"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(resolveLiveQualityConcurrencyPlan())) // true
 * ```
 *
 * @param homeDirectory - Home directory for the local budget and run registry.
 * @param heavy - Whether this command may wait for a host slot.
 * @param waitsFor - What needs the slot, named in the line a waiting command prints.
 * @returns The plan, with every note already printed.
 * @category configuration
 * @since 0.0.0
 */
export const resolveLiveQualityConcurrencyPlan = Effect.fn("QualityPlan.resolveLiveQualityConcurrencyPlan")(function* (
  homeDirectory = NodeOS.homedir(),
  heavy?: boolean,
  waitsFor?: string
): Effect.fn.Return<
  QualityConcurrencyPlan,
  never,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | Scope.Scope
> {
  const hostBudgetFile = isCiSync() ? O.none<QualityHostBudgetFile>() : yield* readQualityHostBudgetFile(homeDirectory);
  const detected = detectQualityProfile(hostBudgetFile);
  const register =
    !QualityHardwareProfile.is.ci(detected.profile) && Bun.env[QUALITY_HOST_RUNS_DISABLED_ENV] !== "true";
  const budget = heavy !== false ? O.getOrUndefined(hostBudgetFile)?.budget : undefined;
  const hostRun = register ? yield* joinQualityHostRuns(homeDirectory, budget, waitsFor) : unregisteredHostRun;
  const detection = QualityProfileDetection.make({ ...detected, hostRuns: hostRun.divisor });
  const stats = yield* Effect.serviceOption(MemoryStats);
  const scheduler = yield* Effect.serviceOption(QualityScheduler);
  const skipScaling = hostRun.admitted || QualityHardwareProfile.is.ci(detection.profile);
  const admission = skipScaling
    ? O.none<QualityAdmissionLoad>()
    : yield* O.match(O.all([stats, scheduler]), {
        onNone: () => Effect.succeedNone,
        onSome: ([memoryStats, admissionScheduler]) =>
          Effect.asSome(admissionScheduler.observe()).pipe(
            Effect.provideService(MemoryStats, memoryStats),
            Effect.catch((error) =>
              Effect.as(
                Console.warn(
                  `[quality] admission snapshot unavailable (${Str.trim(String(error.message))}); local widths unscaled.`
                ),
                O.none<AdmissionSnapshot>()
              )
            ),
            Effect.flatMap(
              O.match({
                onNone: () => Effect.succeedNone,
                onSome: (snapshot) =>
                  Effect.map(invokerAncestryPids(), (ownPids) => O.some(qualityAdmissionLoadOf(snapshot, ownPids))),
              })
            )
          ),
      });
  const plan = resolveQualityConcurrencyPlan(detection, Bun.env, admission);
  yield* Effect.forEach(plan.notes, Console.warn, { concurrency: 1, discard: true });
  return plan;
});

/**
 * The plan a run gets once it holds a host slot, without joining the host run registry.
 *
 * **Details**
 *
 * For planning steps before the slot is taken. A run that starts without a
 * slot shares its widths, so take the plan it runs with from
 * {@link resolveLiveQualityConcurrencyPlan}.
 *
 * **Example** (Build the resolver effect)
 *
 * ```ts
 * import { slotHolderQualityConcurrencyPlan } from "@beep/repo-cli/test/Quality"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(slotHolderQualityConcurrencyPlan())) // true
 * ```
 *
 * @param homeDirectory - Home directory for the local budget.
 * @returns The unshared, unscaled plan.
 * @category configuration
 * @since 0.0.0
 */
export const slotHolderQualityConcurrencyPlan = Effect.fn("QualityPlan.slotHolderQualityConcurrencyPlan")(function* (
  homeDirectory = NodeOS.homedir()
): Effect.fn.Return<QualityConcurrencyPlan, never, FileSystem.FileSystem | Path.Path> {
  const hostBudgetFile = isCiSync() ? O.none<QualityHostBudgetFile>() : yield* readQualityHostBudgetFile(homeDirectory);
  return resolveQualityConcurrencyPlan(detectQualityProfile(hostBudgetFile), Bun.env, O.none());
});

/**
 * Resolved local concurrency plan for the running quality command.
 *
 * **Details**
 *
 * {@link liveQualityConcurrency} resolves the plan once per command: it
 * detects the hardware profile, reads the environment overrides and, off CI,
 * snapshots the machine-wide admission state so the width leaves room for the
 * heavy runs other sessions hold. Leases owned by this process or one of its
 * ancestors (the proof that admitted this lane) do not count against it. A
 * snapshot that cannot be read falls back to the unscaled local plan with a
 * note.
 *
 * **Example** (Provide a fixed plan)
 *
 * ```ts
 * import { QualityConcurrencyPlan } from "@beep/repo-cli/commands/Quality"
 * import { QualityConcurrency } from "@beep/repo-cli/test/Quality"
 * import * as Effect from "effect/Effect"
 *
 * const plan = QualityConcurrencyPlan.make({
 *   profile: "current", rootTurbo: 3, policyLint: 4, cheapGates: 4, prePushLanes: 1, oxlintThreads: 4, notes: []
 * })
 * console.log(Effect.isEffect(QualityConcurrency.make(plan))) // true
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class QualityConcurrency extends Context.Service<
  QualityConcurrency,
  { readonly plan: QualityConcurrencyPlan }
>()($I`QualityConcurrency`, {
  make: (plan: QualityConcurrencyPlan): Effect.Effect<{ readonly plan: QualityConcurrencyPlan }> =>
    Effect.succeed({ plan }),
}) {}

/**
 * The admission-aware {@link QualityConcurrency} service read once from the live host.
 *
 * **Example** (Build the service effect)
 *
 * ```ts
 * import { liveQualityConcurrency } from "@beep/repo-cli/test/Quality"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(liveQualityConcurrency)) // true
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export const liveQualityConcurrency: Effect.Effect<
  { readonly plan: QualityConcurrencyPlan },
  never,
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | Scope.Scope
> = Effect.flatMap(resolveLiveQualityConcurrencyPlan(), QualityConcurrency.make);

/**
 * Run an effect under the live {@link QualityConcurrency} service.
 *
 * **Example** (Provide the live plan to a program)
 *
 * ```ts
 * import { provideQualityConcurrency, qualityConcurrencyPlan } from "@beep/repo-cli/test/Quality"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(provideQualityConcurrency(qualityConcurrencyPlan))) // true
 * ```
 *
 * @param self - The program that reads {@link qualityConcurrencyPlan}.
 * @returns The program with the service resolved from the live host.
 * @category services
 * @since 0.0.0
 */
export const provideQualityConcurrency = <A, E, R>(
  self: Effect.Effect<A, E, R>
): Effect.Effect<
  A,
  E,
  | Exclude<Exclude<R, QualityConcurrency>, Scope.Scope>
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
> => Effect.scoped(Effect.provideServiceEffect(self, QualityConcurrency, liveQualityConcurrency));

/**
 * The plan the current fiber runs under: the provided {@link QualityConcurrency}
 * service, or the unscaled local plan when none was provided.
 *
 * **Example** (Read the plan without a service)
 *
 * ```ts
 * import { qualityConcurrencyPlan } from "@beep/repo-cli/test/Quality"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.runSync(qualityConcurrencyPlan).rootTurbo > 0) // true
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const qualityConcurrencyPlan: Effect.Effect<QualityConcurrencyPlan> = Effect.map(
  Effect.serviceOption(QualityConcurrency),
  O.match({ onNone: localQualityConcurrencyPlan, onSome: (service) => service.plan })
);
