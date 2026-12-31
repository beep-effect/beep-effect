import { defineConfig, mergeConfig } from "vitest/config"

import shared, { vitestAliases } from "../../../vitest.shared.ts"
import tests from "./tsconfig.test.json" with { type: "json" }

// decision: staged-integration-fixtures-run-in-order
const stagedFixtureOrder = {
  sequence: { concurrent: false }
}

export default mergeConfig(
  shared,
  defineConfig({
    resolve: {
      alias: vitestAliases(new URL(import.meta.url))(tests.compilerOptions.paths)
    },
    test: stagedFixtureOrder
  })
)
