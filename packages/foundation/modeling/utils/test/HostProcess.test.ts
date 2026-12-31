import * as NodeServices from "@effect/platform-node/NodeServices"
import { describe, expect } from "@effect/vitest"
import * as A from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"
import * as Str from "effect/String"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"

import { it } from "@beep/test-runner"
import {
  HostProcessArchitecture,
  HostProcessPlatform,
  currentHostArchitecture,
  currentHostPlatform
} from "@beep/utils/HostProcess"

const decodeGuardOutput = S.decodeUnknownEffect(S.fromJsonString(S.Struct({ platform: S.String, arch: S.String })))

describe("HostProcess", () => {
  it("reads the real host platform and architecture on a Node-compatible runtime", () => {
    expect(currentHostPlatform.length).toBeGreaterThan(0)
    expect(currentHostPlatform).not.toBe("browser")
    expect(currentHostArchitecture.length).toBeGreaterThan(0)
    expect(currentHostArchitecture).not.toBe("unknown")
  })

  it.effect(
    "defaults the Effect references to the module constants",
    Effect.fnUntraced(function* () {
      const HostProcessPlatform1 = yield* HostProcessPlatform
      expect(HostProcessPlatform1).toBe(currentHostPlatform)
      const HostProcessArchitecture2 = yield* HostProcessArchitecture
      expect(HostProcessArchitecture2).toBe(currentHostArchitecture)
    })
  )

  it.effect(
    "reads overrides registered under the original repo-utils keys",
    Effect.fnUntraced(function* () {
      const platform = Context.Reference<string>("@beep/repo-utils/HostProcess/HostProcessPlatform", {
        defaultValue: () => "missing-platform"
      })
      const architecture = Context.Reference<string>("@beep/repo-utils/HostProcess/HostProcessArchitecture", {
        defaultValue: () => "missing-architecture"
      })
      const values = yield* Effect.all([HostProcessPlatform, HostProcessArchitecture], { concurrency: 1 }).pipe(
        Effect.provideService(platform, "fixture-platform"),
        Effect.provideService(architecture, "fixture-architecture")
      )
      expect(values).toEqual(["fixture-platform", "fixture-architecture"])
    })
  )

  it.effect(
    "lets tests pin the platform and architecture via provideService",
    Effect.fnUntraced(function* () {
      const pinned = yield* Effect.all([HostProcessPlatform, HostProcessArchitecture], { concurrency: 1 }).pipe(
        Effect.provideService(HostProcessPlatform, "win32"),
        Effect.provideService(HostProcessArchitecture, "arm64")
      )
      expect(pinned).toEqual(["win32", "arm64"])
    })
  )
})

it.layer(NodeServices.layer, { timeout: "5 seconds" })("HostProcess browser-eval guard", (it) => {
  it.effect(
    "evaluates the @beep/utils barrel without a process global",
    Effect.fnUntraced(function* () {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const script = A.join(
        [
          "delete globalThis.process;",
          'const mod = await import("@beep/utils");',
          "console.log(JSON.stringify({ platform: mod.currentHostPlatform, arch: mod.currentHostArchitecture }));"
        ],
        "\n"
      )
      const command = ChildProcess.make("bun", ["-e", script], {
        cwd: import.meta.dirname,
        stdout: "pipe",
        stderr: "inherit"
      })
      const output = yield* spawner.string(command)
      const decodedGuardOutput = yield* decodeGuardOutput(Str.trim(output))
      expect(
        decodedGuardOutput,
        "a browser bundle has no process global, so the barrel must not throw and the host constants take their fallbacks"
      ).toEqual({ platform: "browser", arch: "unknown" })
    }),
    30_000
  )
})
