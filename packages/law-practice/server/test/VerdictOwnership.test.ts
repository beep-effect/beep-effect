import * as NodeURL from "node:url"

import * as NodeServices from "@effect/platform-node/NodeServices"
import { expect, it } from "@effect/vitest"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Path from "effect/Path"
import * as Stream from "effect/Stream"
import * as ChildProcess from "effect/process/ChildProcess"

import { ReviewFilesConfig, makeReviewFilesLayer } from "@beep/law-practice-server/ReviewFiles"
import { RecordVerdictInput, ReviewQueue, ReviewQueueLive } from "@beep/law-practice-use-cases/ReviewQueue"

const childFile = NodeURL.fileURLToPath(new URL("./VerdictOwnership.child.ts", import.meta.url))
const input = RecordVerdictInput.make({ itemId: "synthetic", batchId: "A", verdict: "wrong" })

const contend = Effect.fn("test.contend")(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const cwd = yield* fs.makeTempDirectoryScoped()
  yield* fs.writeFileString(path.join(cwd, "synthetic.fixture"), "verdict race")
  const stores = makeReviewFilesLayer(ReviewFilesConfig.make({ dataDirectory: cwd }))
  const open = ReviewQueueLive.pipe(Layer.provide(stores), Layer.build, Effect.map(Context.get(ReviewQueue)))
  const queue = yield* open
  const child = yield* ChildProcess.make("bun", [childFile], { cwd, stdin: "pipe", stdout: "pipe", stderr: "inherit" })
  const marker = yield* child.stdout.pipe(Stream.decodeText(), Stream.splitLines, Stream.runHead)
  expect(marker).toEqual(O.some("holding"))
  const busy = yield* Effect.flip(queue.recordVerdict(input))
  expect(busy).toMatchObject({ _tag: "VerdictLogError", reason: "Cannot claim verdicts.jsonl.lock" })
  const file = path.join(cwd, "verdicts.jsonl")
  return { child, open, file, lock: `${file}.lock` }
})

it.layer(NodeServices.layer)("file verdict ownership", (it) => {
  it.effect(
    "resumes at revision two after a competing process releases its claim",
    () =>
      Effect.gen(function* () {
        const { child, open } = yield* contend()
        yield* Stream.run(Stream.make(new TextEncoder().encode("append\n")), child.stdin)
        const status = yield* child.exitCode
        expect(status).toBe(0)
        const queue = yield* open
        const next = yield* queue.recordVerdict(input)
        expect(next.revision).toBe(2)
        const saved = yield* queue.readLog
        expect(saved).toMatchObject([{ revision: 1, verdict: "right" }, next])
      }),
    30000
  )

  it.effect(
    "blocks restart after a killed writer until the empty history is reconciled",
    () =>
      Effect.gen(function* () {
        const { child, open, file, lock } = yield* contend()
        yield* child.kill({ killSignal: "SIGKILL" })
        const status = yield* child.exitStatus
        expect(status).toEqual({ _tag: "Signaled", signal: "SIGKILL" })
        const queue = yield* open
        const refused = yield* Effect.flip(queue.recordVerdict(input))
        expect(refused).toMatchObject({ _tag: "VerdictLogError", reason: "Cannot claim verdicts.jsonl.lock" })
        const saved = yield* queue.readLog
        expect(saved).toEqual([])
        const fs = yield* FileSystem.FileSystem
        const bytes = yield* fs.readFile(file)
        expect(bytes).toHaveLength(0)
        yield* fs.remove(lock)
        const resumed = yield* queue.recordVerdict(input)
        expect(resumed.revision).toBe(1)
        const restored = yield* queue.readLog
        expect(restored).toStrictEqual([resumed])
      }),
    30000
  )
})
