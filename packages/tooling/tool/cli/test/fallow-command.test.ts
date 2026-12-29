import { expect } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as S from "effect/Schema"
import * as Command from "effect/cli/Command"
import * as TestConsole from "effect/testing/TestConsole"

import { fallowCommand } from "@beep/repo-cli/commands/Fallow"
import { it } from "@beep/test-runner"

import {
  NodeCommandTestLayer,
  expectReportedExit,
  temporaryWorkingDirectory,
  writeProjectFile
} from "./support/CommandTest.ts"

const run = Command.runWith(fallowCommand, { version: "0.0.0" })
const encode = S.encodeUnknownEffect(S.fromJsonString(S.Unknown))
const writeJson = (path: string, value: unknown) =>
  Effect.flatMap(encode(value), (text) => writeProjectFile(path, text))
const finding = {
  from_zone: "@beep/intake-host",
  from_path: "packages/intake/host/src/Submit.ts",
  to_zone: "@beep/review-contract",
  to_path: "packages/review/contract/src/Question.ts",
  import_specifier: "@beep/review-contract/Question",
  line: 7,
  col: 3
}
const report = Effect.fn(function* (violation: typeof finding & { readonly via_path?: string }) {
  yield* writeJson("report.json", { boundary_violations: [violation] })
})

it.layer(Layer.mergeAll(NodeCommandTestLayer, TestConsole.layer))("Fallow command", (it) => {
  it.effect(
    "requires a direct source dependency but not a transitive re-export",
    Effect.fnUntraced(function* () {
      yield* temporaryWorkingDirectory
      yield* writeProjectFile("bun.lock", "")
      yield* writeJson("package.json", {
        name: "root",
        private: true,
        workspaces: ["packages/*/*"],
        scripts: { fallow: "bun report.js" }
      })
      yield* writeProjectFile("report.js", 'console.log(await Bun.file("report.json").text())')
      yield* writeJson("packages/intake/host/package.json", {
        name: finding.from_zone,
        beep: { family: "context", context: "intake", layer: "host" },
        version: "0.0.0",
        devDependencies: { [finding.to_zone]: "workspace:*" }
      })
      yield* writeJson("packages/review/contract/package.json", {
        name: finding.to_zone,
        beep: { family: "context", context: "review", layer: "contract" },
        version: "0.0.0"
      })
      yield* run(["boundaries", "--write"])
      yield* report({ ...finding, via_path: "packages/shared/src/index.ts" })
      yield* run(["boundaries", "--check"])
      yield* report(finding)
      const exit = yield* Effect.exit(run(["boundaries", "--check"]))
      expectReportedExit(exit)
      const errors = yield* TestConsole.errorLines
      expect(errors).toContain(
        "- doctrine:declare-source-dependency: packages/intake/host/src/Submit.ts:7:3 imports @beep/review-contract. Declare it as a source dependency of @beep/intake-host or move the import to a test."
      )
    })
  )
  it.effect(
    "reports foreign implementation dependencies in manifests and through source re-exports",
    Effect.fnUntraced(function* () {
      yield* temporaryWorkingDirectory
      yield* writeProjectFile("bun.lock", "")
      yield* writeJson("package.json", {
        name: "root",
        private: true,
        workspaces: ["packages/*/*"],
        scripts: { fallow: "bun report.js" }
      })
      yield* writeProjectFile("report.js", 'console.log(await Bun.file("report.json").text())')
      for (const context of ["intake", "review"]) {
        yield* writeJson(`packages/${context}/domain/package.json`, {
          name: `@beep/${context}-domain`,
          version: "0.0.0",
          beep: { family: "context", context, layer: "domain" },
          devDependencies: context === "intake" ? { "@beep/review-domain": "workspace:*" } : {}
        })
      }
      yield* run(["boundaries", "--write"])
      yield* report({
        ...finding,
        from_zone: "@beep/intake-domain",
        from_path: "packages/intake/domain/src/Submit.ts",
        to_zone: "@beep/review-domain",
        to_path: "packages/review/domain/src/Batch.ts",
        import_specifier: "@beep/review-domain/Batch",
        via_path: "packages/review/domain/src/index.ts"
      })
      const exit = yield* Effect.exit(run(["boundaries", "--check"]))
      expectReportedExit(exit)
      const errors = yield* TestConsole.errorLines
      expect(errors).toContain(
        "- doctrine:domain-deny-implementation: @beep/intake-domain (domain) declares @beep/review-domain (domain)"
      )
      expect(errors).toContain(
        "- doctrine:domain-deny-implementation: packages/intake/domain/src/Submit.ts:7:3 imports @beep/review-domain/Batch (@beep/intake-domain/domain -> @beep/review-domain/domain)"
      )
    })
  )
  it.effect(
    "checks family order for peer and optional dependencies while allowing test tooling",
    Effect.fnUntraced(function* () {
      yield* temporaryWorkingDirectory
      yield* writeProjectFile("bun.lock", "")
      yield* writeJson("package.json", {
        name: "root",
        private: true,
        workspaces: ["packages/*/*"],
        scripts: { fallow: "bun report.js" }
      })
      yield* writeProjectFile("report.js", 'console.log(await Bun.file("report.json").text())')
      yield* writeJson("packages/tooling/tests/package.json", { name: "@beep/tests", version: "0.0.0" })
      yield* writeJson("packages/shared/domain/package.json", { name: "@beep/shared-domain", version: "0.0.0" })
      yield* writeJson("packages/foundation/core/package.json", {
        name: "@beep/core",
        version: "0.0.0",
        peerDependencies: { "@beep/io": "workspace:*" },
        devDependencies: { "@beep/tests": "workspace:*" }
      })
      yield* writeJson("packages/drivers/io/package.json", {
        name: "@beep/io",
        version: "0.0.0",
        optionalDependencies: { "@beep/shared-domain": "workspace:*" }
      })
      yield* run(["boundaries", "--write"])
      yield* report({
        ...finding,
        from_zone: "@beep/core",
        from_path: "packages/foundation/core/src/Rule.ts",
        to_zone: "@beep/tests",
        to_path: "packages/tooling/tests/src/index.ts",
        import_specifier: "@beep/tests"
      })
      const exit = yield* Effect.exit(run(["boundaries", "--check"]))
      expectReportedExit(exit)
      const errors = yield* TestConsole.errorLines
      expect(errors).toContain(
        "- doctrine:foundation-only-foundation: @beep/core (foundation) declares @beep/io (drivers)"
      )
      expect(errors).toContain(
        "- doctrine:drivers-only-foundation-and-drivers: @beep/io (drivers) declares @beep/shared-domain (domain)"
      )
      expect(errors).not.toContain(
        "- doctrine:foundation-only-foundation: @beep/core (foundation) declares @beep/tests (other)"
      )
      expect(errors).toContain(
        "- doctrine:foundation-only-foundation: packages/foundation/core/src/Rule.ts:7:3 imports @beep/tests (@beep/core/foundation -> @beep/tests/other)"
      )
    })
  )
})
