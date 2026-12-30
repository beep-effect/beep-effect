import * as NodeURL from "node:url"

import { expect } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as Stream from "effect/Stream"
import * as ChildProcess from "effect/process/ChildProcess"

import type { Checkpoint } from "./VerdictJournal.ts"

const replacementFile = NodeURL.fileURLToPath(new URL("./Replacement.child.ts", import.meta.url))

/** Stop the child at the requested file state and confirm its signal. */
export const interruptReplacement = Effect.fn("test.interruptReplacement")(function* (
  cwd: string,
  checkpoint: typeof Checkpoint.Type
) {
  const child = yield* ChildProcess.make("bun", [replacementFile, checkpoint], {
    cwd,
    stdout: "pipe",
    stderr: "inherit"
  })
  const marker = yield* child.stdout.pipe(
    Stream.decodeText(),
    Stream.splitLines,
    Stream.filter((line) => line === checkpoint),
    Stream.runHead
  )
  expect(marker).toEqual(O.some(checkpoint))
  yield* child.kill({ killSignal: "SIGKILL" })
  const status = yield* child.exitStatus
  expect(status).toEqual({ _tag: "Signaled", signal: "SIGKILL" })
})
