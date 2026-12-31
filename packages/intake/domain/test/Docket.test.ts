import * as NodeServices from "@effect/platform-node/NodeServices"
import { assert, expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as R from "effect/Result"
import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"
import * as Explore from "@alchemy.run/domain/Explore"
import * as Prove from "@alchemy.run/domain/Prove"

import {
  AssessMessage,
  DeadlineReview,
  Docket,
  Intake,
  IntakeMemory,
  ReviewRequested,
  draftQuestion
} from "@beep/intake-domain"
import { atRegistration } from "@beep/test-runner/Registration"

class StatusApi extends Domain.Api("StatusApi", {
  model: Intake,
  commands: [],
  queries: ["MessageStatus"],
  streams: [],
  views: []
}) {}

const nightly = atRegistration(Config.Boolean("BEEP_MODEL_NIGHTLY").pipe(Config.withDefault(false)))

const source = new URL("../src/Docket/Docket.aggregate.ts", import.meta.url)

it.layer(IntakeMemory)("Message assessment", (it) => {
  it.effect("replays an assessment receipt and refuses a changed outcome under the same command ID", () =>
    Effect.gen(function* () {
      const client = yield* Docket
      const messageId = "assessment-retry"
      const id = { commandId: "assess-1" }
      const assess = () => AssessMessage.make({ messageId, outcome: { _tag: "IntakeFailed", stage: "calendar" } })
      const first = yield* client.send(assess(), id)
      expect(first.version).toBe(1)
      const retryReceipt = yield* client.send(assess(), id)
      expect(retryReceipt).toEqual(first)
      const settle = AssessMessage.make({ messageId, outcome: { _tag: "NotDocketItem" } })
      const refused = yield* Effect.flip(client.send(settle, id))
      expect(refused).toMatchObject({ _tag: "CommandIdReused", ...id })
      const pendingRetry = yield* client.get(Docket.ref(messageId))
      expect(pendingRetry.status).toBe("retry")
      const completed = yield* client.send(settle, { commandId: "assess-2" })
      expect(completed.version).toBe(2)
    })
  )

  it.effect("retries failed calendar attempts and requests review once with the original evidence", () =>
    Effect.gen(function* () {
      const client = yield* Docket
      const messageId = "mail-1"
      const ref = Docket.ref(messageId)
      const failed = AssessMessage.make({ messageId, outcome: { _tag: "IntakeFailed", stage: "calendar" } })
      const first = yield* client.send(failed)
      expect(first.events).toMatchObject([{ _tag: "AttemptRecorded", outcome: failed.outcome }])
      const pending = yield* client.get(ref)
      expect(pending.status).toBe("retry")
      const live = yield* StatusApi.clientInProcess
      const retry = yield* live.MessageStatus({ messageId })
      expect(retry).toBe("retry")
      const review = yield* S.decodeEffect(DeadlineReview)({
        reason: "agents-disagree",
        eventId: "entry-1",
        candidateDates: [{ date: "2028-02-29", source: "computed" }]
      })
      const command = AssessMessage.make({ messageId, outcome: { _tag: "DocketNeedsReview", review } })
      const receipt = yield* client.send(command)
      expect(receipt.events).toEqual([ReviewRequested.make({ messageId, review })])
      const event = A.getUnsafe(receipt.events, 0)
      if (event._tag === "ReviewRequested")
        expect(draftQuestion(event.review).changes).toMatchObject([{ eventId: "entry-1" }])
      const duplicate = yield* Effect.flip(client.send(command))
      expect(duplicate).toMatchObject({ _tag: "MessageSettled", messageId })
      const settled = yield* client.get(ref)
      expect(settled.status).toBe("review-requested")
      const services = yield* Layer.build(Layer.fresh(IntakeMemory))
      const api = yield* Effect.provide(StatusApi.clientInProcess, services)
      const before = yield* api.MessageStatus({ messageId })
      expect(before).toBe("unseen")
      yield* Effect.gen(function* () {
        const replay = yield* Docket
        const restored = yield* replay.import(ref, [...first.events, ...receipt.events], { commandId: "replay" })
        expect(restored.version).toBe(2)
        const state = yield* replay.get(ref)
        expect(state).toEqual(settled)
        const status = yield* api.MessageStatus({ messageId })
        expect(status).toBe("review-requested")
        const refused = yield* Effect.flip(replay.send(failed))
        expect(refused._tag).toBe("MessageSettled")
      }).pipe(Effect.provide(services))
    })
  )
  it.effect("accepts just one competing completion for the same message", () =>
    Effect.gen(function* () {
      const client = yield* Docket
      const messageId = "race"
      const commands = [
        AssessMessage.make({ messageId, outcome: { _tag: "NotDocketItem" } }),
        AssessMessage.make({ messageId, outcome: { _tag: "DocketEntered", eventId: "entry-3" } })
      ]
      const results = yield* Effect.forEach(commands, (command) => Effect.result(client.send(command)), {
        concurrency: 2
      })
      expect(A.filter(results, R.isSuccess)).toHaveLength(1)
      expect(A.getFailures(results)).toMatchObject([{ _tag: "MessageSettled", messageId }])
    })
  )
  it.effect("keeps unrelated messages independent and refuses to reopen either completed outcome", () =>
    Effect.gen(function* () {
      const client = yield* Docket
      const entered = AssessMessage.make({
        messageId: "mail-2",
        outcome: { _tag: "DocketEntered", eventId: "entry-2" }
      })
      const ignored = AssessMessage.make({ messageId: "mail-3", outcome: { _tag: "NotDocketItem" } })
      const api = yield* StatusApi.clientInProcess
      for (const command of [entered, ignored]) {
        const receipt = yield* client.send(command)
        expect(receipt.events).toMatchObject([{ _tag: "AttemptRecorded", outcome: command.outcome }])
        const refused = yield* Effect.flip(
          client.send(
            AssessMessage.make({ messageId: command.messageId, outcome: { _tag: "IntakeFailed", stage: "review" } })
          )
        )
        expect(refused._tag).toBe("MessageSettled")
        const state = yield* client.get(Docket.ref(command.messageId))
        expect(state.status).toBe(command === entered ? "entered" : "not-docket")
        const outcome = yield* api.MessageStatus({ messageId: command.messageId })
        expect(outcome).toBe(state.status)
      }
    })
  )
})

it.layer(NodeServices.layer)("Docket safety", (it) => {
  it.effect(
    "proves completed messages cannot change and every attempt leaves the initial state",
    ({ task }) =>
      Effect.gen(function* () {
        const proof = yield* Prove.report(Docket, { source })
        Object.assign(task.meta, {
          modelProof: {
            model: proof.aggregate,
            engine: "Prove.report",
            proved: Prove.proved(proof),
            commands: A.map(proof.commands, ({ command, paths, schema }) => ({ command, paths, schema: schema._tag })),
            invariants: A.map(proof.invariants, (rule) => rule.name),
            transitions: A.map(proof.transitions, (rule) => rule.name)
          }
        })
        expect(Prove.proved(proof), Prove.render(proof)).toBe(true)
        expect(A.map(proof.transitions, (rule) => rule.name)).toEqual([
          "NoWritesAfterSettlement",
          "OnlyFailuresRetry",
          "OnlyProvisionalEntriesRequestReview",
          "AttemptsLeaveUnseen"
        ])
      }),
    60000
  )
  it.effect(
    nightly
      ? "checks settlement and retry across five attempts"
      : "reaches both events and rejection within three attempts",
    ({ task }) =>
      Effect.gen(function* () {
        const bounds = nightly ? { depth: 5, budget: 30000 } : { depth: 3, budget: 1000 }
        const report = yield* Explore.check(Docket, { source, ...bounds })
        expect(report.sequences).toBeGreaterThan(0)
        expect(report.truncated).toBe(false)
        Object.assign(task.meta, {
          modelSearch: {
            model: report.aggregate,
            engine: "Explore.check",
            ...bounds,
            complete: report.complete,
            sequences: report.sequences,
            states: report.states
          }
        })
        expect(report.complete).toBe(bounds.depth)
        expect(report.outcomes).toHaveLength(3)
        for (const outcome of report.outcomes) expect(outcome.story, outcome.tag).toBeDefined()
      }),
    60000
  )
})

it.layer(IntakeMemory)("Transition checks", (it) => {
  it.effect("detects an invalid settlement, a lost failure and a spurious review request", () =>
    Effect.gen(function* () {
      const client = yield* Docket
      const command = AssessMessage.make({ messageId: "check", outcome: { _tag: "IntakeFailed", stage: "lookup" } })
      const ref = Docket.ref(command.messageId)
      const before = yield* client.get(ref)
      const { events } = yield* client.send(command)
      const after = yield* client.get(ref)
      const step = { before, after, command, events }
      const rules = Docket.definition.transitions
      assert.isDefined(rules)
      assert.isDefined(rules.NoWritesAfterSettlement)
      assert.isDefined(rules.OnlyFailuresRetry)
      assert.isDefined(rules.OnlyProvisionalEntriesRequestReview)
      assert.isDefined(rules.AttemptsLeaveUnseen)
      expect(rules.NoWritesAfterSettlement(step)).toBe(true)
      expect(rules.NoWritesAfterSettlement({ ...step, before: after })).toBe(true)
      expect(rules.NoWritesAfterSettlement({ ...step, before: { status: "entered" } })).toBe(false)
      expect(rules.OnlyFailuresRetry(step)).toBe(true)
      expect(rules.OnlyFailuresRetry({ ...step, after: { status: "entered" } })).toBe(false)
      expect(rules.OnlyProvisionalEntriesRequestReview(step)).toBe(true)
      expect(rules.OnlyProvisionalEntriesRequestReview({ ...step, after: { status: "review-requested" } })).toBe(false)
      expect(rules.AttemptsLeaveUnseen(step)).toBe(true)
      expect(rules.AttemptsLeaveUnseen({ ...step, after: before })).toBe(false)
      const refused = { before: after, after, command, events: [] }
      expect(rules.OnlyFailuresRetry(refused)).toBe(true)
      expect(rules.OnlyProvisionalEntriesRequestReview(refused)).toBe(true)
      expect(rules.AttemptsLeaveUnseen(refused)).toBe(true)
    })
  )
})
