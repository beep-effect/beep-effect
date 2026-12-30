import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as S from "effect/Schema"
import * as Str from "effect/String"
import * as Digest from "effect/crypto/Digest"

import type { EntryFlag, ReviewSubmission } from "@beep/intake-domain"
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
const longDate = (date: Change["date"]) => `${A.getUnsafe(months, date.month - 1)} ${date.day}, ${date.year}`

const changeOption = ({ date, source, title, eventId }: Change): (typeof QuestionOptions.Encoded)[number] => ({
  optionId: `use-${date.toISOString()}`,
  label: `Use ${longDate(date)}, ${sourcePhrase[source]}`,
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

const oneLine = (text: string) => Str.trim(Str.replace(/\s+/gu, " ")(text))
const shown = (value: O.Option<string>) => O.filter(O.map(value, oneLine), Str.isNonEmpty)
const prompt = (reason: Draft["reason"], subject: O.Option<string>) => {
  const named = O.map(subject, (title) => `the email "${title}"`)
  const message = O.getOrElse(named, () => "a message")
  const prompts: Readonly<Record<Draft["reason"], string>> = {
    "no-usable-date": `Docket intake found no date it could use in ${message}. What is the deadline?`,
    "due-date-past": `The due date docket intake found for ${message} has already passed. What should the calendar show?`,
    "agents-disagree": `The two readers of ${O.getOrElse(named, () => "a docket message")} found different deadlines. Which date is right?`,
    "processing-failed": `Docket intake could not finish reading ${message}. Is it a deadline, and when is it due?`,
    "flagged-low-confidence": `Docket intake is not confident about ${O.isSome(named) ? `the deadline in ${message}` : "a message's deadline"}. Which date is right?`,
    "flagged-max-rounds": `The docket review ran out of rounds before its readers agreed on a deadline${O.isSome(named) ? ` for ${message}` : ""}. Which date is right?`,
    "deterministic-failure": `The text docket intake quoted from ${message} does not match the ${O.isSome(named) ? "email" : "message"}. Which date is right?`
  }
  return prompts[reason]
}
const flags: Readonly<Record<typeof EntryFlag.Type, string>> = {
  "dates-differ": "The date the message states and the date computed from it differ.",
  "matter-ambiguous": "The message matches more than one matter.",
  "matter-suggested": "The matter was suggested, not matched exactly.",
  "matter-not-found": "No matter matches the message.",
  "matter-unverified": "The matter could not be verified.",
  "matter-lookup-failed": "The matter lookup failed.",
  "ladder-truncated": "Some reminders would fall before today and were not set.",
  "source-document-missing": "The source document was not attached to the message.",
  "due-date-past": "The due date is already past.",
  "junk-folder": "The message was found in Junk Email.",
  "deleted-folder": "The message was found in Deleted Items.",
  "tracked-date-differs": "The docket sheet tracks a different date for this matter.",
  "tracked-dates-unavailable": "The docket sheet could not be read."
}
const candidateText = ({ date, source }: Draft["evidence"][number]) => {
  const day = longDate(date)
  const facts: Readonly<Record<Change["source"], string>> = {
    stated: `The message states ${day}.`,
    computed: `Computed from the mailing date: ${day}.`,
    extractor: `The first reader found ${day}.`,
    reviewer: `The second reader found ${day}.`,
    tracked: `The docket sheet tracks ${day}.`
  }
  return facts[source]
}

/** Keep dated evidence separate so only those facts receive document references.
 * @category adapters
 */
export const questionEvidence = ({ reason, context, evidence }: Draft) => {
  const subject = shown(O.flatMap(context, (c) => c.subject))
  const sender = shown(O.flatMap(context, (c) => c.sender))
  const link = shown(O.flatMap(context, (c) => c.messageLink))
  const received = O.map(
    O.flatMap(context, (c) => c.receivedDate),
    (date) => `received ${longDate(date)}`
  )
  const named = A.join(
    A.getSomes([O.map(subject, (title) => `"${title}"`), O.map(sender, (from) => `from ${from}`)]),
    " "
  )
  const email = Str.isNonEmpty(named)
    ? O.some(`The email is ${A.join([named, ...O.toArray(received)], ", ")}.`)
    : O.map(received, (when) => `The email was ${when}.`)
  const entry = O.match(
    O.flatMap(context, (c) => c.entryLink),
    {
      onNone: () => "The message is on the calendar as a needs-review entry.",
      onSome: (url) => `Its needs-review calendar entry: ${url}`
    }
  )
  const matter = O.map(
    O.flatMap(context, (c) => c.matter),
    (name) => `Matter: ${name}`
  )
  const rounds = O.map(
    O.flatMap(context, (c) => c.review),
    (review) => `The automated review ran ${review.rounds} of ${review.maxRounds} rounds.`
  )
  return {
    text: prompt(reason, subject),
    details: [
      ...A.getSomes([email, O.map(link, (url) => `Open the email in Outlook: ${url}`)]),
      entry,
      ...O.toArray(matter),
      ...A.flatMap(O.toArray(context), (c) => A.map(c.flags, (flag) => flags[flag]))
    ],
    dates: A.map(evidence, candidateText),
    rounds
  }
}
