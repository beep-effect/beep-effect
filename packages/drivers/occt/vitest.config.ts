import * as NodeURL from "node:url"

import { defineConfig, mergeConfig } from "vitest/config"

import shared from "../../../vitest.shared.ts"

export default mergeConfig(
  shared,
  defineConfig({
    resolve: {
      alias: {
        "@beep/occt/internal/kernel": NodeURL.fileURLToPath(new URL("./src/internal/kernel.ts", import.meta.url)),
        "@beep/occt/internal/shading": NodeURL.fileURLToPath(new URL("./src/internal/shading.ts", import.meta.url))
      }
    }
  })
)
