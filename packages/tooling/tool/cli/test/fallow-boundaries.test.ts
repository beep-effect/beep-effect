import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import { flow } from "effect/Function"
import * as Result from "effect/Result"
import * as S from "effect/Schema"

import { renderFallowBoundaryConfig } from "@beep/repo-cli/commands/Fallow"

import { NodeTestLayer, writeProjectFile } from "./support/CommandTest.ts"

const encodeManifest = flow(S.encodeUnknownResult(S.fromJsonString(S.Unknown)), Result.getOrThrow)
const names = S.Array(S.String)
const decodeRules = S.decodeUnknownEffect(
  S.fromJsonString(
    S.Struct({
      boundaries: S.Struct({ rules: S.Array(S.Struct({ from: S.String, allow: names, allowTypeOnly: names })) })
    })
  )
)

it.layer(NodeTestLayer)("Fallow boundaries", (it) => {
  it.effect("denies foreign contracts to domains, permits them for hosts and protects hosts like servers", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const root = yield* fs.makeTempDirectoryScoped()
        yield* writeProjectFile(`${root}/package.json`, '{"name":"root","private":true,"workspaces":["packages/*/*"]}')
        const dependencies = {
          "@beep/intake-contract": "workspace:*",
          "@beep/review-contract": "workspace:*",
          "@beep/review-host": "workspace:*",
          "@beep/legacy-server": "workspace:*"
        }
        const write = (name: string, folder: string, consumes = false) =>
          writeProjectFile(
            `${root}/packages/${folder}/package.json`,
            encodeManifest({
              name,
              version: "0.0.0",
              dependencies: consumes ? dependencies : {}
            })
          )
        yield* write("@beep/intake-contract", "intake/contract")
        yield* write("@beep/review-contract", "review/contract")
        yield* write("@beep/review-host", "review/host")
        yield* write("@beep/legacy-server", "legacy/server")
        yield* write("@beep/intake-host", "intake/host", true)
        yield* write("@beep/intake-domain", "intake/domain", true)
        yield* write("@beep/intake-ui", "intake/ui", true)
        yield* write("@beep/intake-tables", "intake/tables", true)
        const { content } = yield* renderFallowBoundaryConfig(root)
        const { boundaries } = yield* decodeRules(content)
        const rule = (from: string, allow: ReadonlyArray<string>) => ({ from, allow, allowTypeOnly: allow })
        expect(boundaries.rules).toContainEqual(
          rule("@beep/intake-domain", ["@beep/intake-contract", "@beep/intake-domain"])
        )
        expect(boundaries.rules).toContainEqual(
          expect.objectContaining({
            from: "@beep/intake-host",
            allow: expect.arrayContaining(["@beep/review-contract"])
          })
        )
        for (const from of ["@beep/intake-ui", "@beep/intake-tables"]) {
          expect(boundaries.rules).toContainEqual(rule(from, ["@beep/intake-contract", from, "@beep/review-contract"]))
        }
      })
    )
  )
})
