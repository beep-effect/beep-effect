import * as NodeURL from "node:url"

import { defineConfig, mergeConfig } from "vitest/config"

import shared from "../../../../vitest.shared.ts"

// decision: sequential-isolated-test-files
const sequentialIsolatedTestFiles = {
  isolate: true,
  sequence: {
    concurrent: false
  }
}

export default mergeConfig(
  shared,
  defineConfig({
    resolve: {
      alias: {
        "@beep/repo-workspaces/internal": NodeURL.fileURLToPath(new URL("./src/internal", import.meta.url))
      }
    },
    test: sequentialIsolatedTestFiles
  })
)
