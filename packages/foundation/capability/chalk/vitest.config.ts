import * as NodeURL from "node:url"

import { defineConfig, mergeConfig } from "vitest/config"

import shared from "../../../../vitest.shared.ts"

export default mergeConfig(
  shared,
  defineConfig({
    resolve: {
      alias: {
        "@beep/chalk/internal/ChalkRuntime": NodeURL.fileURLToPath(
          new URL("./src/internal/ChalkRuntime.ts", import.meta.url)
        ),
        "@beep/chalk/internal/ChalkSchema": NodeURL.fileURLToPath(
          new URL("./src/internal/ChalkSchema.ts", import.meta.url)
        ),
        "@beep/chalk/internal/SupportsColor": NodeURL.fileURLToPath(
          new URL("./src/internal/SupportsColor.ts", import.meta.url)
        )
      }
    }
  })
)
