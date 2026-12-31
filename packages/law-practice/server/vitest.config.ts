import { defineConfig, mergeConfig } from "vitest/config"

import shared, { vitestAliases } from "../../../vitest.shared.ts"
import tests from "./test/tsconfig.json" with { type: "json" }

export default mergeConfig(
  shared,
  defineConfig({
    resolve: {
      alias: vitestAliases(new URL("./test/tsconfig.json", import.meta.url))(tests.compilerOptions.paths)
    }
  })
)
