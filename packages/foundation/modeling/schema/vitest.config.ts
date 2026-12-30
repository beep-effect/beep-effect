import * as NodeURL from "node:url"

import { defineConfig, mergeConfig } from "vitest/config"

import shared from "../../../../vitest.shared.ts"

export default mergeConfig(
  shared,
  defineConfig({
    resolve: {
      alias: {
        "@beep/schema/SchemaUtils/internal/staticDescriptors": NodeURL.fileURLToPath(
          new URL("./src/SchemaUtils/internal/staticDescriptors.ts", import.meta.url)
        )
      }
    }
  })
)
