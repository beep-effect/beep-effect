import * as BunRuntime from "@effect/platform-bun/BunRuntime"
import * as BunServices from "@effect/platform-bun/BunServices"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as O from "effect/Option"
import * as S from "effect/Schema"
import * as Digest from "effect/crypto/Digest"
import * as Reactivity from "effect/reactivity/Reactivity"

import { readSealedVerdictExport } from "@beep/review-host"
import { fixtureDefect } from "@beep/test-runner/Fixture"

import { Checkpoint, inspectJournal, snapshot } from "./VerdictJournal.ts"

const replace = Effect.gen(function* () {
  const checkpoint = yield* S.decodeUnknownEffect(Checkpoint)(process.argv[2])
  const fs = yield* FileSystem.FileSystem
  const claim = yield* fs.readFileString("verdicts.jsonl.lock")
  if (claim !== "synthetic handover") return yield* fixtureDefect("Missing synthetic claim")
  const backup = yield* fs.readFile("frozen.jsonl")
  const input = yield* snapshot(new Uint8Array(backup))
  const sealed = yield* readSealedVerdictExport(input).pipe(inspectJournal("candidate.sqlite"))
  if (O.isNone(sealed)) return yield* fixtureDefect("Candidate is still active")
  const output = sealed.value.bytes
  if (checkpoint === "partial") {
    const file = yield* fs.open("sealed.jsonl", { flag: "wx" })
    yield* file.writeAll(output.slice(0, -1))
  } else {
    yield* fs.writeFile("sealed.jsonl", output, { flag: "wx" })
  }
  if (checkpoint === "after") yield* fs.rename("sealed.jsonl", "verdicts.jsonl")
  yield* Console.log(checkpoint)
  yield* Effect.sleep("1 minute")
  return yield* fixtureDefect("Parent did not stop replacement")
})

BunRuntime.runMain(
  replace.pipe(Effect.scoped, Effect.provide([BunServices.layer, Reactivity.layer, Digest.layerWebCrypto]))
)
