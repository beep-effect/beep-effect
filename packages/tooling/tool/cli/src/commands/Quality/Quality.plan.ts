/**
 * Planning helpers for Quality command profiles and local concurrency.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as NodeOS from "node:os";
import { $RepoCliId } from "@beep/identity/packages";
import { isCiSync } from "@beep/repo-cli-kit/cli/EnvConfig";
import { A } from "@beep/utils";
import * as Console from "effect/Console";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { dual, pipe } from "effect/Function";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import {
  QualityCheckConcurrency,
  QualityConcurrencyPlan,
  QualityHardwareProfile,
  QualityHostBudget,
  QualityHostBudgetFile,
  QualityLocalConcurrencyOverride,
  QualityPositiveWidth,
  QualityProfileConfig,
  QualityProfileDetection,
  QualityProfileDetectionInput,
} from "./Quality.schemas.ts";
import type * as Scope from "effect/Scope";

const $I = $RepoCliId.create("commands/Quality/Quality.plan");

/**
 * Path of the fleet host-budget file, relative to the home directory.
 *
 * **Example** (Read the relative path)
 *
 * ```ts
 * import { QUALITY_HOST_BUDGET_FILE } from "@beep/repo-cli/test/Quality"
 *
 * console.log(QUALITY_HOST_BUDGET_FILE) // ".config/beep/host-budget.json"
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const QUALITY_HOST_BUDGET_FILE = ".config/beep/host-budget.json";

const QUALITY_HOST_BUDGET_READ_TIMEOUT = "2 seconds";
const QUALITY_HOST_BUDGET_FILE_BYTE_LIMIT = BigInt(64 * 1024);

const decodeHostBudgetFileJson = S.decodeUnknownOption(S.fromJsonString(QualityHostBudgetFile));

/**
 * Read the fleet host-budget file under a home directory.
 *
 * **Details**
 *
 * A missing, unreadable or invalid file yields `None` and is never fatal; the
 * plan then falls back to the derived budget. So does a path that is not a
 * regular file, a file larger than 64 KiB, or a read that takes longer than
 * two seconds.
 *
 * **Example** (Build the reader effect)
 *
 * ```ts
 * import { readQualityHostBudgetFile } from "@beep/repo-cli/test/Quality"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(readQualityHostBudgetFile("/home/user"))) // true
 * ```
 *
 * @param homeDirectory - The home directory holding `.config/beep/host-budget.json`.
 * @returns The decoded file, or `None`.
 * @category configuration
 * @since 0.0.0
 */
