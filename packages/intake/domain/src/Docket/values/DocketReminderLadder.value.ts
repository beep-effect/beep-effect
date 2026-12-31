import * as S from "effect/Schema"

import { LocalDateFromString } from "@beep/schema/LocalDate"
import { StoredDeadlineIdentity } from "@beep/shared-domain/identity/StoredIdentity"

import { PositiveCount } from "./PositiveCount.value.ts"

/**
 * One reminder of a ladder: its distance from the due date and its own date.
 *
 * **Example** (Make a rung)
 *
 * ```ts
 * import { DocketReminderRung } from "@beep/intake-domain";
 * import { LocalDate } from "@beep/schema/LocalDate";
 *
 * const rung = DocketReminderRung.make({ date: LocalDate.make({ year: 2030, month: 4, day: 8 }), daysBefore: 7 });
 * console.log(rung.daysBefore); // 7
 * ```
 *
 * @category value-objects
 */
export class DocketReminderRung extends S.Opaque<DocketReminderRung, { readonly brand: unique symbol }>()(
  S.Struct({
    date: LocalDateFromString.annotateKey({ description: "The day the reminder falls on." }),
    daysBefore: PositiveCount.annotateKey({ description: "How many days before the due date it falls." })
  }).annotate({
    description: "One reminder of a docket reminder ladder.",
    ...StoredDeadlineIdentity.DocketReminderRung
  })
) {}

/**
 * **Example** (Count the rungs)
 *
 * ```ts
 * import { docketReminderLadder } from "@beep/intake-domain";
 * import { LocalDate } from "@beep/schema/LocalDate";
 *
 * const ladder = docketReminderLadder(
 *   LocalDate.make({ year: 2030, month: 4, day: 15 }),
 *   LocalDate.make({ year: 2030, month: 4, day: 5 })
 * );
 * console.log(ladder.rungs.length, ladder.truncated); // 2 true
 * ```
 *
 * @category value-objects
 */
export class DocketReminderLadder extends S.Opaque<DocketReminderLadder, { readonly brand: unique symbol }>()(
  S.Struct({
    rungs: S.Array(DocketReminderRung).annotateKey({
      description: "Reminders still ahead, furthest from the due date first."
    }),
    truncated: S.Boolean.annotateKey({
      description: "Whether a reminder was left out because its day is today or already past."
    })
  }).annotate({
    description: "The reminders placed ahead of one docket due date.",
    ...StoredDeadlineIdentity.DocketReminderLadder
  })
) {}
