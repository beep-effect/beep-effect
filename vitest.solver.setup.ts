import * as NodeModule from "node:module"

import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as P from "effect/Predicate"
import * as R from "effect/Record"
import * as S from "effect/Schema"
import * as Digest from "effect/crypto/Digest"

import { afterEach, expect } from "vitest"

const symbolic = S.is(S.Struct({ engine: S.Literals(["Prove.report", "Explore.check"]) }))

const solverIdentity = Effect.fn("solverIdentity")(function* (file: string) {
  const domain = NodeModule.createRequire(file).resolve("@alchemy.run/domain/Prove")
  const smt = NodeModule.createRequire(domain).resolve("@alchemy.run/symbolic/Smt")
  const solver = NodeModule.createRequire(smt)
  const loader = solver.resolve("z3-solver/build/z3-built.js")
  expect(solver.cache[loader]?.loaded, "Alchemy loaded the expected Z3 module").toBe(true)
  const fs = yield* FileSystem.FileSystem
  const wasm = yield* fs.readFile(solver.resolve("z3-solver/build/z3-built.wasm"))
  const digest = yield* Digest.Digest
  return yield* digest.digestHex(Digest.sha256, wasm)
})

afterEach(({ task }) =>
  Effect.runPromise(
    Effect.gen(function* () {
      for (const key of ["modelProof", "modelSearch"]) {
        if (!P.hasProperty(task.meta, key)) continue
        const evidence = task.meta[key]
        if (!symbolic(evidence)) continue
        const solverSha256 = yield* solverIdentity(task.file.filepath)
        R.assignProperty(evidence, "solverSha256", solverSha256)
      }
    }).pipe(Effect.provide([NodeFileSystem.layer, Digest.layerWebCrypto]))
  )
)
