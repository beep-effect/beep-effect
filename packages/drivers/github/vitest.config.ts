import * as NodeURL from "node:url"

import { defineConfig, mergeConfig } from "vitest/config"

import shared from "../../../vitest.shared.ts"

// decision: ported-suites-run-sequentially
const sequentialSuiteOrder = {
  sequence: { concurrent: false }
}

export default mergeConfig(
  shared,
  defineConfig({
    resolve: {
      alias: {
        "@beep/github/internal/client": NodeURL.fileURLToPath(new URL("./src/internal/client.ts", import.meta.url)),
        "@beep/github/internal/headers": NodeURL.fileURLToPath(new URL("./src/internal/headers.ts", import.meta.url)),
        "@beep/github/internal/ids": NodeURL.fileURLToPath(new URL("./src/internal/ids.ts", import.meta.url)),
        "@beep/github/internal/octokit": NodeURL.fileURLToPath(new URL("./src/internal/octokit.ts", import.meta.url)),
        "@beep/github/internal/paginate": NodeURL.fileURLToPath(new URL("./src/internal/paginate.ts", import.meta.url))
      }
    },
    test: sequentialSuiteOrder
  })
)
