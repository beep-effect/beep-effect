import { expect, it } from "@effect/vitest"
import * as S from "effect/Schema"

import { CalendarDate as RootDate } from "@beep/law-practice-domain"
import { CalendarDate as LegacyDate } from "@beep/law-practice-domain/values"
import { CalendarDate } from "@beep/shared-domain"

it("keeps the legacy calendar schema identity at both practice entry points", () => {
  expect(RootDate).toBe(CalendarDate)
  expect(LegacyDate).toBe(CalendarDate)
  expect(S.resolveAnnotations(CalendarDate)).toMatchObject({
    identifier: "@beep/law-practice-domain/values/CalendarDate/CalendarDate.model/CalendarDate"
  })
})
