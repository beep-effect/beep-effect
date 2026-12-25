/**
 * Annotation and run-entity identity: the two content hashes of an annotation
 * document and the target set an annotation carries.
 *
 * **Details**
 *
 * An {@link AnnotationId} names an annotation's target set, kind and body. The
 * target set encodes as its ascending member array, so the id ignores target
 * order and duplication. A {@link RunEntityId} names one (content, activity)
 * pair: the run-specific entity one activity generated.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $AnnotationId } from "@beep/identity/packages";
import { CanonicalHashSet } from "@beep/schema/CanonicalHashSet";
import { ContentHash } from "@beep/schema/ContentHash";
import { OccurrenceId } from "@beep/text/Occurrence";
import * as HashSet from "effect/HashSet";
import * as S from "effect/Schema";

const $I = $AnnotationId.create("AnnotationId");

/**
 * Content id of one annotation, encoded `sha256:<64 hex>`. Attribution is
 * outside it: two activities that read the same content mint the same id.
 *
 * **Example** (Check an annotation id)
 *
 * ```ts import.meta.vitest name="Check an annotation id"
 * import { AnnotationId } from "@beep/annotation/AnnotationId"
 * import * as S from "effect/Schema"
 *
 * S.is(AnnotationId)("sha256:8a816f6d07f571cb31aba23d9650d0cb67c72ce6832c12b6c89f388b6fd9ddb9") // => true
 * S.is(AnnotationId)("8a816f6d") // => false
 * ```
 *
 * @category identifiers
 * @since 0.0.0
 */
export const AnnotationId = ContentHash.pipe(
  S.brand("AnnotationId"),
  $I.annoteSchema("AnnotationId", {
    description: "Content hash of one annotation: its target set, kind IRI and encoded body.",
  })
);

/**
 * **Example** (Annotate an annotation id)
 *
 * ```ts
 * import { AnnotationId } from "@beep/annotation/AnnotationId"
 *
 * const id: AnnotationId = AnnotationId.make(
 *   "sha256:8a816f6d07f571cb31aba23d9650d0cb67c72ce6832c12b6c89f388b6fd9ddb9"
 * )
 * console.log(id)
 * ```
 *
 * @category identifiers
 * @since 0.0.0
 */
export type AnnotationId = typeof AnnotationId.Type;

/**
 * Id of the run-specific entity one activity generated for one annotation
 * content, encoded `sha256:<64 hex>`. It carries its own brand, so it never
 * stands in for the content id.
 *
 * **Example** (Check a run-entity id)
 *
 * ```ts import.meta.vitest name="Check a run-entity id"
 * import { RunEntityId } from "@beep/annotation/AnnotationId"
 * import * as S from "effect/Schema"
 *
 * S.is(RunEntityId)("sha256:e1303854ed5d9fddcba55d0d0ae4e4dd5d9ca20c4e4738e0ba643f5696575acd") // => true
 * ```
 *
 * @category identifiers
 * @since 0.0.0
 */
export const RunEntityId = ContentHash.pipe(
  S.brand("RunEntityId"),
  $I.annoteSchema("RunEntityId", {
    description: "Content hash of one (annotation content, activity) pair: the generated run entity.",
  })
);

/**
 * **Example** (Annotate a run-entity id)
 *
 * ```ts
 * import { RunEntityId } from "@beep/annotation/AnnotationId"
 *
 * const run: RunEntityId = RunEntityId.make(
 *   "sha256:e1303854ed5d9fddcba55d0d0ae4e4dd5d9ca20c4e4738e0ba643f5696575acd"
 * )
 * console.log(run)
 * ```
 *
 * @category identifiers
 * @since 0.0.0
 */
export type RunEntityId = typeof RunEntityId.Type;

/**
 * The target set of an annotation: a non-empty `HashSet` of occurrence ids,
 * encoded as the ascending array of its members.
 *
 * **Details**
 *
 * Decoding takes an array in any order with repeats; encoding sorts and
 * deduplicates it, so one set has one array.
 *
 * **Example** (Decode targets in any order)
 *
 * ```ts import.meta.vitest name="Decode targets in any order"
 * import { AnnotationTargets } from "@beep/annotation/AnnotationId"
 * import * as S from "effect/Schema"
 *
 * const b = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
 * const a = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
 * const targets = S.decodeUnknownSync(AnnotationTargets)([b, a, b])
 * S.encodeSync(AnnotationTargets)(targets).join(" ") === `${a} ${b}` // => true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const AnnotationTargets = CanonicalHashSet(OccurrenceId)
  .check(
    S.makeFilter(
      (targets: HashSet.HashSet<OccurrenceId>) => !HashSet.isEmpty(targets),
      $I.annote("AnnotationTargetsNonEmpty", {
        title: "Annotation Targets Non-Empty",
        description: "A standoff annotation targets at least one occurrence.",
        message: "Expected at least one target.",
      })
    )
  )
  .pipe(
    $I.annoteSchema("AnnotationTargets", {
      description: "The non-empty occurrence set an annotation targets, encoded ascending.",
    })
  );
