import * as S from "effect/Schema"

import { LiteralKit } from "@beep/schema/LiteralKit"
import { LocalDateFromString } from "@beep/schema/LocalDate"
import { StoredDeadlineIdentity } from "@beep/shared-domain/identity/StoredIdentity"

/**
 * **Details**
 *
 * - `stated`: only the message stated a date.
 * - `computed`: only the recomputation from the source document produced one.
 * - `agreed`: both exist and are the same day.
 * - `earlier-of-differing`: both exist and differ; the earlier one is used.
 *
 * **Example** (Guard a basis)
 *
 * ```ts
 * import { DocketDueDateBasis } from "@beep/intake-domain";
 *
 * console.log(DocketDueDateBasis.is.agreed("agreed")); // true
 * ```
 *
 * @category value-objects
 */
export const DocketDueDateBasis = LiteralKit(["stated", "computed", "agreed", "earlier-of-differing"]).annotate({
  description: "How a docket due date was arrived at from its two candidate dates.",
  ...StoredDeadlineIdentity.DocketDueDateBasis
})

/**
 * **Example** (Type a basis)
 *
 * ```ts
 * import type { DocketDueDateBasis } from "@beep/intake-domain";
 *
 * const basis: DocketDueDateBasis = "agreed";
 * console.log(basis);
 * ```
 *
 * @category value-objects
 */
export type DocketDueDateBasis = typeof DocketDueDateBasis.Type

const optionalDate = (description: string) => S.OptionFromOptionalKey(LocalDateFromString).annotateKey({ description })

/**
 * The date a docket entry goes on, with both candidate dates kept for display.
 *
 * **Example** (Read the basis of a resolved date)
 *
 * ```ts
 * import { DocketDueDateCandidates, resolveDocketDueDate } from "@beep/intake-domain";
 * import { LocalDate } from "@beep/schema/LocalDate";
 * import * as O from "effect/Option";
 *
 * const resolved = resolveDocketDueDate(DocketDueDateCandidates.make({
 *   computed: LocalDate.makeOption({ year: 2030, month: 4, day: 15 }),
 *   stated: LocalDate.makeOption({ year: 2030, month: 4, day: 16 })
 * }));
 * console.log(O.map(resolved, (due) => due.basis)); // Some("earlier-of-differing")
 * ```
 *
 * @category value-objects
 */
export class DocketDueDate extends S.Opaque<DocketDueDate, { readonly brand: unique symbol }>()(
  S.Struct({
    basis: DocketDueDateBasis.annotateKey({ description: "How the date was arrived at." }),
    computed: optionalDate("Date recomputed from the source document, when it could be."),
    date: LocalDateFromString.annotateKey({ description: "The date the entry goes on." }),
    stated: optionalDate("Date the message itself stated, when it stated one.")
  }).annotate({
    description: "The date a docket entry goes on, with both candidate dates.",
    ...StoredDeadlineIdentity.DocketDueDate
  })
) {}

/**
 * **Example** (Make candidates)
 *
 * ```ts
 * import { DocketDueDateCandidates } from "@beep/intake-domain";
 * import * as O from "effect/Option";
 *
 * const candidates = DocketDueDateCandidates.make({ computed: O.none(), stated: O.none() });
 * console.log(O.isNone(candidates.stated)); // true
 * ```
 *
 * @category value-objects
 */
export class DocketDueDateCandidates extends S.Opaque<DocketDueDateCandidates, { readonly brand: unique symbol }>()(
  S.Struct({
    computed: optionalDate("Date recomputed from the source document, when it could be."),
    stated: optionalDate("Date the message itself stated, when it stated one.")
  }).annotate({
    description: "The two candidate dates a docket due date is resolved from.",
    ...StoredDeadlineIdentity.DocketDueDateCandidates
  })
) {}
