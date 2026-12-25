/**
 * The conclusions GitHub accepts for a check run.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $GithubId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema/LiteralKit";

const $I = $GithubId.create("CheckRun");

/**
 * **Example** (Decode a neutral literal)
 *
 * ```ts
 * import { CheckConclusion } from "@beep/github/CheckRun";
 * import * as S from "effect/Schema";
 *
 * console.log(S.decodeSync(CheckConclusion)("neutral")) // neutral
 * ```
 *
 * @public
 * @category schemas
 * @since 0.0.0
 */
export const CheckConclusion = LiteralKit([
  "success",
  "failure",
  "neutral",
  "cancelled",
  "timed_out",
  "action_required",
  "skipped",
]).pipe($I.annoteSchema("CheckConclusion", { description: "How a check run finished." }));

/**
 * @public
 * @category type-level
 * @since 0.0.0
 */
export type CheckConclusion = typeof CheckConclusion.Type;
