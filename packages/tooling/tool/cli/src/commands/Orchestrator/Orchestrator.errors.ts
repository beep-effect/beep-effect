/**
 * The refusal of the orchestrator commands.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as S from "effect/Schema"

import { $RepoCliId } from "../../internal/RepoCliId.ts"

const $I = $RepoCliId.create("commands/Orchestrator/Orchestrator.errors")

/**
 * **Details**
 *
 * The program's runtime prints the message and exits 1.
 *
 * **Example** (Refuse a change)
 *
 * ```ts import.meta.vitest name="Refuse a change"
 * import { OrchestratorError } from "@beep/repo-cli/commands/Orchestrator/Orchestrator.errors"
 *
 * const error = OrchestratorError.make({ message: "Another session changed the role first." })
 * error.message // => "Another session changed the role first."
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class OrchestratorError extends S.TaggedError<OrchestratorError, { readonly brand: unique symbol }>(
  $I`OrchestratorError`
)(
  "OrchestratorError",
  { message: S.String },
  $I.annoteError<OrchestratorError>("OrchestratorError", {
    description: "The orchestrator role was not read or not changed. The message says why and what to do."
  })
) {}
