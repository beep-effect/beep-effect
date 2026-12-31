import { expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"

import { Judgment } from "@beep/review-domain"
import type { State } from "@beep/review-domain/ReviewBatch/ReviewBatch.state"
import { advance, nextRevision } from "@beep/review-domain/ReviewBatch/ReviewBatch.state"
import { atRegistration } from "@beep/test-runner/Registration"

const nightly = atRegistration(Config.Boolean("BEEP_MODEL_NIGHTLY").pipe(Config.withDefault(false)))
const items = ["x", "y"]
const revisions = [1, 2, 9007199254740990, 9007199254740991]
const observations = A.map(A.cartesian(items, revisions), ([itemId, revision]) => ({
  judgment: Judgment.make({ batchId: "A", itemId, recordedAt: 0, verdict: "right", note: O.none() }),
  revision
}))

type History = ReadonlyArray<(typeof observations)[number]>

const assertPrefix = (after: typeof State.Type.revisions, prefix: History) => {
  for (const itemId of items) {
    const maximum = A.reduce(prefix, 0, (highest, entry) =>
      entry.judgment.itemId === itemId && entry.revision > highest ? entry.revision : highest
    )
    expect(A.filter(after, (counter) => counter.itemId === itemId)).toEqual(
      maximum === 0 ? [] : [{ itemId, revision: maximum }]
    )
    expect(nextRevision({ revisions: after, itemId })).toEqual(
      maximum === 9007199254740991 ? O.none() : O.some(maximum + 1)
    )
  }
}

const explore = (before: typeof State.Type.revisions, history: History, remaining: number): number => {
  if (remaining === 0) return 1
  let histories = 0
  for (const row of observations) {
    const after = advance({ revisions: before, row })
    const prefix = A.append(history, row)
    assertPrefix(after, prefix)
    histories += explore(after, prefix, remaining - 1)
  }
  return histories
}

it.effect(
  nightly
    ? "checks revision maxima and exhaustion across four observations"
    : "checks revision maxima and exhaustion across three observations",
  ({ task }) =>
    Effect.sync(() => {
      const depth = nightly ? 4 : 3
      const histories = explore([], [], depth)
      expect(histories).toBe(nightly ? 4096 : 512)
      Object.assign(task.meta, {
        modelSearch: { model: "RevisionStep", engine: "enumeration", items, revisions, depth, histories }
      })
    }),
  120000
)
