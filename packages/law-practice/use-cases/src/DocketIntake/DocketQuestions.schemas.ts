/**
 * Docket question values: a docket intake outcome with the context needed to
 * turn a needs-review item into a question for the attorney.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import { DocketIntakeOutcome } from "@beep/intake-domain/Docket/values/DocketLedger.value"
import { DocketCandidateDate } from "@beep/intake-domain/Docket/values/TrackedDate.value"
import { SourceRef } from "@beep/law-practice-domain"
import { CalendarDate } from "@beep/shared-domain"

import { $LawPracticeUseCasesId } from "../internal/LawPracticeUseCasesId.ts"

const $I = $LawPracticeUseCasesId.create("DocketIntake/DocketQuestions.schemas")

const OptionalText = S.NonEmptyString.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone))

const OptionalDate = CalendarDate.pipe(S.OptionFromOptionalKey, S.withConstructorDefault(Effect.succeedNone))

/**
 * **Details**
 *
 * Every field is optional: a question shows the parts it has and leaves the
 * others out. The subject and the sender are never logged.
 *
 * **Example** (Name an email by its subject)
 *
 * ```ts
 * import { DocketQuestionEmail } from "@beep/law-practice-use-cases/DocketIntake"
 * import * as O from "effect/Option"
 *
 * const email = DocketQuestionEmail.make({ subject: O.some("Office action response") })
 * console.log(O.isSome(email.subject)) // true
 * ```
 *
 * @category models
 */
export class DocketQuestionEmail extends S.Opaque<DocketQuestionEmail, { readonly brand: unique symbol }>()(
  S.Struct({
    messageLink: OptionalText.annotateKey({ description: "Link that opens the email in Outlook." }),
    receivedDate: OptionalDate.annotateKey({
      description: "Calendar day the email was received on, in the practice time zone."
    }),
    sender: OptionalText.annotateKey({ description: "Sender address of the email (never logged)." }),
    subject: OptionalText.annotateKey({ description: "Subject line of the email (never logged)." })
  }).pipe(
    $I.annoteSchema("DocketQuestionEmail", {
      description: "What tells the attorney which email a docket question is about."
    })
  )
) {}

/**
 * **Details**
 *
 * Only a `DocketNeedsReview` outcome becomes a question; the context fields
 * are optional because the pipeline knows them only for some messages.
 * `subject`, `sender`, `receivedDate` and `messageLink` say which email it
 * is, `entryLink` opens its needs-review calendar entry, and `matter` is the
 * matter lookup's one-line answer. `candidateDates` become one calendar
 * option each, and `sourceRefs` are the filed documents the dates were read
 * from.
 *
 * **Example** (Read the input fields)
 *
 * ```ts
 * import { DocketQuestionInput } from "@beep/law-practice-use-cases/DocketIntake"
 *
 * console.log(Object.keys(DocketQuestionInput.fields).includes("outcome")) // true
 * ```
 *
 * @category models
 */
export class DocketQuestionInput extends S.Opaque<DocketQuestionInput, { readonly brand: unique symbol }>()(
  S.Struct({
    outcome: DocketIntakeOutcome.annotateKey({ description: "Outcome of processing one message." }),
    candidateDates: S.Array(DocketCandidateDate).pipe(
      S.withConstructorDefault(Effect.succeed([])),
      S.annotateKey({ description: "Dates the deadline could be, from the message, the review, or the docket sheet." }),
      S.withDecodingDefaultTypeKey(Effect.succeed([]))
    ),
    conversationId: OptionalText.annotateKey({ description: "Mail thread (Graph conversationId) of the message." }),
    docket: OptionalText.annotateKey({ description: "Docket number of the matched matter." }),
    entryLink: OptionalText.annotateKey({ description: "Link that opens the needs-review calendar entry in Outlook." }),
    matter: OptionalText.annotateKey({
      description: "One-line summary of what the matter lookup found (never logged)."
    }),
    ...DocketQuestionEmail.fields,
    sourceRefs: S.Array(SourceRef).pipe(
      S.withConstructorDefault(Effect.succeed([])),
      S.annotateKey({ description: "Filed documents the candidate dates were read from." }),
      S.withDecodingDefaultTypeKey(Effect.succeed([]))
    ),
    title: OptionalText.annotateKey({ description: "Calendar title the docket entry would carry." })
  }).pipe(
    $I.annoteSchema("DocketQuestionInput", {
      description: "A docket intake outcome, with what the pipeline knows about it, to raise as a question."
    })
  )
) {}
