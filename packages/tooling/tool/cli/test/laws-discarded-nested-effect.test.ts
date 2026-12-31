import { describe, expect } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Ref from "effect/Ref"
import * as Command from "effect/cli/Command"
import * as TestConsole from "effect/testing/TestConsole"

import { lawsCommand } from "@beep/repo-cli/test/Laws"
import { findRepoRoot } from "@beep/repo-utils"
import { it } from "@beep/test-runner"

import { NodeTestLayer, gitFixture, temporaryWorkingDirectory, writeProjectFile } from "./support/CommandTest.ts"

const run = Command.runWith(lawsCommand, { version: "0.0.0" })
const law = "discarded-nested-effect"
const source = `import * as E from "effect/Effect"
import { sync as defer, asVoid as drop, as as replace } from "effect/Effect"
import { pipe as through } from "effect/Function"
declare const save: () => E.Effect<number, Error>
E.sync(save).pipe(E.asVoid)
E.sync(() => E.log("lost")).pipe(E.as(0), E.asVoid)
through(defer(save), drop)
E.asVoid(E.sync(save))
replace(defer(save), 0)
E["sync"](save).pipe(E.asVoid)
E.asVoid((E.sync(save) satisfies E.Effect<unknown>))
E.as(E.sync(() => [1].push(2)), 0)
E.sync(save).pipe(E.flatten, E.asVoid)
E.sync(() => Math.random() ? save() : 1).pipe(E.asVoid)
const fake = (drop: typeof E.asVoid) => drop(E.sync(save))
const shadow = (E: { sync: typeof defer }) => drop(E.sync(save))
const other = (through: typeof import("effect/Function").pipe) => through(E.sync(save), drop)
declare const uncertain: () => unknown
E.asVoid(E.sync(uncertain))
declare const local: () => {readonly "~effect/Effect": string}
E.asVoid(E.sync(local))
E.suspend(save).pipe(E.asVoid)
E.sync(save).pipe()
const inline = () => (() => 1)()
declare const mapped: Record<"asVoid", typeof E.asVoid>
mapped.asVoid(E.sync(save))
declare const dynamic: any
dynamic.asVoid(E.sync(save))
`
it.layer(NodeTestLayer, { timeout: "60 seconds" })((it) => {
  describe(law, { concurrent: false }, () => {
    it.effect(
      "distinguishes a discarded write from a composed write",
      Effect.fnUntraced(function* () {
        const ref = yield* Ref.make(0)
        const save = () => Ref.set(ref, 1)
        const nested = Effect.sync(save)
        yield* nested.pipe(Effect.asVoid)
        const dropped = yield* Ref.get(ref)
        expect(dropped).toBe(0)
        yield* Effect.suspend(save).pipe(Effect.asVoid)
        const composed = yield* Ref.get(ref)
        expect(composed).toBe(1)
      })
    )
    it.effect(
      "fails closed for candidates without a TypeScript project",
      Effect.fnUntraced(function* () {
        const root = yield* temporaryWorkingDirectory
        yield* writeProjectFile("apps/x/src/example.ts", source)
        yield* gitFixture(root)
        const failure = yield* Effect.flip(run([law, "--check"]))
        expect(failure).toMatchObject({
          _tag: "DiscardedNestedEffectError",
          message: expect.stringContaining("Missing project for apps/x/src/example.ts")
        })
      })
    )
    it.effect(
      "finds renamed standalone imports without a namespace match",
      Effect.fnUntraced(function* () {
        const repo = yield* findRepoRoot()
        const root = yield* temporaryWorkingDirectory
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        yield* writeProjectFile(
          "apps/x/src/example.ts",
          A.join(
            [
              'import { sync as defer, asVoid as drop, succeed } from "effect/Effect"',
              'import { pipe as through } from "effect/Function"',
              "through(defer(() => succeed(1)), drop)"
            ],
            "\n"
          )
        )
        yield* writeProjectFile(
          "apps/x/src/safe.ts",
          'import * as E from "effect/Effect"\nE["asVoid"](E.succeed(1))\nE.sync(() => 0).pipe(E.flatten)'
        )
        yield* writeProjectFile(
          "apps/x/src/curried.ts",
          'import * as E from "effect/Effect"\nE.as(0)(E.sync(() => E.log("lost")))\nE.as(0)(E.sync(() => 1))'
        )
        yield* writeProjectFile("apps/x/src/noop.ts", "const noop = () => 1")
        yield* writeProjectFile("apps/x/src/local.ts", "const sync = () => 1 as number\nvoid (() => sync())()")
        yield* writeProjectFile("apps/x/src/other.ts", 'import * as E from "effect/Effect"\nE.sync(() => 0)')
        yield* writeProjectFile(
          "apps/x/tsconfig.json",
          '{"compilerOptions":{"module":"esnext","moduleResolution":"bundler"}}'
        )
        yield* gitFixture(root)
        yield* fs.symlink(path.join(repo, "node_modules"), path.join(root, "node_modules"))
        yield* run([law])
        const lines = yield* TestConsole.logLines
        expect(lines).toContain("[discarded-nested-effect] typed_files=2")
        expect(lines).toContain("[discarded-nested-effect] findings=2")
        expect(lines).toContainEqual(expect.stringContaining("apps/x/src/curried.ts:2:9-"))
        expect(lines).toContainEqual(expect.stringContaining("apps/x/src/example.ts:3:9-3:32"))
      })
    )
    it.effect(
      "reports the sync call only when its returned Effect is discarded immediately",
      Effect.fnUntraced(function* () {
        const repo = yield* findRepoRoot()
        const root = yield* temporaryWorkingDirectory
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        yield* writeProjectFile("packages/x/test/example.ts", source)
        yield* writeProjectFile("packages/x/generated/example.ts", source)
        yield* writeProjectFile("packages/x/test/example.d.ts", source)
        yield* writeProjectFile(
          "packages/x/tsconfig.test.json",
          '{"compilerOptions":{"strict":true,"module":"esnext","moduleResolution":"bundler"},"include":["test"]}'
        )
        yield* gitFixture(root)
        yield* fs.symlink(path.join(repo, "node_modules"), path.join(root, "node_modules"))
        yield* run([law])
        const lines = yield* TestConsole.logLines
        expect(lines).toContain("[discarded-nested-effect] findings=7")
        for (const line of [5, 6, 7, 8, 9, 10, 11])
          expect(lines).toContainEqual(expect.stringContaining(`packages/x/test/example.ts:${line}:`))
        const strict = yield* Effect.exit(run([law, "--check"]))
        expect(Exit.isFailure(strict)).toBe(true)
      })
    )
  })
})
