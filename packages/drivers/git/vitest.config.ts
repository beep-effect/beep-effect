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
        "@beep/git/internal/GitId": NodeURL.fileURLToPath(new URL("./src/internal/GitId.ts", import.meta.url)),
        "@beep/git/internal/classification": NodeURL.fileURLToPath(
          new URL("./src/internal/classification.ts", import.meta.url)
        ),
        "@beep/git/internal/execution": NodeURL.fileURLToPath(new URL("./src/internal/execution.ts", import.meta.url)),
        "@beep/git/internal/parsers": NodeURL.fileURLToPath(new URL("./src/internal/parsers.ts", import.meta.url)),
        "@beep/git/internal/run": NodeURL.fileURLToPath(new URL("./src/internal/run.ts", import.meta.url)),
        "@beep/git/internal/sshEnvironment": NodeURL.fileURLToPath(
          new URL("./src/internal/sshEnvironment.ts", import.meta.url)
        )
      }
    },
    test: stagedFixtureOrder
  })
)
