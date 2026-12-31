import * as NodeServices from "@effect/platform-node/NodeServices"
import { expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as S from "effect/Schema"

import * as Prove from "@alchemy.run/domain/Prove"

import { RecordAnswer } from "@beep/review-contract"
import { Question } from "@beep/review-domain"
import type { State } from "@beep/review-domain/Question/Question.state"
import { initial } from "@beep/review-domain/Question/Question.state"
import * as AnswerQuestion from "@beep/review-domain/Question/commands/AnswerQuestion.command"
import * as AnswerRecorded from "@beep/review-domain/Question/events/AnswerRecorded.event"
import { LocalDateFromString } from "@beep/schema/LocalDate"
import { atRegistration } from "@beep/test-runner/Registration"

import { proofResult } from "./fixtures/ProofResult.fixture.ts"

const nightly = atRegistration(Config.Boolean("BEEP_MODEL_NIGHTLY").pipe(Config.withDefault(false)))

const itemId = "q"
const available = ["first", "second", "third", "fourth", "fifth"]
const decision = (optionId: string) => RecordAnswer.cases.decided.make({ itemId, optionId })

const step = (before: typeof State.Type, command: AnswerQuestion.Command) => {
  const outcome = AnswerQuestion.decide(before, command)
  const invalid =
    command.answer.itemId !== itemId || (command.answer.state === "decided" && command.answer.optionId === "absent")
  expect(A.isArray(outcome)).toBe(!invalid)
  if (!A.isArray(outcome)) {
    expect(outcome._tag).toBe(command.answer.itemId === itemId ? "UnknownQuestionOption" : "QuestionNotFound")
    return before
  }
  expect(outcome).toHaveLength(1)
  const event = A.getUnsafe(outcome, 0)
  const after = AnswerRecorded.evolve(before, event)
  expect(after.maximum).toBe(before.maximum + 1)
  const latest = O.getOrThrow(after.latest)
  const previous = O.getOrUndefined(before.latest)
  const recorded = { answer: command.answer, recordedAt: command.recordedAt, revision: before.maximum + 1 }
  expect(event).toMatchObject(recorded)
  expect(latest).toEqual(previous !== undefined && previous.recordedAt > command.recordedAt ? previous : recorded)
  expect(Question.definition.invariants?.LatestWithinMaximum?.(after)).toBe(true)
  expect(Question.definition.transitions?.MaximumNeverDecreases?.({ before, after, command, events: outcome })).toBe(
    true
  )
  return after
}

const explore = (before: typeof State.Type, commands: ReadonlyArray<AnswerQuestion.Command>, depth: number): number => {
  if (depth === 0) return 1
  let paths = 0
  for (const command of commands) {
    paths += explore(step(before, command), commands, depth - 1)
  }
  return paths
}

it.effect(
  nightly
    ? "checks every choice at both timestamps in four-step histories"
    : "checks every choice at both timestamps in three-step histories, including ties and late arrivals",
  ({ task }) =>
    Effect.gen(function* () {
      const resurfaceOn = yield* S.decodeEffect(LocalDateFromString)("2028-02-29")
      const sizes = [2, 3, 4, 5]
      const depth = nightly ? 4 : 3
      let histories = 0
      for (const size of sizes) {
        const options = A.take(available, size)
        const question = { itemId, options }
        const answers = [
          ...A.map(options, decision),
          RecordAnswer.cases.withdrawn.make({ itemId }),
          RecordAnswer.cases["pending-on-client"].make({ itemId, resurfaceOn }),
          RecordAnswer.cases["keep-reminding"].make({ itemId }),
          decision("absent"),
          RecordAnswer.cases.withdrawn.make({ itemId: "other" })
        ]
        const commands = A.flatMap(answers, (answer) =>
          A.map([0, 1], (recordedAt) => AnswerQuestion.Command.make({ question, answer, recordedAt }))
        )
        const paths = explore(initial, commands, depth)
        expect(paths).toBe((2 * (size + 5)) ** depth)
        histories += paths
      }
      expect(histories).toBe(nightly ? 368928 : 20672)
      Object.assign(task.meta, { modelSearch: { model: "Question", engine: "enumeration", sizes, depth, histories } })
    }),
  { concurrent: false, timeout: 120000 }
)

it.layer(NodeServices.layer)("Question safety", (it) => {
  it.effect(
    "proves the revision bounds across all allowed option counts",
    ({ task }) =>
      Effect.gen(function* () {
        const source = new URL("../src/Question/Question.aggregate.ts", import.meta.url)
        const proof = yield* Prove.report(Question, { source })
        Object.assign(task.meta, { modelProof: proofResult(proof) })
        expect(Prove.proved(proof), Prove.render(proof)).toBe(true)
        expect(A.map(proof.invariants, (rule) => rule.name)).toEqual(["LatestWithinMaximum"])
        expect(A.map(proof.transitions, (rule) => rule.name)).toEqual(["MaximumNeverDecreases"])
      }),
    60000
  )
})
