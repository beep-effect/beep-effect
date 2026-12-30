import * as NodeURL from "node:url"

import { defineConfig, mergeConfig } from "vitest/config"

import shared from "../../../vitest.shared.ts"

// decision: ported-suites-run-in-order
const portedSuiteOrder = {
  sequence: { concurrent: false }
}

export default mergeConfig(
  shared,
  defineConfig({
    resolve: {
      alias: {
        "@beep/github-actions/internal/GithubActionsId": NodeURL.fileURLToPath(
          new URL("./src/internal/GithubActionsId.ts", import.meta.url)
        ),
        "@beep/github-actions/internal/runner": NodeURL.fileURLToPath(
          new URL("./src/internal/runner.ts", import.meta.url)
        ),
        "@beep/github-actions/internal/runnerFile": NodeURL.fileURLToPath(
          new URL("./src/internal/runnerFile.ts", import.meta.url)
        )
      }
    },
    test: portedSuiteOrder
  })
)
