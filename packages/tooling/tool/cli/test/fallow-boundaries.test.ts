import { expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import { flow } from "effect/Function"
import * as R from "effect/Record"
import * as Result from "effect/Result"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import { renderFallowBoundaryConfig } from "@beep/repo-cli/commands/Fallow"

import { NodeTestLayer, writeProjectFile } from "./support/CommandTest.ts"

const encodeManifest = flow(S.encodeUnknownResult(S.fromJsonString(S.Unknown)), Result.getOrThrow)
const sliceMetadata = (folder: string) => {
  const [context, layer] = Str.split(folder, "/")
  return layer === "contract" || layer === "domain" || layer === "host"
    ? { beep: { family: "context", context, layer } }
    : {}
}
const names = S.Array(S.String)
const decodeRules = S.decodeUnknownEffect(
  S.fromJsonString(
    S.Struct({
      boundaries: S.Struct({ rules: S.Array(S.Struct({ from: S.String, allow: names, allowTypeOnly: names })) })
    })
  )
)

it.layer(NodeTestLayer)("Fallow boundaries", (it) => {
  it.effect("rejects inconsistent manifest ownership before rendering boundary rules", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const beep = { family: "context", context: "review", layer: "domain" }
        const name = "@beep/review-domain"
        for (const [folder, manifest, message] of [
          ["review/domain", { name }, "beep.family=context"],
          ["review/domain", { name, beep: { ...beep, layer: "host" } }, "beep.layer=domain"],
          ["review/domain", { name, beep: { ...beep, context: "intake" } }, "beep.context=review"],
          ["review/domain", { name: "@beep/review-host", beep }, "must be named @beep/review-domain"],
          ["shared/domain", { name, beep }, "must be named @beep/shared-domain"],
          ["law-practice/domain", { name: "@beep/law-practice-domain", beep }, "beep.context=law-practice"],
          ["review/other", { name, beep }, "outside packages/<slice>/<layer>"]
        ] as const) {
          const root = yield* fs.makeTempDirectoryScoped()
          yield* writeProjectFile(
            `${root}/package.json`,
            '{"name":"root","private":true,"workspaces":["packages/*/*"]}'
          )
          yield* writeProjectFile(
            `${root}/packages/${folder}/package.json`,
            encodeManifest({ version: "0.0.0", ...manifest })
          )
          const failure = yield* Effect.flip(renderFallowBoundaryConfig(root))
          expect(failure).toMatchObject({ message: expect.stringContaining(message) })
        }
      })
    )
  )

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
              ...sliceMetadata(folder),
              version: "0.0.0",
              dependencies: consumes ? dependencies : {}
            })
          )
        for (const context of ["shared", "law-practice"]) {
          yield* writeProjectFile(
            `${root}/packages/${context}/domain/package.json`,
            encodeManifest({ name: `@beep/${context}-domain`, version: "0.0.0" })
          )
        }
        yield* write("@beep/web", "drivers/web")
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

  it.effect("restricts host source imports to declared production, peer and optional contracts", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const root = yield* (yield* FileSystem.FileSystem).makeTempDirectoryScoped()
        yield* writeProjectFile(`${root}/package.json`, '{"name":"root","private":true,"workspaces":["packages/*/*"]}')
        for (const context of ["review", "matters", "optional", "testing", "undeclared"]) {
          yield* writeProjectFile(
            `${root}/packages/${context}/contract/package.json`,
            encodeManifest({
              name: `@beep/${context}-contract`,
              beep: { family: "context", context, layer: "contract" },
              version: "0.0.0"
            })
          )
        }
        yield* writeProjectFile(
          `${root}/packages/intake/host/package.json`,
          encodeManifest({
            name: "@beep/intake-host",
            beep: { family: "context", context: "intake", layer: "host" },
            version: "0.0.0",
            dependencies: { "@beep/review-contract": "workspace:*" },
            peerDependencies: { "@beep/matters-contract": "workspace:*" },
            optionalDependencies: { "@beep/optional-contract": "workspace:*" },
            devDependencies: { "@beep/testing-contract": "workspace:*", "@beep/matters-contract": "workspace:*" }
          })
        )
        const { content } = yield* renderFallowBoundaryConfig(root)
        const { boundaries } = yield* decodeRules(content)
        const allow = [
          "@beep/intake-host",
          "@beep/matters-contract",
          "@beep/optional-contract",
          "@beep/review-contract"
        ]
        expect(boundaries.rules).toContainEqual({ from: "@beep/intake-host", allow, allowTypeOnly: allow })
      })
    )
  )
  it.effect("allows only each layer's own model dependencies and host translation across slices", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const root = yield* (yield* FileSystem.FileSystem).makeTempDirectoryScoped()
        yield* writeProjectFile(`${root}/package.json`, '{"name":"root","private":true,"workspaces":["packages/*/*"]}')
        const layers = ["contract", "domain", "host", "local", "web"]
        const members = A.flatMap(["intake", "review"], (context) =>
          A.map(layers, (layer) => ({ context, layer, name: `@beep/${context}-${layer}` }))
        )
        const dependencies: Record<string, string> = {
          "@beep/shared-domain": "workspace:*",
          "@beep/storage": "workspace:*"
        }
        for (const { name } of members) dependencies[name] = "workspace:*"
        const write = (folder: string, manifest: unknown) =>
          writeProjectFile(`${root}/packages/${folder}/package.json`, encodeManifest(manifest))
        yield* write("shared/domain", { name: "@beep/shared-domain", version: "0.0.0" })
        yield* write("drivers/storage", { name: "@beep/storage", version: "0.0.0" })
        for (const { context, layer, name } of members) {
          yield* write(`${context}/${layer}`, {
            name,
            version: "0.0.0",
            beep: { family: "context", context, layer },
            dependencies: context === "intake" ? R.remove(dependencies, name) : {}
          })
        }
        const { content } = yield* renderFallowBoundaryConfig(root)
        const { boundaries } = yield* decodeRules(content)
        const check = (layer: string, allow: ReadonlyArray<string>) =>
          expect(boundaries.rules).toContainEqual({ from: `@beep/intake-${layer}`, allow, allowTypeOnly: allow })
        check("contract", ["@beep/intake-contract", "@beep/shared-domain"])
        check("domain", ["@beep/intake-contract", "@beep/intake-domain", "@beep/shared-domain"])
        check("host", [
          "@beep/intake-contract",
          "@beep/intake-domain",
          "@beep/intake-host",
          "@beep/review-contract",
          "@beep/shared-domain",
          "@beep/storage"
        ])
        check("local", [
          "@beep/intake-contract",
          "@beep/intake-domain",
          "@beep/intake-local",
          "@beep/shared-domain",
          "@beep/storage"
        ])
        check("web", [
          "@beep/intake-contract",
          "@beep/intake-domain",
          "@beep/intake-local",
          "@beep/intake-web",
          "@beep/shared-domain",
          "@beep/storage"
        ])
      })
    )
  )
  it.effect("keeps drivers above foundation even for declared type imports", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const root = yield* (yield* FileSystem.FileSystem).makeTempDirectoryScoped()
        yield* writeProjectFile(
          `${root}/package.json`,
          '{"name":"root","private":true,"workspaces":["packages/*/*","packages/foundation/*/*"]}'
        )
        const write = (folder: string, name: string, dependencies: ReadonlyArray<string> = []) =>
          writeProjectFile(
            `${root}/packages/${folder}/package.json`,
            encodeManifest({
              name,
              version: "0.0.0",
              dependencies: R.fromIterableWith(dependencies, (dependency) => [dependency, "workspace:*"])
            })
          )
        const dependencies = ["@beep/base", "@beep/io", "@beep/shared-domain", "@beep/tool", "@beep/fake"]
        yield* write("foundation/modeling/base", "@beep/base")
        yield* write("drivers/io", "@beep/io")
        yield* write("shared/domain", "@beep/shared-domain")
        yield* write("tooling/tool", "@beep/tool")
        yield* write("other/foundation", "@beep/fake")
        yield* write("foundation/modeling/value", "@beep/value", dependencies)
        yield* write("drivers/storage", "@beep/storage", dependencies)
        const { content } = yield* renderFallowBoundaryConfig(root)
        const { boundaries } = yield* decodeRules(content)
        const check = (from: string, allow: ReadonlyArray<string>) =>
          expect(boundaries.rules).toContainEqual({ from, allow, allowTypeOnly: allow })
        check("@beep/value", ["@beep/base", "@beep/value"])
        check("@beep/storage", ["@beep/base", "@beep/io", "@beep/storage"])
      })
    )
  )
})
