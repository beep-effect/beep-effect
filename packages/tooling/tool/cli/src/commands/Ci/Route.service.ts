/**
 * Service contracts of the verification route: the change classifier.
 * Its implementation lives in `RouteClassify.ts` and is provided as a layer;
 * nothing here runs a command.
 *
 * @since 0.0.0
 */
import { $RepoCliId } from "@beep/identity/packages";
import * as Context from "effect/Context";
import * as S from "effect/Schema";
import type * as Effect from "effect/Effect";
import type { ChangeSet, RouteError } from "./Route.schemas.ts";

const $I = $RepoCliId.create("commands/Ci/Route.service");

/**
 * What the classifier reads: a repository root and the two commits whose
 * diff it classifies (`base` is the merge base, `head` the change).
 *
 * **Example** (Classify the working head against its merge base)
 *
 * ```ts import.meta.vitest name="Classify the working head against its merge base"
 * import { ClassifyInput } from "@beep/repo-cli/commands/Ci"
 *
 * const input = ClassifyInput.make({ repoRoot: "/repo", base: "aaaa", head: "HEAD" })
 * input.head // => "HEAD"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ClassifyInput extends S.Opaque<ClassifyInput, { readonly brand: unique symbol }>()(
  S.Struct({
    repoRoot: S.NonEmptyString,
    base: S.NonEmptyString,
    head: S.NonEmptyString,
  }).pipe(
    $I.annoteSchema("ClassifyInput", {
      description: "Repository root and the base and head commits whose diff is classified.",
    })
  )
) {}

/**
 * Contract of the change classifier: a total function from a commit range to
 * a {@link ChangeSet}.
 *
 * @category services
 * @since 0.0.0
 */
export interface ChangeClassifierShape {
  /** Classify every changed path between `base` and `head`; unclassifiable hunks are `unknown`, never a failure. */
  readonly classify: (input: ClassifyInput) => Effect.Effect<ChangeSet, RouteError>;
}

/**
 * The change classifier service.
 *
 * **Example** (Read the service)
 *
 * ```ts import.meta.vitest name="Read the service"
 * import { ChangeClassifier } from "@beep/repo-cli/commands/Ci"
 * import * as Effect from "effect/Effect"
 *
 * const program = Effect.gen(function* () {
 *   const classifier = yield* ChangeClassifier
 *   return typeof classifier.classify
 * })
 * Effect.isEffect(program) // => true
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class ChangeClassifier extends Context.Service<ChangeClassifier, ChangeClassifierShape>()(
  $I`ChangeClassifier`
) {}
