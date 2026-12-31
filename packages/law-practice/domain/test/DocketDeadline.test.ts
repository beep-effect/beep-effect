import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import * as Intake from "@beep/intake-domain"
import * as Legacy from "@beep/law-practice-domain/values/DocketDeadline"

for (const [name, original, current] of [
  ["DocketCategory", Legacy.DocketCategory, Intake.DocketCategory],
  ["DocketDueDate", Legacy.DocketDueDate, Intake.DocketDueDate],
  ["DocketDueDateBasis", Legacy.DocketDueDateBasis, Intake.DocketDueDateBasis],
  ["DocketDueDateCandidates", Legacy.DocketDueDateCandidates, Intake.DocketDueDateCandidates],
  ["DocketReminderLadder", Legacy.DocketReminderLadder, Intake.DocketReminderLadder],
  ["DocketReminderRung", Legacy.DocketReminderRung, Intake.DocketReminderRung],
  ["DocketResponsePeriod", Legacy.DocketResponsePeriod, Intake.DocketResponsePeriod],
  ["DocketResponsePeriodUnit", Legacy.DocketResponsePeriodUnit, Intake.DocketResponsePeriodUnit]
] as const) {
  it(`preserves the original ${name} schema and stored name`, () => {
    const path = `law-practice-domain/values/DocketDeadline/DocketDeadline.model/${name}`
    expect(original).toBe(current)
    expect(S.resolveAnnotations(original)).toMatchObject({
      identifier: `@beep/${path}`,
      schemaId: Symbol.for(`@beep/${path}`),
      iri: `https://beep-effect.com/ns/${path}`,
      curie: `beep:${path}`,
      title: name
    })
  })
}

it.effect("round-trips a stored deadline with both candidate dates through Intake and the original entry point", () =>
  Effect.gen(function* () {
    const wire = { basis: "earlier-of-differing", computed: "2028-02-29", stated: "2028-03-01", date: "2028-02-29" }
    const due = yield* S.decodeUnknownEffect(Intake.DocketDueDate)(wire)
    expect(Legacy.docketDatesDiffer(due)).toBe(true)
    const encoded = yield* S.encodeEffect(Legacy.DocketDueDate)(due)
    expect(encoded).toEqual(wire)
  })
)
