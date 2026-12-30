import * as NodeURL from "node:url"

import { defineConfig, mergeConfig } from "vitest/config"

import shared from "../../../vitest.shared.ts"

export default mergeConfig(
  shared,
  defineConfig({
    resolve: {
      alias: {
        "@beep/commands/internal/capture": NodeURL.fileURLToPath(new URL("./src/internal/capture.ts", import.meta.url))
      }
    },
    test: {}
  })
)
