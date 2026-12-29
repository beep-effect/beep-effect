import { describe, expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as Str from "effect/String"

import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner"
import type { VendorRun } from "@beep/repo-cli/test/Vendor"
import { VendorRuns } from "@beep/repo-cli/test/Vendor"

import { provideSpawner } from "./support/ScriptedProcess.ts"
import { failureMessage } from "./support/VendorAlchemy.ts"

const ranWith = (spawner: ScriptedSpawner, run: VendorRun) =>
  Layer.build(VendorRuns.layer).pipe(
    Effect.flatMap((services) => Context.get(services, VendorRuns).run(run)),
    Effect.scoped,
    provideSpawner(spawner),
    Effect.exit
  )

const spawned = (spawner: ScriptedSpawner) =>
  A.map(spawner.spawns, ({ command, args, cwd, env, extendEnv, options }) => ({
    command,
    args,
    cwd,
    env,
    extendEnv,
    stdio: [options.stdin, options.stdout, options.stderr]
  }))

describe("vendor alchemy runs", () => {
  it.effect("runs a command in its folder with its environment added to this one and returns its exit code", () =>
    Effect.gen(function* () {
      const spawner = ScriptedSpawner.make(() => ({ exit: 3 }))
      const exit = yield* ranWith(spawner, {
        command: "bun",
        args: ["install", "--frozen-lockfile"],
        cwd: "/repo",
        env: { HTTPS_PROXY: "http://127.0.0.1:4873" }
      })
      expect(exit).toStrictEqual(Exit.succeed(3))
      expect(spawned(spawner)).toEqual([
        {
          command: "bun",
          args: ["install", "--frozen-lockfile"],
          cwd: "/repo",
          env: { HTTPS_PROXY: "http://127.0.0.1:4873" },
          extendEnv: true,
          stdio: ["inherit", "inherit", "inherit"]
        }
      ])
    })
  )

  it.effect("adds nothing to the environment of a run that names none", () =>
    Effect.gen(function* () {
      const spawner = ScriptedSpawner.make(() => ({}))
      const exit = yield* ranWith(spawner, { command: "bun", args: ["--version"], cwd: "/repo" })
      expect(exit).toStrictEqual(Exit.succeed(0))
      expect(A.map(spawned(spawner), ({ env, extendEnv }) => ({ env, extendEnv }))).toEqual([
        { env: {}, extendEnv: true }
      ])
    })
  )

  it.effect("fails with the command's name when it cannot be run", () =>
    Effect.gen(function* () {
      const spawner = ScriptedSpawner.make((command) => ScriptedSpawner.notFound(command))
      const exit = yield* ranWith(spawner, { command: "bun", args: ["install"], cwd: "/repo" })
      expect(Str.startsWith("bun could not be run: ")(failureMessage(exit))).toBe(true)
    })
  )
})
