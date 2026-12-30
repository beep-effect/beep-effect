import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"
import * as Str from "effect/String"
import * as Digest from "effect/crypto/Digest"

import type { ReviewSubmission } from "@beep/intake-domain"
import { SubmissionFailed } from "@beep/intake-domain"
import { QuestionOptions } from "@beep/review-contract"

type Request = Parameters<ReviewSubmission["Service"]["submit"]>[0][number]
type Draft = Request["draft"]
type Change = Draft["changes"][number]

const manual: Readonly<Record<Draft["reason"], string>> = {
  "no-usable-date": "I'll find the date and enter it",
  "due-date-past": "I'll handle the missed date",
  "agents-disagree": "Neither date; I'll enter it",
  "processing-failed": "I'll read the message and enter it",
  "flagged-low-confidence": "I'll check it and enter it",
  "flagged-max-rounds": "I'll check it and enter it",
  "deterministic-failure": "I'll check the message and enter it"
}
const sourcePhrase: Readonly<Record<Change["source"], string>> = {
  stated: "the date the message states",
  computed: "computed from the mailing date",
  extractor: "the first reader's date",
  reviewer: "the second reader's date",
  tracked: "the date on the docket sheet"
}
const months = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December"
]
const changeOption = ({ date, source, title, eventId }: Change): (typeof QuestionOptions.Encoded)[number] => ({
  optionId: `use-${date.toISOString()}`,
  label: `Use ${A.getUnsafe(months, date.month - 1)} ${date.day}, ${date.year}, ${sourcePhrase[source]}`,
  write: { kind: "calendar-date", title, dueOn: date.toISOString(), eventId }
})
const encoder = new TextEncoder()
const validate = S.decodeEffect(QuestionOptions)

/** Keep prior answers attached to their question and its ordered choices.
 *
 * **Gotchas**
 *
 * The stored identity uses the first 32 hexadecimal digits of the message digest.
 * Calendar proposals remain inert until the host authorizes a write.
 *
 * @category adapters
 */
export const questionOptions = Effect.fn("IntakeHost.questionOptions")(function* ({ messageId, draft }: Request) {
  const crypto = yield* Digest.Digest
  const digest = yield* crypto.digestHex(Digest.sha256, encoder.encode(messageId))
  const dismissal = draft.alternatives[1]
  const options = yield* validate([
    ...A.map(draft.changes, changeOption),
    { optionId: "handle-myself", label: manual[draft.reason] },
    {
      optionId: dismissal,
      label: dismissal === "already-handled" ? "Already handled" : "Not a deadline"
    }
  ]).pipe(Effect.mapError(() => SubmissionFailed.make({ stage: "translate" })))
  return { itemId: `docket-intake:${draft.reason}:${Str.slice(0, 32)(digest)}`, options }
})