export const readQualityHostBudgetFile = Effect.fn("QualityPlan.readQualityHostBudgetFile")(function* (
  homeDirectory: string
): Effect.fn.Return<O.Option<QualityHostBudgetFile>, never, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const file = path.join(homeDirectory, QUALITY_HOST_BUDGET_FILE);
  const none = O.none<QualityHostBudgetFile>();
  return yield* fs.stat(file).pipe(
    Effect.flatMap((info) =>
      info.type === "File" && info.size <= QUALITY_HOST_BUDGET_FILE_BYTE_LIMIT
        ? Effect.map(fs.readFileString(file), decodeHostBudgetFileJson)
        : Effect.succeed(none)
    ),
    Effect.orElseSucceed(() => none),
    Effect.timeoutOption(QUALITY_HOST_BUDGET_READ_TIMEOUT),
    Effect.map(O.flatten)
  );
});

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
 * console.log(qualityProfileConfigForTesting("workstation").turboConcurrency)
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
        notes: ["Local commands use the host budget."],
      }),
    workstation: () =>
      QualityProfileConfig.make({
        profile,
        turboConcurrency: 8,
        policyLintConcurrency: 8,
        cheapGateConcurrency: 8,
        prePushLaneConcurrency: 4,
        oxlintThreads: 8,
        notes: ["Workstations use wider lint groups."],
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
 * Resolve the concurrency plan for a detected profile and environment.
 *
 * **Details**
 *
 * A `ci` detection yields the hosted widths verbatim, except that a runner of
 * the heavy class (8 CPUs and 48 GiB or more) runs the policy lint at six. The
 * policy lint override keeps its hosted domain (2, 3, 4 or 6), the cheap-gate
 * override keeps its pre-profile domain (1 to 4) although hosted runs never run
 * cheap gates. Local plans honor `BEEP_QUALITY_CHECK_CONCURRENCY`
 * for the policy lint phases and `BEEP_QUALITY_CHEAP_GATE_CONCURRENCY` for the
 * cheap-gate lanes over the one-to-sixteen local domain (a malformed value
 * warns in `notes` and clamps to one lane, as before).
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
 * **Example** (Workstation plan)
 *
 * ```ts
 * import { QualityProfileDetectionInput } from "@beep/repo-cli/commands/Quality"
 * import { detectQualityProfileForTesting, resolveQualityConcurrencyPlan } from "@beep/repo-cli/test/Quality"
 *
 * const detection = detectQualityProfileForTesting(
 *   QualityProfileDetectionInput.make({ ci: false, cpuCount: 64, totalMemoryBytes: 128 * 1024 ** 3 })
 * )
 * console.log(resolveQualityConcurrencyPlan(detection, {}).rootTurbo) // 4
 * ```
 *
 * @param detection - Detected hardware profile.
 * @param env - Environment record holding the overrides.
 * @returns The resolved plan.
 * @category configuration
 * @since 0.0.0
 */
export const resolveQualityConcurrencyPlan: {
  (detection: QualityProfileDetection, env: Readonly<Record<string, string | undefined>>): QualityConcurrencyPlan;
  (env: Readonly<Record<string, string | undefined>>): (detection: QualityProfileDetection) => QualityConcurrencyPlan;
} = dual(
  2,
  (detection: QualityProfileDetection, env: Readonly<Record<string, string | undefined>>): QualityConcurrencyPlan =>
    resolveQualityConcurrencyPlanInternal(detection, env)
);

const HOSTED_HEAVY_RUNNER_CPUS = 8;
const HOSTED_HEAVY_RUNNER_MEMORY_GIB = 48;
// decision: hosted-policy-steps-run-abreast
const HOSTED_HEAVY_RUNNER_POLICY_LINT_WIDTH = 6;

const hostedPolicyLintWidth = ({ config, cpuCount, memoryGiB }: QualityProfileDetection): number =>
  cpuCount >= HOSTED_HEAVY_RUNNER_CPUS && memoryGiB >= HOSTED_HEAVY_RUNNER_MEMORY_GIB
    ? HOSTED_HEAVY_RUNNER_POLICY_LINT_WIDTH
    : config.policyLintConcurrency;

const resolveQualityConcurrencyPlanInternal = (
  detection: QualityProfileDetection,
  env: Readonly<Record<string, string | undefined>>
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
  return QualityConcurrencyPlan.make({
    profile: config.profile,
    rootTurbo: turboWidth,
    policyLint: O.getOrElse(policyLint.width, () =>
      hosted ? hostedPolicyLintWidth(detection) : withinRunCpus(config.policyLintConcurrency)
    ),
    cheapGates: O.getOrElse(cheapGates.width, () => withinRunCpus(config.cheapGateConcurrency)),
    prePushLanes: withinRunCpus(config.prePushLaneConcurrency),
    oxlintThreads: withinRunCpus(config.oxlintThreads),
    vitestMaxWorkers,
    notes: A.getSomes([policyLint.note, cheapGates.note, turboEnv.note, vitestEnv.note]),
  });
};

/**
 * Resolve the concurrency plan from the live environment.
 *
 * **Details**
 *
 * Synchronous planners (root Turbo args, policy lint phases, tier widths)
 * default to this plan; the effectful {@link QualityConcurrency} service
 * supplies the file-based plan where a runner can provide it. Malformed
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
  const plan = resolveQualityConcurrencyPlan(detectQualityProfile(), Bun.env);
  for (const note of plan.notes) {
    Effect.runSync(Console.warn(note));
  }
  return plan;
};

/**
 * Resolve the plan from the live host.
 *
 * **Details**
 *
 * Local runs use the derived limits when the host budget file is missing or invalid.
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
 * @param homeDirectory - Home directory for the local budget.
 * @returns The plan, with every note already printed.
 * @category configuration
 * @since 0.0.0
 */
export const resolveLiveQualityConcurrencyPlan = Effect.fn("QualityPlan.resolveLiveQualityConcurrencyPlan")(function* (
  homeDirectory = NodeOS.homedir()
): Effect.fn.Return<QualityConcurrencyPlan, never, FileSystem.FileSystem | Path.Path> {
  const hostBudgetFile = isCiSync() ? O.none<QualityHostBudgetFile>() : yield* readQualityHostBudgetFile(homeDirectory);
  const detected = detectQualityProfile(hostBudgetFile);
  const plan = resolveQualityConcurrencyPlan(detected, Bun.env);
  yield* Effect.forEach(plan.notes, Console.warn, { concurrency: 1, discard: true });
  return plan;
});

/**
 * Resolved local concurrency plan for the running quality command.
 *
 * **Details**
 *
 * {@link liveQualityConcurrency} resolves the plan once per command: it
 * detects the hardware profile, reads the environment overrides and the local budget file off CI.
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
 * The {@link QualityConcurrency} service read once from the live host.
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
  FileSystem.FileSystem | Path.Path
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
): Effect.Effect<A, E, Exclude<Exclude<R, QualityConcurrency>, Scope.Scope> | FileSystem.FileSystem | Path.Path> =>
  Effect.scoped(Effect.provideServiceEffect(self, QualityConcurrency, liveQualityConcurrency));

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
