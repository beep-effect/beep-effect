import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"

import * as Domain from "@alchemy.run/domain"
import { streamOf } from "@alchemy.run/domain/Aggregate"
import * as InMemory from "@alchemy.run/domain/InMemory"
import type * as Query from "@alchemy.run/domain/Query"

import { Review, ReviewBatch } from "@beep/review-domain"
import { ReviewLive } from "@beep/review-domain/Review.model"
import type { OpenItems } from "@beep/review-domain/ReviewBatch/OpenItems.query"

import { ReplayDrain } from "./VerdictJournal.host.ts"
import { replayVerdictJournal } from "./VerdictWriter.host.ts"

class SnapshotApi extends Domain.Api("SnapshotApi", {
  model: Review,
  commands: [],
  queries: ["OpenItems", "LatestByItem"],
  streams: [],
  views: []
}) {}

const snapshot = Effect.fn("ReviewHost.snapshot")(function* (input: {
  readonly source: unknown
  readonly bytes: Uint8Array
  readonly items: Query.InputOf<typeof OpenItems>["items"]
}) {
  const log = yield* replayVerdictJournal(input)
  let versions = HashMap.empty<string, number>()
  for (const event of log) {
    // hazard: A terminal lock is outside the projection and its receipt can resolve before the last judgment.
    if (event._tag === "BatchLocked") continue
    const { batchId } = event.judgment
    const previous = O.getOrElse(HashMap.get(versions, batchId), () => 0)
    versions = HashMap.set(versions, batchId, previous + 1)
  }
  const client = yield* ReviewBatch
  const batches = yield* Effect.forEach(
    versions,
    Effect.fn(function* ([batchId, version]) {
      const ref = ReviewBatch.ref(batchId)
      const state = yield* client.get(ref)
      return { batchId, state, judgmentReceipt: { stream: streamOf(ref), version } }
    }),
    { concurrency: 1 }
  )
  const api = yield* SnapshotApi.clientInProcess
  const consistency = { atLeast: A.map(batches, (batch) => batch.judgmentReceipt) }
  const open = yield* api.OpenItems({ items: input.items }, consistency).pipe(Effect.timeout("5 seconds"))
  const latest = yield* api.LatestByItem({}, consistency).pipe(Effect.timeout("5 seconds"))
  return { log, batches, open, latest }
})

/** Compare the committed log, batch state and projected answers at one journal snapshot.
 *
 * **Details**
 *
 * Rebuild a private model after opening a writer at least once. Wait for every
 * sitting's last judgment receipt before exposing the item index or queue.
 *
 * **Example** (Inspect a journal without candidates)
 *
 * ```ts
 * import { readVerdictSnapshot } from "@beep/review-host"
 *
 * const inspect = (source: unknown, bytes: Uint8Array) => readVerdictSnapshot({source,bytes,items:[]})
 * ```
 *
 * @category migration
 */
export const readVerdictSnapshot = (input: Parameters<typeof snapshot>[0]) =>
  Effect.scoped(
    Effect.gen(function* () {
      const platform = InMemory.make({ manual: true })
      const model = yield* Layer.build(Layer.fresh(ReviewLive.pipe(Layer.provide(platform.layer))))
      return yield* snapshot(input).pipe(
        Effect.provideService(ReplayDrain, platform.control.drain),
        Effect.provide(model)
      )
    })
  )
