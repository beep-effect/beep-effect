import { afterAll, beforeAll, describe, expect, layer, vi } from "@effect/vitest"
import * as A from "effect/Array"
import * as ConfigProvider from "effect/ConfigProvider"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as Str from "effect/String"
import * as Command from "effect/cli/Command"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as TestConsole from "effect/testing/TestConsole"

import { vendorCommand } from "@beep/repo-cli/commands/Vendor"

import {
  NodeCommandTestLayer,
  expectReportedExit,
  temporaryWorkingDirectory,
  writeProjectFile
} from "./support/CommandTest.ts"
import { isText, pinnedFixture } from "./support/VendorAlchemy.ts"

beforeAll(() => {
  vi.stubEnv("GIT_CONFIG_GLOBAL", "/dev/null")
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1")
})
afterAll(() => {
  vi.unstubAllEnvs()
})

const runVendor = Command.runWith(vendorCommand, { version: "0.0.0" })

const withConsole = Effect.provideServiceEffect(Console.Console, TestConsole.make)

const withCacheHome = (cacheHome: string) =>
  Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ XDG_CACHE_HOME: cacheHome }))

const workingIn = Effect.fn("VendorAlchemyCommandTest.workingIn")(function* (root: string) {
  const before = yield* Effect.sync(() => process.cwd())
  yield* Effect.acquireRelease(
    Effect.sync(() => process.chdir(root)),
    () => Effect.sync(() => process.chdir(before))
  )
})

const errorText = Effect.map(TestConsole.errorLines, (lines) => A.filter(lines, isText))

layer(Layer.mergeAll(NodeCommandTestLayer, FetchHttpClient.layer, TestConsole.layer), { timeout: "60 seconds" })(
  "beep vendor command",
  (it) => {
    describe("help", () => {
      it.effect(
        "prints the vendor and alchemy command lists",
        Effect.fnUntraced(function* () {
          yield* runVendor([])
          yield* runVendor(["alchemy"])
          const logged = yield* TestConsole.logLines
          expect(A.filter(logged, isText)).toEqual([
            "Vendor commands:",
            "- bun run beep vendor alchemy check [--install]",
            "- bun run beep vendor alchemy repin <main|commit|pr:N[:commit]> [--install]",
            "Alchemy vendor commands:",
            "- bun run beep vendor alchemy check [--install]",
            "- bun run beep vendor alchemy repin <main|commit|pr:N[:commit]> [--install]"
          ])
        }, withConsole)
      )
    })

    describe("alchemy check", () => {
      it.effect(
        "reports a repository without a pin",
        Effect.fnUntraced(function* () {
          yield* temporaryWorkingDirectory
          yield* writeProjectFile("bun.lock", "")
          const exit = yield* Effect.exit(runVendor(["alchemy", "check"]))
          expectReportedExit(exit)
          const errors = yield* errorText
          expect(errors).toEqual(["Failed to read vendor/alchemy/sources.json"])
        }, withConsole)
      )

      it.effect(
        "passes on a repository that agrees with its pin",
        Effect.fnUntraced(function* () {
          const root = yield* pinnedFixture()
          yield* workingIn(root)
          const exit = yield* Effect.exit(runVendor(["alchemy", "check"]))
          expect(Exit.isSuccess(exit)).toBe(true)
        }, withConsole)
      )

      it.effect(
        "reports an install proof whose cache folder cannot be made",
        Effect.fnUntraced(function* () {
          const fs = yield* FileSystem.FileSystem
          const path = yield* Path.Path
          const root = yield* pinnedFixture()
          const elsewhere = yield* fs.makeTempDirectoryScoped()
          const notAFolder = path.join(elsewhere, "cache")
          yield* fs.writeFileString(notAFolder, "a file where the cache folder goes\n")
          yield* workingIn(root)
          const exit = yield* Effect.exit(runVendor(["alchemy", "check", "--install"]).pipe(withCacheHome(notAFolder)))
          expectReportedExit(exit)
          const errors = yield* errorText
          expect(A.some(errors, Str.endsWith("for the install proof"))).toBe(true)
        }, withConsole)
      )
    })

    describe("alchemy repin", () => {
      const notTarget = "nope is not a target: give main, a commit of 7 to 40 hex digits, or pr:<number>[:<commit>]"

      it.effect(
        "reports a target it cannot read, with and without the install proof",
        Effect.fnUntraced(function* () {
          const fs = yield* FileSystem.FileSystem
          const cacheHome = yield* fs.makeTempDirectoryScoped()
          yield* temporaryWorkingDirectory
          yield* writeProjectFile("bun.lock", "")
          const plain = yield* Effect.exit(runVendor(["alchemy", "repin", "nope"]))
          expectReportedExit(plain)
          const proved = yield* Effect.exit(
            runVendor(["alchemy", "repin", "nope", "--install"]).pipe(withCacheHome(cacheHome))
          )
          expectReportedExit(proved)
          const errors = yield* errorText
          expect(errors).toEqual([notTarget, notTarget])
        }, withConsole)
      )
    })
  }
)
