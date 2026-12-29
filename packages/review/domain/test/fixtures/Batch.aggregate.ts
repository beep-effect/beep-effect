import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"

export class Recorded extends Domain.Event("Recorded", {}) {}
export class Locked extends Domain.Event("Locked", {}) {}
export class Closed extends Domain.Rejection("Closed", {}) {}
export class Empty extends Domain.Rejection("Empty", {}) {}
export class RecordVerdict extends Domain.Command("RecordVerdict", {
  input: { batchId: S.String },
  events: [Recorded],
  rejects: [Closed]
}) {}
export class LockBatch extends Domain.Command("LockBatch", {
  input: { batchId: S.String },
  events: [Locked],
  rejects: [Closed, Empty]
}) {}

const State = S.Struct({ locked: S.Boolean, recorded: S.Boolean })
const lock = (state: typeof State.Type) =>
  state.locked ? Closed.make({}) : state.recorded ? [Locked.make({})] : Empty.make({})
const evolve = {
  Recorded: (state: typeof State.Type) => ({ locked: state.locked, recorded: true }),
  Locked: (state: typeof State.Type) => ({ locked: true, recorded: state.recorded })
}

export class Batch extends Domain.Aggregate("Batch", {
  id: S.String,
  state: State,
  initial: { locked: false, recorded: false },
  commands: [RecordVerdict, LockBatch],
  keyOf: (command) => command.batchId,
  decide: {
    RecordVerdict: (state) => (state.locked ? Closed.make({}) : [Recorded.make({})]),
    LockBatch: lock
  },
  evolve,
  invariants: { OnlyRecordedBatchesLock: (state) => !state.locked || state.recorded },
  transitions: { NoWritesAfterLock: ({ before, events }) => !before.locked || events.length === 0 }
}) {}

export class BrokenBatch extends Domain.Aggregate("BrokenBatch", {
  id: S.String,
  state: State,
  initial: { locked: false, recorded: false },
  commands: [RecordVerdict, LockBatch],
  keyOf: (command) => command.batchId,
  decide: { RecordVerdict: () => [Recorded.make({})], LockBatch: lock },
  evolve,
  invariants: { OnlyRecordedBatchesLock: (state) => !state.locked || state.recorded },
  transitions: { NoWritesAfterLock: ({ before, events }) => !before.locked || events.length === 0 }
}) {}

export class Review extends Domain.Model("Review", { aggregates: [Batch] }) {}
export class ReviewApi extends Domain.Api("ReviewApi", {
  model: Review,
  commands: ["RecordVerdict", "LockBatch"],
  views: [],
  streams: [],
  queries: []
}) {}
export class BrokenReview extends Domain.Model("BrokenReview", { aggregates: [BrokenBatch] }) {}
export class BrokenReviewApi extends Domain.Api("BrokenReviewApi", {
  model: BrokenReview,
  commands: ["RecordVerdict", "LockBatch"],
  views: [],
  streams: [],
  queries: []
}) {}
