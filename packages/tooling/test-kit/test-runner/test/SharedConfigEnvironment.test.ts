import { describe, expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as Str from "effect/String"

const SHARED = new URL("../../../../../vitest.shared.ts", import.meta.url)

const environmentReads = (source: string) => {
  const count = (pattern: RegExp) => Str.split(source, pattern).length - 1
  const pathRuns = count(/\bEffect\.runSync\(Effect\.provide\(Path\.Path, NodePathLayer\.layer\)\)/)
  return {
    configCalls: count(/\bConfig\.(?:String|Int|Number|Boolean|NonEmptyString|schema)\(/),
    providers: count(/Effect\.provideService\(ConfigProvider\.ConfigProvider, /),
    otherSyncRuns: count(/\bEffect\.runSync\b/) - pathRuns
  }
}

const oneProvidedRead = { configCalls: 1, providers: 1, otherSyncRuns: 1 }

describe("package test aliases", () => {
  it("resolves every private test path only in the runner and only by its exact name", () => {
    const probe = [
      `const { default: shared } = await import("${SHARED.href}");`,
      'const { default: local } = await import("../vitest.config.ts");',
      'const { fileURLToPath } = await import("node:url");',
      'const { default: tests } = await import("../tsconfig.test.json");',
      "const resolve = (config, id) => config.resolve.alias.flatMap(({ find, replacement }) => {",
      '  const matches = typeof find === "string" ? id === find || id.startsWith(find + "/") : find.test(id);',
      "  return matches ? [id.replace(find, replacement)] : [];",
      "});",
      'const { deepStrictEqual, ok } = await import("node:assert");',
      "const paths = tests.compilerOptions.paths;",
      'ok(paths["@beep/test-runner/internal/seed"]);',
      "for (const [name, targets] of Object.entries(paths)) {",
      '  ok(!name.includes("*"));',
      '  const target = fileURLToPath(new URL("../" + targets[0], import.meta.url));',
      "  deepStrictEqual(resolve(local, name), [target]);",
      '  deepStrictEqual(resolve(local, name + "/extra"), []);',
      '  deepStrictEqual(resolve(local, "other/" + name), []);',
      "  deepStrictEqual(resolve(shared, name), []);",
      "}",
      'deepStrictEqual(resolve(local, "@beep/test-runner/internal/future"), []);'
    ]
    const result = Bun.spawnSync({
      cmd: ["bun", "-e", A.join(probe, "\n")],
      cwd: import.meta.dirname,
      stdout: "pipe",
      stderr: "pipe"
    })
    expect(result.success, Str.slice(0, 2000)(result.stderr.toString())).toBe(true)
  })
})

describe("the shared configuration's environment reads skip the default ConfigProvider, built once per worker at first use", () => {
  it(
    "leave a variable set after the import visible to the default provider of a fresh process",
    {
      timeout: 60_000
    },
    () => {
      const probe = [
        `await import("${SHARED.href}");`,
        'process.env.BEEP_SHARED_CONFIG_PROBE = "set after the import";',
        'const Config = await import("effect/Config");',
        'const Effect = await import("effect/Effect");',
        'process.stdout.write(Effect.runSync(Config.String("BEEP_SHARED_CONFIG_PROBE")));'
      ]
      const { BEEP_SHARED_CONFIG_PROBE: _unset, ...inherited } = Bun.env
      const result = Bun.spawnSync({
        cmd: ["bun", "-e", A.join(probe, "\n")],
        cwd: import.meta.dirname,
        env: inherited,
        stdout: "pipe",
        stderr: "pipe"
      })
      expect([result.success, result.stdout.toString()], Str.slice(0, 2000)(result.stderr.toString())).toEqual([
        true,
        "set after the import"
      ])
    }
  )

  it.effect.each(["vitest.shared.ts", "vitest.setup.ts"])("go through one read with its own provider in %s", (name) =>
    Effect.gen(function* () {
      const source = yield* Effect.promise(() => Bun.file(new URL(`../../../../../${name}`, import.meta.url)).text())
      expect(environmentReads(source)).toEqual(oneProvidedRead)
      const extraRead = A.join([source, 'Effect.runSync(Config.String("UNPROVIDED"))'], "\n")
      expect(environmentReads(extraRead)).toEqual({ configCalls: 2, providers: 1, otherSyncRuns: 2 })
    })
  )
})
