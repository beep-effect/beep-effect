import * as NodeURL from "node:url"

import { defineConfig, mergeConfig } from "vitest/config"

import shared, { vitestAliases, vitestDoctestActive } from "../../../../vitest.shared.ts"
import tests from "./tsconfig.test.json" with { type: "json" }

const doctestAliases = vitestDoctestActive
  ? [{ find: "@", replacement: NodeURL.fileURLToPath(new URL("./src", import.meta.url)) }]
  : []

export default mergeConfig(
  shared,
  defineConfig({
    resolve: {
      alias: [...doctestAliases, ...vitestAliases(new URL(import.meta.url))(tests.compilerOptions.paths)]
    }
  })
)
