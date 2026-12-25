/**
 * Shared `check | write | dry-run` run-mode literal domain and a
 * precedence-based flags-to-mode resolver for repo-cli command adapters.
 *
 * **Details**
 *
 * {@link RunMode} is the shared literal set for commands that check, write or
 * preview their output. {@link resolveRunMode} turns ordered flags into one
 * mode: the first flag that is set wins.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliKitId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import { A, O, P, pipe } from "@beep/utils";
import { dual } from "effect/Function";

const $I = $RepoCliKitId.create("cli/RunMode");

const RunModeKit = LiteralKit(["check", "write", "dry-run"]);

/**
 * **Example** (Decode dry-run mode)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { RunMode } from "@beep/repo-cli-kit/cli/RunMode"
 *
 * console.log(S.decodeUnknownSync(RunMode)("dry-run"))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const RunMode = RunModeKit.pipe(
  $I.annoteSchema("RunMode", {
    description: "Command execution mode: check, write, or dry-run.",
  })
);

/**
 * Literal option tuple for {@link RunMode}.
 *
 * **Example** (Includes write option)
 *
 * ```ts
 * import { RunModeOptions } from "@beep/repo-cli-kit/cli/RunMode"
 *
 * console.log(RunModeOptions.includes("write")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const RunModeOptions = RunModeKit.literals;

/**
 * Pattern-matching helper for {@link RunMode} literals.
 *
 * **Example** (Match write mode handlers)
 *
 * ```ts
 * import { RunModeMatch } from "@beep/repo-cli-kit/cli/RunMode"
 *
 * console.log(RunModeMatch("write", { check: () => 0, write: () => 1, "dry-run": () => 2 }))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const RunModeMatch: typeof RunModeKit.match = RunModeKit.match;

/**
 * Enum mapping for {@link RunMode} literals.
 *
 * **Example** (Lookup dry-run enum value)
 *
 * ```ts
 * import { RunModeEnum } from "@beep/repo-cli-kit/cli/RunMode"
 *
 * console.log(RunModeEnum["dry-run"])
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const RunModeEnum = RunModeKit.Enum;

/**
 * Derived per-literal guards for {@link RunMode}.
 *
 * **Example** (Test write mode guard)
 *
 * ```ts
 * import { RunModeIs } from "@beep/repo-cli-kit/cli/RunMode"
 *
 * console.log(RunModeIs.write("write"))
 * ```
 *
 * @category guards
 * @since 0.0.0
 */
export const RunModeIs = RunModeKit.is;

/**
 * @category models
 * @since 0.0.0
 */
export type RunMode = typeof RunMode.Type;

type RunModeCandidates = ReadonlyArray<readonly [enabled: boolean, mode: RunMode]>;

/**
 * Resolve a run mode from ordered flag candidates, taking the first enabled
 * candidate and falling back when none are set.
 *
 * **Details**
 *
 * Reproduces the `O.firstSomeOf` precedence shared by every existing
 * `resolveMode` helper. Order the candidates by priority; the first `true`
 * flag wins.
 *
 * **Example** (Resolve first enabled mode)
 *
 * ```ts
 * import { resolveRunMode } from "@beep/repo-cli-kit/cli/RunMode"
 *
 * // first enabled candidate wins; here `write` is set, so it beats the fallback
 * console.log(resolveRunMode([[false, "dry-run"], [true, "write"]], "check"))
 * console.log(resolveRunMode("check")([[false, "dry-run"], [true, "write"]]))
 * ```
 *
 * @param candidates - Ordered `[enabled, mode]` pairs, highest priority first.
 * @param fallback - Mode returned when no candidate flag is set.
 * @returns The resolved run mode.
 * @category queries
 * @since 0.0.0
 */
export const resolveRunMode: {
  (fallback: RunMode): (candidates: RunModeCandidates) => RunMode;
  (candidates: RunModeCandidates, fallback: RunMode): RunMode;
} = dual(
  2,
  (candidates: RunModeCandidates, fallback: RunMode): RunMode =>
    pipe(
      A.map(candidates, ([enabled, mode]) => pipe(enabled, O.liftPredicate(P.isTruthy), O.as(mode))),
      O.firstSomeOf,
      O.getOrElse(() => fallback)
    )
);
