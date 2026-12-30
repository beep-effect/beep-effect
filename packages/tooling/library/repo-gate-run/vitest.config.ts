import * as NodeURL from "node:url"

import { defineConfig, mergeConfig } from "vitest/config"

import shared from "../../../../vitest.shared.ts"

export default mergeConfig(
  shared,
  defineConfig({
    resolve: {
      alias: {
        "@beep/repo-gate-run/internal/RepoGateRunId": NodeURL.fileURLToPath(
          new URL("./src/internal/RepoGateRunId.ts", import.meta.url)
        )
      }
    }
  })
)
