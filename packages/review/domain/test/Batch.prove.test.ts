import * as NodeServices from "@effect/platform-node/NodeServices"
import { expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"

import * as Explore from "@alchemy.run/domain/Explore"
import * as Native from "@alchemy.run/domain/Native"
import * as Prove from "@alchemy.run/domain/Prove"

import { atRegistration } from "@beep/test-runner/Registration"

import { Batch, BrokenBatch, BrokenReview, BrokenReviewApi, Review, ReviewApi } from "./fixtures/Batch.aggregate.ts"
import { proofResult } from "./fixtures/ProofResult.fixture.ts"
const commandTag = S.decodeUnknownEffect(S.Struct({ _tag: S.Literals(["RecordVerdict", "LockBatch"]) }))
const source = new URL("./fixtures/Batch.aggregate.ts", import.meta.url)
const nightly = atRegistration(Config.Boolean("BEEP_MODEL_NIGHTLY").pipe(Config.withDefault(false)))
it.layer(NodeServices.layer)("Review batch qualification", (it) => {
  it.effect(
    "proves a batch must have a verdict before locking and cannot change after locking",
    ({ task }) =>
      Effect.gen(function* () {
        const proof = yield* Prove.report(Batch, { source })
        Object.assign(task.meta, { modelProof: proofResult(proof) })
        expect(Prove.proved(proof), Prove.render(proof)).toBe(true)
      }),
    60000
  )

  it.effect(
    nightly
      ? "explores the qualification batch across five commands"
      : "explores the qualification batch across three commands",
    ({ task }) =>
      Effect.gen(function* () {
        const bounds = nightly ? { depth: 5, budget: 30000 } : { depth: 3, budget: 1000 }
        const report = yield* Explore.check(Batch, { source, ...bounds })
        expect(report.truncated).toBe(false)
        expect(report.complete).toBe(bounds.depth)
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
      }),
    60000
  )

  it.effect(
    "finds the shortest write after lock when the verdict guard is missing",
    ({ task }) =>
      Effect.gen(function* () {
        const proof = yield* Prove.report(BrokenBatch, { source })
        Object.assign(task.meta, { modelProof: proofResult(proof) })
        expect(proof.transitions, Prove.render(proof)).toMatchObject([
          { commands: [{ verdict: { _tag: "Violated" } }, { verdict: { _tag: "Proved" } }] }
        ])
        const report = yield* Explore.report(BrokenBatch, { source, depth: 3, budget: 100 })
        Object.assign(task.meta, {
          modelCounterexample: yield* Effect.forEach(
            report.invariants[1]?.broken ?? [],
            (step) => Effect.map(commandTag(step.command), (command) => command._tag),
            { concurrency: 1 }
          )
        })
        expect(report.invariants, Explore.render(report)).toMatchObject([
          { name: "OnlyRecordedBatchesLock", broken: undefined },
          {
            name: "NoWritesAfterLock",
            broken: [
              { command: { _tag: "RecordVerdict" } },
              { command: { _tag: "LockBatch" } },
              { command: { _tag: "RecordVerdict" } }
            ]
          }
        ])
      }),
    60000
  )
})

it.effect(
  "checks both rules with the native engine and exposes the missing guard",
  ({ task }) =>
    Effect.gen(function* () {
      const valid = yield* Native.check(Review, { source, apis: [ReviewApi], depth: 3 })
      const broken = yield* Native.check(BrokenReview, { source, apis: [BrokenReviewApi], depth: 3 })
      Object.assign(task.meta, {
        modelNative: A.map([valid, broken], (result) => ({
          complete: result.complete,
          depth: result.depth,
          transitions: result.transitions,
          rules: A.map(result.rules, ({ name, standing }) => ({ name, standing }))
        }))
      })
      for (const result of [valid, broken]) {
        expect(result.complete).toBe(true)
        expect(result.depth).toBe(3)
        expect(result.transitions).toBeGreaterThan(0)
        expect(result.unread ?? []).toEqual([])
        expect(result.notRun ?? []).toEqual([])
        expect(result.left ?? []).toEqual([])
      }
      expect(valid.rules).toMatchObject([
        { name: "Batch.OnlyRecordedBatchesLock", standing: "proved" },
        { name: "Batch.NoWritesAfterLock", standing: "proved" }
      ])
      expect(broken.rules).toMatchObject([
        { name: "BrokenBatch.OnlyRecordedBatchesLock", standing: "proved" },
        {
          name: "BrokenBatch.NoWritesAfterLock",
          standing: "broken",
          trace: [
            expect.stringMatching(/^RecordVerdict /),
            expect.stringMatching(/^LockBatch /),
            expect.stringMatching(/^RecordVerdict /)
          ]
        }
      ])
    }),
  60000
)
