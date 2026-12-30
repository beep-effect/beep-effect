import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as S from "effect/Schema"
import * as Digest from "effect/crypto/Digest"

import { ReviewSubmission, SubmissionFailed, SubmissionReceipt } from "@beep/intake-domain"
import type { SourceRef } from "@beep/review-contract"
import { ReviewSubmission as Receiver, SubmitQuestion } from "@beep/review-contract"

import { questionEvidence, questionOptions } from "./DocketQuestion.adapter.ts"

type Request = Parameters<ReviewSubmission["Service"]["submit"]>[0][number]
type Sources = (messageId: string) => Effect.Effect<ReadonlyArray<typeof SourceRef.Type>, SubmissionFailed>
const validate = S.decodeEffect(S.toType(SubmitQuestion), { onExcessProperty: "error" })
const decodeReceipt = S.decodeUnknownEffect(SubmissionReceipt, { onExcessProperty: "error" })
const translationFailed = () => SubmissionFailed.make({ stage: "translate" })
const plain = (text: string) => ({ text, sourceRefs: [] })
const translate = (sources: Sources) =>
  Effect.fn("IntakeHost.translate")(function* (request: Request) {
    const { draft, messageId } = request
    const { itemId, options } = yield* questionOptions(request)
    const { text, details, dates, rounds } = questionEvidence(draft)
    const sourceRefs = yield* sources(messageId)
    return yield* validate({
      kind: "question",
      itemId,
      text,
      label: O.some("Docket intake"),
      sourceRefs,
      options,
      docket: O.flatMap(draft.context, (c) => c.docket),
      conversationId: O.flatMap(draft.context, (c) => c.conversationId),
      facts: [
        ...A.map(details, plain),
        ...A.map(dates, (date) => ({ text: date, sourceRefs })),
        ...A.map(O.toArray(rounds), plain)
      ]
    }).pipe(Effect.mapError(translationFailed))
  })

/** Resolve authorized document references for each message before submitting a single ordered batch.
 *
 * **Gotchas**
 *
 * A missing reference list and a failed lookup have different meanings. Return an empty
 * list only when the message has no filed sources. Propagate a failed lookup.
 *
 * **Example** (Submit questions without filed documents)
 *
 * ```ts
 * import { reviewSubmissionLayer } from "@beep/intake-host"
 * import * as Effect from "effect/Effect"
 * import * as Layer from "effect/Layer"
 *
 * const delivery = reviewSubmissionLayer(() => Effect.succeed([]))
 * console.log(Layer.isLayer(delivery)) // true
 * ```
 *
 * @category adapters
 */
export const reviewSubmissionLayer = (sources: Sources) =>
  Layer.effect(
    ReviewSubmission,
    Effect.gen(function* () {
      const receiver = yield* Receiver
      const digest = yield* Digest.Digest
      const build = translate(sources)
      return ReviewSubmission.of({
        submit: Effect.fn("IntakeHost.submit")(function* (requests) {
          const questions = yield* Effect.forEach(requests, build, { concurrency: 1 }).pipe(
            Effect.provideService(Digest.Digest, digest)
          )
          const receipt = yield* receiver
            .submit(questions)
            .pipe(Effect.mapError(() => SubmissionFailed.make({ stage: "store" })))
          return yield* decodeReceipt(receipt).pipe(Effect.mapError(translationFailed))
        })
      })
    })
  )
