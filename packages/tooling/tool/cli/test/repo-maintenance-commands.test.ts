import { NodeServices } from "@effect/platform-node"
import { expect } from "@effect/vitest"
import * as A from "effect/Array"
import * as Cause from "effect/Cause"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as Str from "effect/String"
import * as Command from "effect/cli/Command"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as TestConsole from "effect/testing/TestConsole"

import { Git } from "@beep/git/Git"
import { pruneTsgoBackups, versionSyncCommand } from "@beep/repo-cli/commands/VersionSync"
import { it } from "@beep/test-runner"
import { fixtureDefect } from "@beep/test-runner/Fixture"

const runVersionSync = Command.runWith(versionSyncCommand, { version: "0.0.0" })

const lines = (logged: ReadonlyArray<unknown>) => A.map(logged, (line) => `${line}`)
const loggedLines = Effect.map(TestConsole.logLines, lines)
const errorLines = Effect.map(TestConsole.errorLines, lines)

const warningsAsErrors = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Console.consoleWith((console) =>
    Effect.provideService(effect, Console.Console, { ...console, warn: (...args) => console.error(...args) })
  )

const prunePrefixed = Effect.map(errorLines, A.filter(Str.startsWith("[prune-tsgo-backups]")))

const platformWithGit = Layer.mergeAll(NodeServices.layer, Git.layerTest(), FetchHttpClient.layer)

it.layer(platformWithGit, { timeout: "60 seconds" })("repo maintenance commands in-process", (it) => {
  it.effect(
    "prunes the directory the command resolves as current",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "toolchain-command-" })
      const binary = path.join(root, "node_modules", "@tsrs", "linux-x64")
      yield* fs.makeDirectory(binary, { recursive: true })
      yield* fs.writeFileString(path.join(binary, "tsrs.original.3"), "rotation")
      yield* fs.writeFileString(path.join(binary, "tsrs.original"), "original")
      const resolvedHere = Path.Path.of({
        ...path,
        resolve: (...segments) => (A.join(segments, "/") === "." ? root : path.resolve(...segments))
      })
      yield* runVersionSync(["--prune-tsgo-backups"]).pipe(Effect.provideService(Path.Path, resolvedHere))
      const rotationKept = yield* fs.exists(path.join(binary, "tsrs.original.3"))
      const original = yield* fs.readFileString(path.join(binary, "tsrs.original"))
      const logged = yield* loggedLines
      expect(rotationKept).toBe(false)
      expect(original).toBe("original")
      expect(logged).toContain("[prune-tsgo-backups] reclaimed ~0 MB of stale binary backups")
    })
  )

  it.effect(
    "stays silent on a fresh clone and turns every failure or defect into a skip warning",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const fresh = yield* fs.makeTempDirectoryScoped({ prefix: "toolchain-fresh-" })
      yield* pruneTsgoBackups(fresh).pipe(warningsAsErrors)
      const freshWarnings = yield* prunePrefixed
      expect(freshWarnings).toEqual([])
      const invalid = yield* fs.makeTempDirectoryScoped({ prefix: "toolchain-invalid-" })
      yield* fs.makeDirectory(path.join(invalid, "node_modules"))
      yield* fs.writeFileString(path.join(invalid, "node_modules", "@typescript"), "not a directory")
      yield* pruneTsgoBackups(invalid).pipe(warningsAsErrors)
      const defective = FileSystem.makeNoop({ exists: () => fixtureDefect("injected defect") })
      yield* pruneTsgoBackups(fresh).pipe(warningsAsErrors, Effect.provideService(FileSystem.FileSystem, defective))
      const nonError = FileSystem.makeNoop({ exists: () => Effect.die(404) })
      yield* pruneTsgoBackups(fresh).pipe(warningsAsErrors, Effect.provideService(FileSystem.FileSystem, nonError))
      for (const cause of [Cause.empty, Cause.interrupt()]) {
        const missing = FileSystem.makeNoop({ exists: () => Effect.failCause(cause) })
        yield* pruneTsgoBackups(fresh).pipe(warningsAsErrors, Effect.provideService(FileSystem.FileSystem, missing))
      }
      const warned = yield* prunePrefixed
      expect(warned).toHaveLength(5)
      expect(warned[0]).toMatch(/^\[prune-tsgo-backups\] skipped: .+$/u)
      expect(warned[1]).toBe("[prune-tsgo-backups] skipped: injected defect")
      expect(warned[2]).toBe("[prune-tsgo-backups] skipped: 404")
      expect(warned[3]).toBe("[prune-tsgo-backups] skipped: Empty cause")
      expect(warned[4]).toBe("[prune-tsgo-backups] skipped: All fibers interrupted without error")
    })
  )
})
