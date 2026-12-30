import { defineConfig, mergeConfig } from "vitest/config"

import shared from "../../../../vitest.shared.ts"

export default mergeConfig(
  shared,
  defineConfig({
    test: {
      server: {
        deps: {
          inline: [/[\\/]node_modules[\\/]alchemy[\\/]/, /[\\/]node_modules[\\/]@alchemy\.run[\\/]/]
        }
      }
    }
  })
)
