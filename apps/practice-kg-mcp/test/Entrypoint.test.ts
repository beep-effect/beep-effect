import * as BunServices from "@effect/platform-bun/BunServices"
import { describe, expect, vi } from "@effect/vitest"
import * as A from "effect/Array"
import * as ConfigProvider from "effect/ConfigProvider"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Stdio from "effect/Stdio"
import * as TestConsole from "effect/testing/TestConsole"

import { it, provideScopedLayer } from "@beep/test-runner"
import { fixtureDefect } from "@beep/test-runner/Fixture"

import { SelfCheckFailure } from "../src/PracticeKgMcp.errors.ts"
import { layerShapeOnlyStderr } from "../src/runtime/Stderr.ts"

const invoke = Effect.fnUntraced(
  function* <A, E>(
    { program }: { readonly program: Effect.Effect<A, E, BunServices.BunServices> },
    args: ReadonlyArray<string>,
    env: Record<string, string>
  ) {
    const outcome = yield* program.pipe(
      Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown(env)),
      provideScopedLayer(layerShapeOnlyStderr),
      provideScopedLayer(Stdio.layerTest({ args: Effect.succeed(args) })),
      Effect.result
    )
    expect(outcome).toMatchObject({ _tag: "Failure", failure: expect.any(SelfCheckFailure) })
    return yield* TestConsole.logLines
  },
  Effect.provideServiceEffect(Console.Console, TestConsole.make)
)

describe("process entrypoint", { concurrent: false }, () => {
  const main =
    vi.fn<(program: Effect.Effect<unknown, SelfCheckFailure>, options?: { disableErrorReporting?: boolean }) => void>()
  vi.doMock("@effect/platform-bun", () => ({ BunRuntime: { runMain: main } }))

  it.layer(BunServices.layer)("server command", (it) => {
    it.effect(
      "chooses the flag before either environment variable and reserves stdout for self-check",
      Effect.fnUntraced(function* () {
        const installed = vi.fn(() => ({}))
        vi.doMock("../src/NativeAddon.install.ts", installed)
        vi.doMock("@beep/law-practice-server/PracticeKgHost", (load) => {
          expect(installed).toHaveBeenCalledOnce()
          return load()
        })
        vi.doMock("../../../node_modules/@electric-sql/pglite/dist/initdb.wasm", () => ({}))
        vi.doMock("../../../node_modules/@electric-sql/pglite/dist/pglite.data", () => ({}))
        vi.doMock("../../../node_modules/@electric-sql/pglite/dist/pglite.wasm", () => ({}))
        const Entry = yield* Effect.promise(() => import("../src/entrypoint.ts"))
        const register = yield* Effect.acquireRelease(
          Effect.sync(() => vi.spyOn(Entry, "runEntrypoint")),
          (spy) => Effect.sync(() => spy.mockRestore())
        )
        yield* Effect.promise(() => import("../src/bin.ts"))
        const [entry] = yield* Effect.fromOption(
          A.findFirst(register.mock.calls, ([input]) => input.logger === layerShapeOnlyStderr && input.isMain !== true)
        )
        expect(entry.isMain).toBeFalsy()
        expect(entry.logger).toBe(layerShapeOnlyStderr)
        const fs = yield* FileSystem.FileSystem
        const flag = yield* fs.makeTempDirectoryScoped()
        const configured = yield* fs.makeTempDirectoryScoped()
        const short = yield* fs.makeTempDirectoryScoped()
        const env = { PRACTICE_KG_BUNDLE_DIR: configured, BUNDLE_DIR: short }
        const fromFlag = yield* invoke(entry, ["--self-check", "--bundle-dir", flag], env)
        expect(fromFlag).toEqual([expect.stringContaining(flag)])
        const fromConfig = yield* invoke(entry, ["--self-check"], env)
        expect(fromConfig).toEqual([expect.stringContaining(configured)])
        const fromShort = yield* invoke(entry, ["--self-check"], { BUNDLE_DIR: short })
        expect(fromShort).toEqual([expect.stringContaining(short)])
        const missing = yield* invoke(entry, ["--self-check"], {})
        expect(missing).toEqual([expect.stringContaining("Provide --bundle-dir")])
        const serving = yield* invoke(entry, [], {})
        expect(serving).toEqual([])
      })
    )
  })

  it.effect(
    "runs main only for the executable and suppresses duplicate refusal reports",
    Effect.fnUntraced(
      function* () {
        const { runEntrypoint } = yield* Effect.promise(() => import("../src/entrypoint.ts"))
        const refusal = SelfCheckFailure.make({ message: "already printed" })
        const program = Effect.fail(refusal)
        runEntrypoint({ isMain: false, program })
        expect(main).not.toHaveBeenCalled()
        runEntrypoint({ isMain: true, program, logger: layerShapeOnlyStderr })
        const [run, options] = main.mock.calls[0] ?? []
        if (run === undefined) return yield* fixtureDefect("Missing main")
        expect(options).toEqual({ disableErrorReporting: true })
        const error = yield* Effect.result(run)
        expect(error).toMatchObject({ _tag: "Failure", failure: refusal })
        const stderr = yield* TestConsole.errorLines
        expect(stderr).toEqual([])
        runEntrypoint({ isMain: true, program: Effect.void })
        expect(main).toHaveBeenNthCalledWith(2, expect.anything())
      },
      Effect.provideServiceEffect(Console.Console, TestConsole.make)
    )
  )
})
