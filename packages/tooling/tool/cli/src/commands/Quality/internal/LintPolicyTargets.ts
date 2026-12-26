/**
 * Reads Turbo's affected plan for the package task the root lint policy battery
 * runs as one root process.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { JsonStringCodec } from "@beep/repo-cli-kit/schema/JsonCodec";
import { A } from "@beep/utils";
import * as Effect from "effect/Effect";
import { pipe } from "effect/Function";
import * as Order from "effect/Order";
import * as S from "effect/Schema";
import { QualityTaskConfigurationError } from "../Quality.errors.ts";

const $I = $RepoCliId.create("commands/Quality/internal/LintPolicyTargets");

/**
 * Package directories Turbo's changed-scope plan selects for the package task the battery
 * runs as one root process.
 *
 * **Example** (Inspect the selected deprecated-API targets)
 *
 * ```ts
 * import { LintPolicyAffectedTargets } from "@beep/repo-cli/test/Quality"
 *
 * console.log(LintPolicyAffectedTargets.make({ deprecatedApis: ["packages/demo"] }).deprecatedApis)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class LintPolicyAffectedTargets extends S.Opaque<LintPolicyAffectedTargets, { readonly brand: unique symbol }>()(
  S.Struct({ deprecatedApis: S.Array(S.String) }).pipe(
    $I.annoteSchema("LintPolicyAffectedTargets", {
      description: "Package directories Turbo's changed-scope plan selects for the deprecated-API lint.",
    })
  )
) {}

/**
 * The package tasks whose Turbo selection becomes one root invocation's targets.
 *
 * @category configuration
 * @since 0.0.0
 */
export const LINT_POLICY_TARGET_TASKS = ["lint:deprecated-apis"] as const;

class LintPolicyDryRunTask extends S.Opaque<LintPolicyDryRunTask, { readonly brand: unique symbol }>()(
  S.Struct({ task: S.String, directory: S.String, command: S.String }).pipe(
    $I.annoteSchema("LintPolicyDryRunTask", {
      description: "Task entry read from Turbo's JSON dry-run plan for the lint policy target probe.",
    })
  )
) {}

class LintPolicyDryRun extends S.Opaque<LintPolicyDryRun, { readonly brand: unique symbol }>()(
  S.Struct({ tasks: S.Array(LintPolicyDryRunTask) }).pipe(
    $I.annoteSchema("LintPolicyDryRun", {
      description: "Turbo JSON dry-run document read by the lint policy target probe.",
    })
  )
) {}

const decodeDryRun = JsonStringCodec(LintPolicyDryRun).decode;
const TURBO_NONEXISTENT_TASK_COMMAND = "<NONEXISTENT>";

const directoriesFor = (dryRun: LintPolicyDryRun, task: string): ReadonlyArray<string> =>
  pipe(
    dryRun.tasks,
    A.filter((entry) => entry.task === task && entry.command !== TURBO_NONEXISTENT_TASK_COMMAND),
    A.map((entry) => entry.directory),
    A.dedupe,
    A.sort(Order.String)
  );

/**
 * Read the selected package directories out of a `turbo run --dry=json` plan.
 *
 * **Example** (Parse an empty plan)
 *
 * ```ts
 * import { lintPolicyAffectedTargetsFromDryRun } from "@beep/repo-cli/test/Quality"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(lintPolicyAffectedTargetsFromDryRun('{"tasks":[]}')))
 * ```
 *
 * @param json - Turbo's dry-run JSON document.
 * @returns Sorted, de-duplicated package directories per target task.
 * @category utilities
 * @since 0.0.0
 */
export const lintPolicyAffectedTargetsFromDryRun = Effect.fn("LintPolicyTargets.fromDryRun")(function* (json: string) {
  const dryRun = yield* decodeDryRun(json).pipe(
    QualityTaskConfigurationError.mapError("Turbo emitted an invalid dry-run plan for the lint policy targets.")
  );
  return LintPolicyAffectedTargets.make({
    deprecatedApis: directoriesFor(dryRun, "lint:deprecated-apis"),
  });
});
