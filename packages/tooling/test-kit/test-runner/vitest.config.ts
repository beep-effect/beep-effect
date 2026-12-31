import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as Str from "effect/String"

import { defineConfig, mergeConfig } from "vitest/config"

import shared, { vitestAliases } from "../../../../vitest.shared.ts"
import tests from "./tsconfig.test.json" with { type: "json" }

// decision: errno-parity-runs-on-tmpfs
const tmpfsTempDirectory = "/tmp"

const instrumentedFixture = Config.String("BEEP_INSTRUMENTED_IT_FIXTURE").pipe(
  Config.withDefault(""),
  Effect.map(Str.isNonEmpty),
  Effect.runSync
)

/**
 * Vitest configuration for the test runner package.
 *
 * **Details**
 *
 * Every test file shares one worker and one module graph, so each package run exercises the
 * instrumentation cached across files. Tests run in order because lifecycle assertions inspect
 * earlier tests.
 *
 * @category configuration
 * @since 0.0.0
 */
export default mergeConfig(
  shared,
  defineConfig({
    resolve: { alias: vitestAliases(new URL(import.meta.url))(tests.compilerOptions.paths) },
    test: {
      env: { TMPDIR: tmpfsTempDirectory },
      exclude: instrumentedFixture ? [] : ["test/fixtures/**"],
      isolate: false,
      maxWorkers: 1,
      sequence: { concurrent: false }
    }
  })
)
