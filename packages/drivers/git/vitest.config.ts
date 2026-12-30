import * as NodeURL from "node:url"

import { defineConfig, mergeConfig } from "vitest/config"

import shared from "../../../vitest.shared.ts"

// decision: staged-integration-fixtures-run-in-order
const stagedFixtureOrder = {
  sequence: { concurrent: false }
}

export default mergeConfig(
  shared,
  defineConfig({
    resolve: {
      alias: {
        "@beep/git/internal/parsers": NodeURL.fileURLToPath(new URL("./src/internal/parsers.ts", import.meta.url)),
        "@beep/git/internal/run": NodeURL.fileURLToPath(new URL("./src/internal/run.ts", import.meta.url))
      }
    },
    test: stagedFixtureOrder
  })
)
