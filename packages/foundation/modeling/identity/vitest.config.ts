import * as NodeURL from "node:url"

import { defineConfig, mergeConfig } from "vitest/config"

import shared from "../../../../vitest.shared.ts"

export default mergeConfig(
  shared,
  defineConfig({
    resolve: {
      alias: [
        {
          find: /^@beep\/identity\/internal\/(generated\/Registry\.data|schemaStatics)$/,
          replacement: NodeURL.fileURLToPath(new URL("./src/internal/$1.ts", import.meta.url))
        }
      ]
    },
    test: {
      isolate: true
    }
  })
)
