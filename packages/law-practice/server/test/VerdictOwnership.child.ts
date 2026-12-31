import * as NodeServices from "@effect/platform-node/NodeServices"
import * as Console from "effect/Console"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Stdio from "effect/Stdio"
import * as Stream from "effect/Stream"

import { ReviewFilesConfig, makeReviewFilesLayer } from "@beep/law-practice-server/ReviewFiles"
import { RecordVerdictInput, ReviewQueue, ReviewQueueLive } from "@beep/law-practice-use-cases/ReviewQueue"
import { fixtureDefect } from "@beep/test-runner/Fixture"

const write = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const io = yield* Stdio.Stdio
  const marker = yield* fs.readFileString("synthetic.fixture")
  if (marker !== "verdict race") return yield* fixtureDefect("Missing synthetic fixture")
  const paused = FileSystem.FileSystem.of({
    ...fs,
    open: Effect.fn("fixture.open")(function* (path, options) {
      const handle = yield* fs.open(path, options)
      if (options?.flag === "a+") {
        yield* Console.log("holding")
        const signal = yield* io.stdin.pipe(Stream.decodeText(), Stream.splitLines, Stream.runHead)
        if (!O.contains(signal, "append")) return yield* fixtureDefect("Missing append signal")
      }
      return handle
    })
  })
  const stores = makeReviewFilesLayer(ReviewFilesConfig.make({ dataDirectory: "." }))
  const input = RecordVerdictInput.make({ itemId: "synthetic", batchId: "A", verdict: "right" })
  const services = yield* ReviewQueueLive.pipe(
    Layer.provide(stores),
    Layer.build,
    Effect.provideService(FileSystem.FileSystem, paused)
  )
  yield* Context.get(services, ReviewQueue).recordVerdict(input)
})

await Effect.runPromise(write.pipe(Effect.scoped, Effect.provide(NodeServices.layer)))
