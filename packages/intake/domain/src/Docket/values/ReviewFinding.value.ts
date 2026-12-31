import * as S from "effect/Schema"

import { LiteralKit } from "@beep/schema/LiteralKit"
import { StoredFindingIdentity } from "@beep/shared-domain/identity/StoredIdentity"

/**
 * **Example** (Guard a severity)
 *
 * ```ts
 * import { ReviewFindingSeverity } from "@beep/intake-domain";
 *
 * console.log(ReviewFindingSeverity.is.P0("P0")); // true
 * ```
 *
 * @category value-objects
 */
export const ReviewFindingSeverity = LiteralKit(["P0", "P1", "P2", "P3"]).annotate({
  description: "Severity of a critic finding; P0 and P1 would put a wrong date or matter on the calendar.",
  ...StoredFindingIdentity.ReviewFindingSeverity
})

/**
 * **Example** (Type a severity)
 *
 * ```ts
 * import type { ReviewFindingSeverity } from "@beep/intake-domain";
 *
 * const severity: ReviewFindingSeverity = "P2";
 * console.log(severity);
 * ```
 *
 * @category value-objects
 */
export type ReviewFindingSeverity = typeof ReviewFindingSeverity.Type

/**
 * **Example** (Guard a field)
 *
 * ```ts
 * import { ReviewField } from "@beep/intake-domain";
 *
 * console.log(ReviewField.is["mail-date"]("mail-date")); // true
 * ```
 *
 * @category value-objects
 */
export const ReviewField = LiteralKit([
  "classification",
  "title",
  "mail-date",
  "response-period",
  "stated-due-date",
  "due-date",
  "matter-references",
  "source-document"
]).annotate({
  description: "A field of a docket entry that a review can dispute.",
  ...StoredFindingIdentity.ReviewField
})

/**
 * **Example** (Type a field)
 *
 * ```ts
 * import type { ReviewField } from "@beep/intake-domain";
 *
 * const field: ReviewField = "due-date";
 * console.log(field);
 * ```
 *
 * @category value-objects
 */
export type ReviewField = typeof ReviewField.Type

/**
 * **Example** (Make a finding)
 *
 * ```ts
 * import { ReviewFinding } from "@beep/intake-domain";
 *
 * const finding = ReviewFinding.make({ field: "title", reason: "The title names no date type.", severity: "P3" });
 * console.log(finding.severity); // "P3"
 * ```
 *
 * @category value-objects
 */
export class ReviewFinding extends S.Opaque<ReviewFinding, { readonly brand: unique symbol }>()(
  S.Struct({
    field: ReviewField.annotateKey({ description: "The field the finding is about." }),
    reason: S.NonEmptyString.annotateKey({
      description: "One sentence on what is wrong, without the value the critic read."
    }),
    severity: ReviewFindingSeverity.annotateKey({ description: "How serious the finding is." })
  }).annotate({
    description: "One problem the critic found with the extractor's entry.",
    ...StoredFindingIdentity.ReviewFinding
  })
) {}

/**
 * A critic finding without its reason: the field and the severity only.
 *
 * **Example** (Make a finding trace)
 *
 * ```ts
 * import { ReviewFindingTrace } from "@beep/intake-domain";
 *
 * console.log(ReviewFindingTrace.make({ field: "due-date", severity: "P1" }).severity); // "P1"
 * ```
 *
 * @category value-objects
 */
export class ReviewFindingTrace extends S.Opaque<ReviewFindingTrace, { readonly brand: unique symbol }>()(
  S.Struct({
    field: ReviewField.annotateKey({ description: "The field the finding is about." }),
    severity: ReviewFindingSeverity.annotateKey({ description: "How serious the finding is." })
  }).annotate({ description: "A critic finding without its reason text.", ...StoredFindingIdentity.ReviewFindingTrace })
) {}
