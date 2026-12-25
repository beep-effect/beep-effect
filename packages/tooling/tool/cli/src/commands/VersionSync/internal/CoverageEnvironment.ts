/**
 * Shared deterministic environments for coverage execution and source discovery.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */
import { $RepoCliId } from "@beep/identity/packages";
import { turboCachePullRequestPosture } from "@beep/repo-cli-kit/cli/TurboCache";
import { pipe } from "effect/Function";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Str from "effect/String";

const $I = $RepoCliId.create("commands/Quality/internal/CoverageEnvironment");

/**
 * Exact Node version used for V8 coverage.
 *
 * **Example** (Build the runtime label)
 * ```ts
 * import { coverageNodeVersion } from "@beep/repo-cli/test/Quality"
 * console.log(`Node ${coverageNodeVersion}`)
 * ```
 *
 * @internal
 * @category constants
 * @since 0.0.0
 */
export const coverageNodeVersion = "22.23.4";

/**
 * **Details**
 *
 * Each entry is spread over the inherited environment at spawn time. A string
 * value sets the variable; an `undefined` value clears an inherited one, so
 * the record itself is always present and only its values may be absent.
 *
 * **Example** (Accept a clearing override)
 *
 * ```ts
 * import { CoverageEnvironment } from "@beep/repo-cli/commands/VersionSync/internal/CoverageEnvironment"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(CoverageEnvironment)({ CI: "true", TERM_PROGRAM: undefined })) // true
 * ```
 *
 * @internal
 * @category models
 * @since 0.0.0
 */
export const CoverageEnvironment = S.Record(S.String, S.UndefinedOr(S.String)).pipe(
  $I.annoteSchema("CoverageEnvironment", {
    description: "Environment overrides for a coverage child process; an undefined value clears an inherited variable.",
  })
);

/**
 * @internal
 * @category type-level
 * @since 0.0.0
 */
export type CoverageEnvironment = typeof CoverageEnvironment.Type;

const DEFAULT_COVERAGE_FAST_CHECK_SEED = "20260708";
const COVERAGE_NODE_OPTIONS_ARG = "--no-experimental-webstorage";

const coverageNodeOptions = (): string =>
  pipe(
    O.fromUndefinedOr(Bun.env.NODE_OPTIONS),
    O.map(Str.trim),
    O.filter(Str.isNonEmpty),
    O.map((nodeOptions) =>
      Str.includes(COVERAGE_NODE_OPTIONS_ARG)(nodeOptions) ? nodeOptions : `${nodeOptions} ${COVERAGE_NODE_OPTIONS_ARG}`
    ),
    O.getOrElse(() => COVERAGE_NODE_OPTIONS_ARG)
  );

const coverageFastCheckSeed = (): string =>
  pipe(
    O.fromUndefinedOr(Bun.env.BEEP_FC_SEED),
    O.map(Str.trim),
    O.filter(Str.isNonEmpty),
    O.getOrElse(() => DEFAULT_COVERAGE_FAST_CHECK_SEED)
  );

/**
 * Preserve the deterministic environment of the standalone coverage ratchet.
 *
 * **Example** (Inspect standalone ratchet mode)
 * ```ts
 * import { coverageEnvironment } from "@beep/repo-cli/commands/VersionSync/internal/CoverageEnvironment"
 * console.log(coverageEnvironment().VITEST_COVERAGE_RATCHET) // "1"
 * ```
 *
 * **Details**
 *
 * The return type is the {@link CoverageEnvironment} override record. An undefined
 * entry explicitly clears an inherited variable; the returned environment object is always present.
 *
 * Coverage compares instrumentation metrics across runs, so the default
 * `BEEP_FC_SEED` is fixed and `vitest.setup.ts` makes it the seed of every
 * property. A caller may set `BEEP_FC_SEED` to explore further; breadth comes
 * from the nightly property-law sweep, which runs every property file with a
 * new seed. The record pins the CI identity, clears desktop terminal metadata,
 * and reduces the Turbo remote-cache variables to the pull-request posture, so
 * local baseline generation, pull-request jobs and main pushes exercise the
 * same `EnvConfig` branches. Step environment wins over these overrides at
 * spawn time, and the prebuild step never receives this record, so main
 * pushes keep their remote-cache reads for the build graph.
 *
 * @returns Deterministic hosted environment overrides with the standalone coverage ratchet enabled.
 * @internal
 * @category utilities
 * @since 0.0.0
 */
export const coverageEnvironment = (): CoverageEnvironment => ({
  BEEP_FC_SEED: coverageFastCheckSeed(),
  CI: "true",
  GITHUB_ACTIONS: "true",
  NODE_OPTIONS: coverageNodeOptions(),
  TERM_PROGRAM: undefined,
  TERM_PROGRAM_VERSION: undefined,
  ...turboCachePullRequestPosture,
  VITEST_COVERAGE_RATCHET: "1",
});

/**
 * Deterministic environment for tests that also produce CI coverage evidence.
 *
 * **Details**
 *
 * The legacy standalone coverage flag skips cases that ordinary unit jobs must
 * execute. Clear it for the combined producer: explicit Vitest coverage arguments
 * enable instrumentation, and the separate artifact consumer enforces the ratchet.
 *
 * **Example** (Inspect the pinned seed)
 * ```ts
 * import { coverageProducerEnvironment } from "@beep/repo-cli/commands/Quality/Tasks"
 * console.log(coverageProducerEnvironment().VITEST_COVERAGE_RATCHET) // undefined
 * ```
 * @returns Deterministic coverage overrides that keep ordinary unit test cases enabled.
 * @category utilities
 * @since 0.0.0
 */
export const coverageProducerEnvironment = (): CoverageEnvironment => ({
  ...coverageEnvironment(),
  VITEST_COVERAGE_RATCHET: undefined,
});
