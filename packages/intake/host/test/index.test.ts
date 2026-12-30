import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"
import * as Digest from "effect/crypto/Digest"

import { DeadlineReview, draftQuestion } from "@beep/intake-domain"
import { questionOptions } from "@beep/intake-host"
import { QuestionOptions } from "@beep/review-contract"

const decode = S.decodeEffect(DeadlineReview)
const messageId = "mail-1"
const entry = { eventId: "entry", candidateDates: [] }

it.layer(Digest.layerWebCrypto)("Review choices", (it) => {
  it.effect("keeps the stored identity and calendar target for a repeated date", () =>
    Effect.gen(function* () {
      const review = yield* decode({
        ...entry,
        reason: "agents-disagree",
        candidateDates: [
          { date: "2028-02-29", source: "computed" },
          { date: "2028-02-29", source: "stated" }
        ]
      })
      const draft = draftQuestion(review)
      const question = yield* questionOptions({ messageId, draft })
      expect(question.itemId).toBe("docket-intake:agents-disagree:7351e9b97cd1a7b7da6fa9d1ca1401d1")
      const options = yield* S.encodeEffect(QuestionOptions)(question.options)
      expect(options).toEqual([
        {
          optionId: "use-2028-02-29",
          label: "Use February 29, 2028, computed from the mailing date",
          write: { kind: "calendar-date", title: "Docket deadline", dueOn: "2028-02-29", eventId: "entry" }
        },
        { optionId: "handle-myself", label: "Neither date; I'll enter it" },
        { optionId: "not-a-deadline", label: "Not a deadline" }
      ])
      const duplicate = yield* Effect.flip(
        questionOptions({ messageId, draft: { ...draft, changes: [...draft.changes, ...draft.changes] } })
      )
      expect(duplicate).toMatchObject({ _tag: "SubmissionFailed", stage: "translate" })
    })
  )
  it.effect("offers only non-writing choices for an overdue entry without candidates", () =>
    Effect.gen(function* () {
      const review = yield* decode({ ...entry, reason: "due-date-past" })
      const question = yield* questionOptions({ messageId, draft: draftQuestion(review) })
      const options = yield* S.encodeEffect(QuestionOptions)(question.options)
      expect(options).toEqual([
        { optionId: "handle-myself", label: "I'll handle the missed date" },
        { optionId: "already-handled", label: "Already handled" }
      ])
    })
  )
})
