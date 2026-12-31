import * as NodeURL from "node:url"

import { defineConfig, mergeConfig } from "vitest/config"

import shared from "../../../../vitest.shared.ts"

export default mergeConfig(
  shared,
  defineConfig({
    resolve: {
      alias: [
        {
          find: /^@beep\/infra-turbo-cache\/internal\/StateReader$/,
          replacement: NodeURL.fileURLToPath(new URL("./src/internal/StateReader.ts", import.meta.url))
        }
      ]
    }
  })
)
