/**
 * The typed failure the commands end with, and its exit code.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $PracticeServiceId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import * as Runtime from "effect/Runtime";
import * as S from "effect/Schema";
import type { DocketIntakeError, DocketModelAccessError } from "@beep/law-practice-use-cases/DocketIntake";

const $I = $PracticeServiceId.create("Errors");

const PracticeServiceFailureKind = LiteralKit(["failed", "refused", "stopped", "throttled"]).pipe(
  $I.annoteSchema("PracticeServiceFailureKind", {
    description:
      "A command is refused when it may not do what was asked, throttled when Graph rate-limits it, stopped when every loop of `serve` has ended, and failed for other failures.",
  })
);

/**
 * Why a command ended without doing its work: `refused`, `throttled`,
 * `stopped` or `failed`.
 *
 * **Example** (Type a failure kind)
 *
 * ```ts
 * import type { PracticeServiceFailureKind } from "@/Errors"
 *
 * const kind: PracticeServiceFailureKind = "throttled"
 * console.log(kind)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type PracticeServiceFailureKind = typeof PracticeServiceFailureKind.Type;

/**
 * Process exit code of a failure kind: 1 for `failed`, 2 for `refused`, 3 for
 * `throttled` and 4 for `stopped`.
 *
 * **Example** (Read the exit code of a refusal)
 *
 * ```ts
 * import { practiceServiceExitCode } from "@/Errors"
 *
 * console.log(practiceServiceExitCode("refused")) // 2
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const practiceServiceExitCode: (kind: PracticeServiceFailureKind) => number = PracticeServiceFailureKind.match({
  failed: () => 1,
  refused: () => 2,
  stopped: () => 4,
  throttled: () => 3,
});

/**
 * Failure of one command. Its message is made of ids, stage names and
 * technical labels only, so it is safe to log.
 *
 * **Example** (Refuse an unconfirmed undo)
 *
 * ```ts
 * import { PracticeServiceCommandError } from "@/Errors"
 *
 * console.log(PracticeServiceCommandError.refused("undo writes; pass --yes").kind) // "refused"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class PracticeServiceCommandError extends S.TaggedError<
  PracticeServiceCommandError,
  { readonly brand: unique symbol }
>($I`PracticeServiceCommandError`)(
  "PracticeServiceCommandError",
  {
    kind: PracticeServiceFailureKind.annotateKey({
      description: "Whether the command was refused, throttled, stopped or failed.",
    }),
    message: S.NonEmptyString.annotateKey({ description: "Diagnostic made of ids, stages and labels only." }),
  },
  $I.annote("PracticeServiceCommandError", {
    description: "A practice service command was refused, throttled, stopped or failed.",
  })
) {
  /**
   * The exit code the process ends with for this failure.
   *
   * @category getters
   * @since 0.0.0
   */
  override get [Runtime.errorExitCode](): number {
    return practiceServiceExitCode(this.kind);
  }

  /**
   * The refusal of a write the operator did not confirm, or of a `serve` with
   * nothing switched on.
   *
   * @category constructors
   * @since 0.0.0
   */
  static readonly refused = (message: string): PracticeServiceCommandError =>
    PracticeServiceCommandError.make({ kind: "refused", message });

  /**
   * A failure that is not a pipeline error, such as an unknown run id.
   *
   * @category constructors
   * @since 0.0.0
   */
  static readonly failed = (message: string): PracticeServiceCommandError =>
    PracticeServiceCommandError.make({ kind: "failed", message });

  /**
   * The end of `serve` after every loop that is switched on has stopped.
   *
   * @category constructors
   * @since 0.0.0
   */
  static readonly stopped = (message: string): PracticeServiceCommandError =>
    PracticeServiceCommandError.make({ kind: "stopped", message });

  /**
   * A pipeline or adapter failure; `throttled` when Graph refused with a rate limit.
   *
   * @category constructors
   * @since 0.0.0
   */
  static readonly fromIntake = (error: DocketIntakeError): PracticeServiceCommandError =>
    PracticeServiceCommandError.make({
      kind: error.cause === "throttled" ? "throttled" : "failed",
      message: `stage ${error.stage}: ${error.cause}`,
    });

  /**
   * A model that refused the key or could not be reached before the cycle.
   *
   * @category constructors
   * @since 0.0.0
   */
  static readonly fromModelAccess = (error: DocketModelAccessError): PracticeServiceCommandError =>
    PracticeServiceCommandError.make({ kind: "failed", message: `model ${error.problem}: ${error.cause}` });
}
