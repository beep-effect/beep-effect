import * as NodeURL from "node:url"

import { defineConfig, mergeConfig } from "vitest/config"

import shared from "../../../../vitest.shared.ts"

export default mergeConfig(
  shared,
  defineConfig({
    resolve: {
      alias: {
        "@beep/technical-drawing/internal/LabelOutline": NodeURL.fileURLToPath(
          new URL("./src/internal/LabelOutline.ts", import.meta.url)
        )
      }
    }
  })
)
