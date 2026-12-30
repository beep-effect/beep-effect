import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"
import * as Digest from "effect/crypto/Digest"

import { DeadlineReview, draftQuestion } from "@beep/intake-domain"
import { questionEvidence, questionOptions } from "@beep/intake-host"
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

it.effect("keeps email, entry, matter, flags, dated sources and review rounds in display order", () =>
  Effect.gen(function* () {
    const review = yield* decode({
      ...entry,
      reason: "agents-disagree",
      candidateDates: [
        { date: "2028-03-01", source: "computed" },
        { date: "2028-02-29", source: "stated" }
      ],
      context: {
        subject: "  Response\n  due ",
        sender: "sender@example.test",
        receivedDate: "2028-02-28",
        messageLink: " message ",
        entryLink: "entry",
        matter: "Ambiguous",
        flags: ["matter-ambiguous"],
        review: { rounds: 1, maxRounds: 3 }
      }
    })
    const evidence = questionEvidence(draftQuestion(review))
    expect(evidence.text).toBe(
      'The two readers of the email "Response due" found different deadlines. Which date is right?'
    )
    expect(evidence.details).toEqual([
      'The email is "Response due" from sender@example.test, received February 28, 2028.',
      "Open the email in Outlook: message",
      "Its needs-review calendar entry: entry",
      "Matter: Ambiguous",
      "The message matches more than one matter."
    ])
    expect(evidence.dates).toEqual([
      "The message states February 29, 2028.",
      "Computed from the mailing date: March 1, 2028."
    ])
    expect(evidence.rounds).toMatchObject({ value: "The automated review ran 1 of 3 rounds." })
  })
)

it.effect("handles old records and a receipt date without a displayable sender or subject", () =>
  Effect.gen(function* () {
    const old = yield* decode({ ...entry, reason: "processing-failed" })
    const missing = questionEvidence(draftQuestion(old))
    expect(missing.details).toEqual(["The message is on the calendar as a needs-review entry."])
    expect(missing.text).toContain("reading a message")
    const dated = yield* decode({
      ...entry,
      reason: "agents-disagree",
      context: { flags: [], subject: "  ", receivedDate: "2028-02-29" }
    })
    const evidence = questionEvidence(draftQuestion(dated))
    expect(evidence.details[0]).toBe("The email was received February 29, 2028.")
    expect(evidence.text).toContain("a docket message")
  })
)
