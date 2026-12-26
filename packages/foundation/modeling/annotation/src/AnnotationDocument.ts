/**
 * The kind-independent view of an annotation document over one text capture.
 *
 * **Details**
 *
 * A document holds its capture (`text`), an anchors table keyed by occurrence
 * id, an annotations table keyed by annotation id, and attribution keyed by
 * annotation id with one {@link Generation} per activity.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $AnnotationId } from "@beep/identity/packages";
import { Anchored, OccurrenceId } from "@beep/text/Occurrence";
import { SourceTextIdentity } from "@beep/text/SourceTextIdentity";
import * as S from "effect/Schema";
import { AnnotationId, AnnotationTargets } from "./AnnotationId.ts";
import { Generation } from "./Generation.ts";

const $I = $AnnotationId.create("AnnotationDocument");

const annotationDocumentView = S.Struct({
  text: SourceTextIdentity,
  anchors: S.HashMap(OccurrenceId, Anchored),
  annotations: S.HashMap(AnnotationId, S.Struct({ _tag: S.String, targets: AnnotationTargets, body: S.Unknown })),
  attribution: S.HashMap(AnnotationId, S.HashSet(Generation)),
}).pipe(
  $I.annoteSchema("AnnotationDocumentView", {
    description: "The kind-independent view of an annotation document over one text capture.",
  })
);

/**
 * The view every annotation document satisfies: annotations are read as
 * `{ _tag, targets, body }` with the body unread.
 *
 * **Gotchas**
 *
 * Only the type is exported, not a schema: a branded schema would be
 * nominal, and no caller-owned document would satisfy it.
 *
 * **Example** (Read the capture of a document)
 *
 * ```ts
 * import type { AnnotationDocumentView } from "@beep/annotation/AnnotationDocument"
 *
 * const scopeOf = (document: AnnotationDocumentView) => document.text.scopeRef
 * console.log(typeof scopeOf)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type AnnotationDocumentView = typeof annotationDocumentView.Type;
