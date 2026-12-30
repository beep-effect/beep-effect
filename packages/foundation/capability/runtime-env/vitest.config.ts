import * as NodeURL from "node:url"

import { defineConfig, mergeConfig } from "vitest/config"

import shared from "../../../../vitest.shared.ts"

export default mergeConfig(
  shared,
  defineConfig({
    resolve: {
      alias: {
        "@beep/runtime-env/internal/agentCi": NodeURL.fileURLToPath(
          new URL("./src/internal/agentCi.ts", import.meta.url)
        ),
        "@beep/runtime-env/internal/colorDepth": NodeURL.fileURLToPath(
          new URL("./src/internal/colorDepth.ts", import.meta.url)
        ),
        "@beep/runtime-env/internal/envRecord": NodeURL.fileURLToPath(
          new URL("./src/internal/envRecord.ts", import.meta.url)
        ),
        "@beep/runtime-env/internal/osc8/detect": NodeURL.fileURLToPath(
          new URL("./src/internal/osc8/detect.ts", import.meta.url)
        ),
        "@beep/runtime-env/internal/osc8/env": NodeURL.fileURLToPath(
          new URL("./src/internal/osc8/env.ts", import.meta.url)
        ),
        "@beep/runtime-env/internal/osc8/semver": NodeURL.fileURLToPath(
          new URL("./src/internal/osc8/semver.ts", import.meta.url)
        ),
        "@beep/runtime-env/internal/osc8/terminals": NodeURL.fileURLToPath(
          new URL("./src/internal/osc8/terminals.ts", import.meta.url)
        ),
        "@beep/runtime-env/internal/osc8/wrappers": NodeURL.fileURLToPath(
          new URL("./src/internal/osc8/wrappers.ts", import.meta.url)
        ),
        "@beep/runtime-env/internal/types": NodeURL.fileURLToPath(new URL("./src/internal/types.ts", import.meta.url))
      }
    }
  })
)
