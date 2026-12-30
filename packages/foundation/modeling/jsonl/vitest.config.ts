import * as NodeURL from "node:url"

import { defineConfig, mergeConfig } from "vitest/config"

import shared from "../../../../vitest.shared.ts"

export default mergeConfig(
  shared,
  defineConfig({
    resolve: {
      alias: { "@beep/jsonl/internal/utf8": NodeURL.fileURLToPath(new URL("./src/internal/utf8.ts", import.meta.url)) }
    }
  })
)
