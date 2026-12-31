import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import * as Intake from "@beep/intake-domain"

for (const [name, current] of [
  ["DocketCategory", Intake.DocketCategory],
  ["DocketDueDate", Intake.DocketDueDate],
  ["DocketDueDateBasis", Intake.DocketDueDateBasis],
  ["DocketDueDateCandidates", Intake.DocketDueDateCandidates],
  ["DocketReminderLadder", Intake.DocketReminderLadder],
  ["DocketReminderRung", Intake.DocketReminderRung],
  ["DocketResponsePeriod", Intake.DocketResponsePeriod],
  ["DocketResponsePeriodUnit", Intake.DocketResponsePeriodUnit]
] as const) {
  it(`preserves the original ${name} schema and stored name`, () => {
    const path = `law-practice-domain/values/DocketDeadline/DocketDeadline.model/${name}`
    expect(S.resolveAnnotations(current)).toMatchObject({
      identifier: `@beep/${path}`,
      schemaId: Symbol.for(`@beep/${path}`),
      iri: `https://beep-effect.com/ns/${path}`,
      curie: `beep:${path}`,
      title: name
    })
  })
}

it.effect("round-trips a stored deadline with both candidate dates through Intake", () =>
  Effect.gen(function* () {
    const wire = { basis: "earlier-of-differing", computed: "2028-02-29", stated: "2028-03-01", date: "2028-02-29" }
    const due = yield* S.decodeUnknownEffect(Intake.DocketDueDate)(wire)
    expect(Intake.docketDatesDiffer(due)).toBe(true)
    const encoded = yield* S.encodeEffect(Intake.DocketDueDate)(due)
    expect(encoded).toEqual(wire)
  })
)
