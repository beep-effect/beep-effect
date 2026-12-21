/**
 * The Nix-only pre-toolchain runner and its shared lane plan.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { failWithReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import { QualityTaskStep, runToExit } from "@beep/repo-cli-kit/process/StepExec";
import { findRepoRoot } from "@beep/repo-utils/Root";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Str from "effect/String";
import { CiCommandError, reportCiCommandError } from "./Ci.errors.ts";
import {
  CiLaneRecorder,
  CiLaneRecordingRequest,
  CiLaneSelfCommand,
  currentCiLaneProcess,
  recordCiLaneStep,
} from "./CiLaneRecording.ts";

/**
 * The same Nix commands for the full lane and the pre-toolchain runner.
 *
 * **Example** (Read the flake check arguments)
 *
 * ```ts
 * import { ciNixSteps } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(ciNixSteps("/repo")[0]?.args)
 * ```
 *
 * @param repoRoot - Checkout containing the flake.
 * @returns Both commands in lane execution order.
 * @category utilities
 * @since 0.0.0
 */
export const ciNixSteps = (repoRoot: string): ReadonlyArray<QualityTaskStep> => [
  QualityTaskStep.make({
    label: "ci:nix:flake-check",
    command: "nix",
    args: ["--option", "warn-dirty", "false", "flake", "check", "--all-systems"],
    cwd: repoRoot,
  }),
  QualityTaskStep.make({
    label: "ci:nix:dev-shell",
    command: "nix",
    args: ["--option", "warn-dirty", "false", "develop", "--command", "echo", "Dev shell OK"],
    cwd: repoRoot,
  }),
];

const runNixSteps = Effect.fn("CiNix.runNixSteps")(function* (repoRoot: string) {
  const statuses = yield* Effect.forEach(
    ciNixSteps(repoRoot),
    Effect.fnUntraced(function* (step) {
      yield* Console.log(`[ci] ${step.label}: ${A.join([step.command, ...step.args], " ")}`);
      return yield* runToExit({ ...step, stdio: "inherit" }).pipe(
        CiCommandError.mapError(`Failed to spawn ${step.label}.`),
        Effect.catchTag("CiCommandError", (error) => Console.error(error.message).pipe(Effect.as(1)))
      );
    }),
    { concurrency: 1 }
  );
  const failed = A.findFirst(statuses, (status) => status !== 0);
  if (O.isSome(failed)) {
    return yield* failWithReportedExit("Nix checks failed", failed.value);
  }
});

/**
 * Run the Nix lane without the installed JavaScript workspace.
 *
 * **Details**
 * On a hosted runner the existing lane recorder invokes this executable as
 * its recorded child, preserving root gate records on both red and green.
 * The compiled executable supplies the recorder and all its dependencies.
 *
 * **Example** (Inspect the command)
 *
 * ```ts
 * import { ciNixCommand } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(ciNixCommand.name) // "nix"
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const ciNixCommand = Command.make(
  "nix",
  {},
  Effect.fnUntraced(
    function* () {
      const repoRoot = yield* findRepoRoot().pipe(CiCommandError.mapError("Failed to locate repository root."));
      const current = yield* currentCiLaneProcess;
      if (O.contains(current.githubActions, "true") && O.isNone(current.recorded)) {
        const entry = yield* Effect.fromOption(A.get(current.argv, 1), () =>
          CiCommandError.make({ message: "Missing Nix command entrypoint." })
        );
        return yield* recordCiLaneStep(
          CiLaneRecordingRequest.make({
            repoRoot,
            lane: "nix",
            self: CiLaneSelfCommand.make({
              command: current.execPath,
              args: Str.startsWith("/$bunfs/")(entry) ? ["ci", "nix"] : [entry, "ci", "nix"],
            }),
          })
        );
      }
      return yield* runNixSteps(repoRoot);
    },
    Effect.catchTag("CiCommandError", reportCiCommandError)
  )
).pipe(
  Command.withDescription("Run and record the Nix checks without a workspace install"),
  Command.provide(Layer.merge(CiLaneRecorder.layer, SecureRandom.layerWebCrypto))
);
