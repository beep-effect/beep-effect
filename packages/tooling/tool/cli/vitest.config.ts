import * as NodeOS from "node:os"
import * as NodeURL from "node:url"

import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as Str from "effect/String"

import { defineConfig, mergeConfig } from "vitest/config"
import type { TestSpecification } from "vitest/node"
import { BaseSequencer } from "vitest/node"

import shared, {
  boundVitestMaxWorkers,
  fcDeepSweepActive,
  packageTestTimeout,
  propertySweepInclude,
  vitestAliases,
  vitestDoctestActive
} from "../../../../vitest.shared.ts"
import tests from "./test/tsconfig.json" with { type: "json" }
import { repoScanSuites } from "./vitest.repo-scans.config.ts"
import { makeTimedSequencer } from "./vitest.sequencer.ts"
import timings from "./vitest.timings.json" with { type: "json" }

const TimedSequencer = makeTimedSequencer(timings.fileMilliseconds)

const slowestSweepSuites = ["test/verification-layer1-turbo.test.ts"]
const isSlowestSweepSuite = (file: TestSpecification): boolean =>
  A.some(slowestSweepSuites, (suite) => Str.endsWith(`/${suite}`)(file.moduleId))

// decision: property-sweep-shares-workers
class SweepSequencer extends BaseSequencer {
  override sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    return Effect.promise(() => super.sort(files)).pipe(
      Effect.map((sorted) => [
        ...A.filter(sorted, isSlowestSweepSuite),
        ...A.filter(sorted, (file) => !isSlowestSweepSuite(file))
      ]),
      Effect.runPromise
    )
  }
}

const isolatedSuites = [
  "test/bin-ci-entry.test.ts",
  "test/bun-runtime-version.test.ts",
  "test/cache-runtime.test.ts",
  "test/catalog-usage.test.ts",
  "test/ci-binary-pin-sync.test.ts",
  "test/ci-command.test.ts",
  "test/ci-coverage-config.test.ts",
  "test/ci-coverage-reporter.test.ts",
  "test/ci-coverage.test.ts",
  "test/ci-lane.test.ts",
  "test/coverage-artifacts.test.ts",
  "test/create-package.test.ts",
  "test/decisions-command.test.ts",
  "test/doctest-command.test.ts",
  "test/doctest-types.test.ts",
  "test/effect-idioms-command.test.ts",
  "test/fallow-command.test.ts",
  "test/gate-query.test.ts",
  "test/gate-task-path.test.ts",
  "test/git-push-guard-hook-entry.test.ts",
  "test/holds-lint.test.ts",
  "test/identity-registration-removal.test.ts",
  "test/identity-registry-generator.test.ts",
  "test/identity-shard-edit.test.ts",
  "test/idiom-hints-hook-entry.test.ts",
  "test/laws-conflict-markers-command.test.ts",
  "test/laws-discarded-nested-effect.test.ts",
  "test/laws-private-home-paths-command.test.ts",
  "test/lint-command.test.ts",
  "test/lint-coverage-owners.test.ts",
  "test/lint-identity-registry.test.ts",
  "test/lint-tsconfig-overlay.test.ts",
  "test/package-verify.test.ts",
  "test/purge-security.test.ts",
  "test/quality-checkout-move.test.ts",
  "test/quality-command-dispatch.test.ts",
  "test/quality-tasks.test.ts",
  "test/schema-idioms-command.test.ts",
  "test/schema-topology.test.ts",
  "test/skills-command.test.ts",
  "test/tsconfig-sync.test.ts",
  "test/vendor-alchemy-command.test.ts",
  "test/vendor-alchemy-edges.test.ts",
  "test/vendor-alchemy.test.ts",
  "test/version-sync.test.ts",
  "test/worktree-command.test.ts",
  "test/worktree-remove-fence.test.ts",
  "test/worktree-remove-t3-root.test.ts"
]

Reflect.deleteProperty(process.env, "BEEP_YEET_INNER_LANE_REPORT_PATH")
Reflect.deleteProperty(process.env, "BEEP_YEET_INNER_LANE_PARENT_ID")

// decision: property-sweep-shares-workers
const isolatedSweepSuites = [...isolatedSuites, ...repoScanSuites]
const sharedSweepSuites = A.filter(propertySweepInclude, (file) => !A.contains(isolatedSweepSuites, file))
const sweepProjects = [
  { extends: true, test: { name: "shared", exclude: isolatedSweepSuites, isolate: false } },
  { extends: true, test: { name: "isolated", exclude: sharedSweepSuites, isolate: true } }
]

const config = mergeConfig(
  shared,
  defineConfig({
    resolve: {
      alias: vitestAliases(new URL("./test/tsconfig.json", import.meta.url))(tests.compilerOptions.paths)
    },
    test: {
      env: {
        BEEP_TURBO_HOST_CACHE_DISABLED: "true",
        TURBO_API: "",
        TURBO_TOKEN: "",
        TURBO_TEAM: "",
        TURBO_CACHE: "",
        TURBO_REMOTE_CACHE_SIGNATURE_KEY: ""
      },
      exclude: ["test/fixtures/**"],
      globalSetup: [NodeURL.fileURLToPath(new URL("./test/global-cleanup.ts", import.meta.url))],
      sequence: {
        concurrent: false,
        sequencer: fcDeepSweepActive ? SweepSequencer : TimedSequencer
      },
      testTimeout: packageTestTimeout(30_000),
      maxWorkers: boundVitestMaxWorkers(
        Math.max(1, Math.min(fcDeepSweepActive ? 3 : 8, NodeOS.availableParallelism() - 1))
      )
    }
  })
)

// decision: doctest-files-run-four-at-a-time
const doctestFileWorkers = boundVitestMaxWorkers(Math.max(1, Math.min(4, NodeOS.availableParallelism() - 1)))

const unitTest = {
  include: [],
  projects: [
    {
      extends: true,
      test: {
        name: "shared",
        include: ["test/**/*.test.{ts,tsx}"],
        exclude: [...isolatedSuites, ...repoScanSuites],
        isolate: false
      }
    },
    {
      extends: true,
      test: {
        name: "isolated",
        include: isolatedSuites,
        isolate: true
      }
    }
  ]
}

export default vitestDoctestActive
  ? mergeConfig(config, { test: { isolate: true, maxWorkers: doctestFileWorkers } })
  : { ...config, test: { ...config.test, ...(fcDeepSweepActive ? { projects: sweepProjects } : unitTest) } }
