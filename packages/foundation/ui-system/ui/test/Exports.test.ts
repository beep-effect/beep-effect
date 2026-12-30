import * as NodeModule from "node:module"

import { expect } from "@effect/vitest"
import * as R from "effect/Record"
import * as Str from "effect/String"

import { it } from "@beep/test-runner"

import generator from "../components.json" with { type: "json" }
import manifest from "../package.json" with { type: "json" }
import config from "../tsconfig.json" with { type: "json" }

const consumer = NodeModule.createRequire(import.meta.url)

it("resolves the public Button and library leaves without exposing their implementation paths", () => {
  expect(consumer.resolve("@beep/ui/components/Button")).toMatch(/Button\.component\.tsx$/)
  expect(consumer.resolve("@beep/ui/lib/index")).toMatch(/lib\/index\.ts$/)
  expect(consumer.resolve("@beep/ui/lib/url")).toMatch(/lib\/url\.ts$/)
  expect(consumer.resolve("@beep/ui/lib/utils")).toMatch(/lib\/utils\.ts$/)
  expect(() => consumer.resolve("@beep/ui/components/Button.component")).toThrow()
  expect(() => consumer.resolve("@beep/ui/themes/ThemeMode.value")).toThrow()
  expect(() => consumer.resolve("@beep/ui/src/lib/utils.ts")).toThrow()
})

it("keeps source and distribution exports explicit and aligned", () => {
  expect(manifest.publishConfig.exports).toEqual(
    R.map(manifest.exports, (target) => Str.replace(target, /^\.\/src\/(.+)\.tsx?$/, "./dist/$1.js"))
  )
  for (const leaf of R.keys(manifest.exports)) {
    expect(leaf).not.toContain("*")
    expect(leaf).not.toContain("/src/")
  }
})

it("gives shadcn exact output directories without redirecting component imports", () => {
  expect(generator.aliases.components).toBe(generator.aliases.ui)
  expect(config.compilerOptions.paths).toEqual({ [generator.aliases.ui]: ["./src/components"] })
  expect(manifest.imports).toEqual({ [generator.aliases.lib]: "./src/lib" })
  expect(consumer.resolve(generator.aliases.utils)).toBe(consumer.resolve("@beep/ui/lib/utils"))
})
