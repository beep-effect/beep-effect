import * as NodeOS from "node:os";
import * as NodeURL from "node:url";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Str from "effect/String";
import { defineConfig, mergeConfig } from "vitest/config";
import shared, {
  boundVitestMaxWorkers,
  fcDeepSweepActive,
  makeMeasuredSequencer,
  packageTestTimeout,
  propertySweepInclude,
  vitestDoctestActive,
} from "../../../../vitest.shared.ts";
import { repoScanSuites } from "./vitest.repo-scans.config.ts";
import shardPlan from "./vitest.shards.json" with { type: "json" };
import type { TestSpecification } from "vitest/node";

// A committed plan keeps every hosted runner on the same assignment. New files use Vitest's
// hash partition over the unknown set; removed files simply disappear from collection.
// Other shard counts retain Vitest's default behavior. The plan changes scheduling only;
// `beep ci partitions rebalance --write --run <id>` refreshes it from a green main run.
const MeasuredSequencer = makeMeasuredSequencer(shardPlan);

const slowestSweepSuites = [
  "test/verification-layer1-turbo.test.ts",
  "test/corpus-command.test.ts",
  "test/research-library-views.test.ts",
];
const isSlowestSweepSuite = (file: TestSpecification): boolean =>
  A.some(slowestSweepSuites, (suite) => Str.endsWith(`/${suite}`)(file.moduleId));

// decision: property-sweep-shares-workers
class SweepSequencer extends MeasuredSequencer {
  override sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    return Effect.promise(() => super.sort(files)).pipe(
      Effect.map((sorted) => [
        ...A.filter(sorted, isSlowestSweepSuite),
        ...A.filter(sorted, (file) => !isSlowestSweepSuite(file)),
      ]),
      Effect.runPromise
    );
  }
}

/**
 * Suites that leak process-wide state into whatever runs next in the same worker, so they keep
 * one fresh worker per file. Everything else shares workers (`isolate: false`).
 *
 * The list is a census, not a guess: `test/vitest-isolation-census.test.ts` scans every test file
 * for the hazards below and fails when a match is missing here or an entry no longer matches.
 * - process state: `process.chdir`, directly or through `temporaryWorkingDirectory`,
 *   `temporaryGitWorkingDirectory` or `withTempWorkingDirectory` from
 *   `test/support/CommandTest.ts`; any `process.<name> =`
 *   reassignment (`cwd`, `argv`, ...); `vi.spyOn(process, ...)`;
 *   `Object.defineProperty(process | globalThis, ...)`
 * - module mocks: `vi.mock`, `vi.doMock`
 * - global and env stubs: `vi.stubGlobal`, `vi.stubEnv`, `globalThis.<name> =`
 * - env writes: `process.env.<NAME> =`, `delete process.env.<NAME>`
 */
const isolatedSuites = [
  "test/accounts-pool.test.ts",
  "test/bin-ci-entry.test.ts",
  "test/bun-runtime-version.test.ts",
  "test/cache-runtime.test.ts",
  "test/catalog-usage.test.ts",
  "test/check-census-build-equivalence.test.ts",
  "test/check-census-command.test.ts",
  "test/ci-binary-pin-sync.test.ts",
  "test/ci-command.test.ts",
  "test/ci-coverage-config.test.ts",
  "test/ci-coverage-reporter.test.ts",
  "test/ci-coverage.test.ts",
  "test/ci-lane.test.ts",
  "test/codex-findings-bundle-ingest.test.ts",
  "test/codex-findings-refresh.test.ts",
  "test/codex-findings-write.test.ts",
  "test/codex-security-dispatch.test.ts",
  "test/compute-command.test.ts",
  "test/coverage-artifacts.test.ts",
  "test/create-package-lab.test.ts",
  "test/create-package.test.ts",
  "test/decisions-command.test.ts",
  "test/delete-package-labs.test.ts",
  "test/delete-package.test.ts",
  "test/docgen.test.ts",
  "test/ecosystem-polarity.test.ts",
  "test/effect-fn.test.ts",
  "test/effect-idioms-command.test.ts",
  "test/effect-imports.test.ts",
  "test/exit-drain.test.ts",
  "test/explore-check.test.ts",
  "test/explore-graduate-plan.test.ts",
  "test/explore-graduate-write.test.ts",
  "test/files-command.test.ts",
  "test/frozen-grant-set.test.ts",
  "test/gate-query.test.ts",
  "test/gate-task-path.test.ts",
  "test/git-push-guard-hook-entry.test.ts",
  "test/github-app-mint-serve.test.ts",
  "test/goals-bootstrap-plan.test.ts",
  "test/goals-closeout-check.test.ts",
  "test/goals-command.test.ts",
  "test/goals-completion-evidence.test.ts",
  "test/goals-completion-observation.test.ts",
  "test/goals-decisions.test.ts",
  "test/goals-doctor-git-advisories.test.ts",
  "test/goals-doctor-path-security.test.ts",
  "test/goals-doctor.test.ts",
  "test/goals-graph.test.ts",
  "test/goals-manifest-capabilities.test.ts",
  "test/goals-manifest-projection.test.ts",
  "test/goals-materialize.test.ts",
  "test/goals-set-risk-tier.test.ts",
  "test/goals-set-status-closeout.test.ts",
  "test/goals-set-status-stream.test.ts",
  "test/identity-registration-removal.test.ts",
  "test/identity-registry-generator.test.ts",
  "test/identity-shard-edit.test.ts",
  "test/idiom-hints-hook-entry.test.ts",
  "test/knowledge-doctor-baseline.test.ts",
  "test/knowledge-doctor.test.ts",
  "test/lab-identity-segment.test.ts",
  "test/labs-list.test.ts",
  "test/laws-comment-law.test.ts",
  "test/laws-markdown-fences-command.test.ts",
  "test/laws-no-tracked-python.test.ts",
  "test/laws-private-home-paths-command.test.ts",
  "test/laws-schema-tag-idioms-command.test.ts",
  "test/laws-tracked-shell-allowlist.test.ts",
  "test/lint-command.test.ts",
  "test/lint-coverage-owners.test.ts",
  "test/lint-identity-registry.test.ts",
  "test/lint-opaque-roundtrips.test.ts",
  "test/lint-program-assignment.test.ts",
  "test/lint-tsconfig-overlay.test.ts",
  "test/lint-workers.test.ts",
  "test/native-runtime.test.ts",
  "test/owner-checkpoint.test.ts",
  "test/package-verify.test.ts",
  "test/process-identity.test.ts",
  "test/proof-job.test.ts",
  "test/qa-doctor.test.ts",
  "test/quality-checkout-move.test.ts",
  "test/quality-command-dispatch.test.ts",
  "test/quality-tasks.test.ts",
  "test/reflection-lint.test.ts",
  "test/research-library-acquisition.test.ts",
  "test/schema-first-files.test.ts",
  "test/schema-first-parity.test.ts",
  "test/schema-idioms-command.test.ts",
  "test/schema-topology.test.ts",
  "test/session-ledger.test.ts",
  "test/skills-command.test.ts",
  "test/skills-publication-recovery.test.ts",
  "test/terse-effect.test.ts",
  "test/tsconfig-sync.test.ts",
  "test/worktree-command.test.ts",
  "test/worktree-remove-fence.test.ts",
  "test/worktree-remove-t3-root.test.ts",
  "test/xdg-adoption.test.ts",
  "test/yeet-command-wiring.test.ts",
  "test/yeet-final-check-journal.test.ts",
  "test/yeet-inbox-porcelain.test.ts",
  "test/yeet-sweep-retire.test.ts",
];

// Yeet pins this on its proof lanes. Tests build temporary repositories that lack the pinned SHA, so
// an inherited value fails their nested lanes. It must be unset, not empty: the reader falls back
// with `??`. Workers inherit this process's environment, and a test that needs it sets its own.
Reflect.deleteProperty(process.env, "BEEP_YEET_PROOF_BASE");
// A Yeet proof step names its inner-lane report and wrapper id. An inherited value would send a test's
// lane rows into the parent run's report and move the lane envelopes the tests read off stdout.
Reflect.deleteProperty(process.env, "BEEP_YEET_INNER_LANE_REPORT_PATH");
Reflect.deleteProperty(process.env, "BEEP_YEET_INNER_LANE_PARENT_ID");

// decision: property-sweep-shares-workers
const isolatedSweepSuites = [...isolatedSuites, ...repoScanSuites];
const sharedSweepSuites = A.filter(propertySweepInclude, (file) => !A.contains(isolatedSweepSuites, file));
const sweepProjects = [
  { extends: true, test: { name: "shared", exclude: isolatedSweepSuites, isolate: false } },
  { extends: true, test: { name: "isolated", exclude: sharedSweepSuites, isolate: true } },
];

const config = mergeConfig(
  shared,
  defineConfig({
    test: {
      // Fixtures own cache enrollment. A root `bun run` also loads its dotenv into the parent,
      // so disable host defaults and clear the inherited cache tuple before fixture setup.
      env: {
        BEEP_TURBO_HOST_CACHE_DISABLED: "true",
        BEEP_QUALITY_HOST_RUNS_DISABLED: "true",
        TURBO_API: "",
        TURBO_TOKEN: "",
        TURBO_TEAM: "",
        TURBO_CACHE: "",
        TURBO_REMOTE_CACHE_SIGNATURE_KEY: "",
      },
      exclude: ["test/fixtures/**"],
      globalSetup: [NodeURL.fileURLToPath(new URL("./test/global-cleanup.ts", import.meta.url))],
      // Files run in parallel workers; the tests inside one file stay sequential because several
      // suites share fixtures or the working directory between their tests.
      sequence: {
        concurrent: false,
        sequencer: fcDeepSweepActive ? SweepSequencer : MeasuredSequencer,
      },
      testTimeout: packageTestTimeout(30_000),
      // Each worker loads most of the repo-cli module graph (12.8 GB peak at 8 workers). Vitest's
      // default of one worker per core minus one was OOM-killed on a 64-core workstation inside a
      // 32 GB cap, so cap it; 4-vCPU hosted runners keep their default of 3.
      maxWorkers: boundVitestMaxWorkers(
        Math.max(1, Math.min(fcDeepSweepActive ? 3 : 8, NodeOS.availableParallelism() - 1))
      ),
    },
  })
);

// decision: doctest-files-run-four-at-a-time
const doctestFileWorkers = boundVitestMaxWorkers(Math.max(1, Math.min(4, NodeOS.availableParallelism() - 1)));

// Projects that extend the root concatenate `include`, so the root include is cleared and each
// project names its own files.
const unitTest = {
  include: [],
  projects: [
    {
      extends: true,
      test: {
        name: "shared",
        include: ["test/**/*.test.{ts,tsx}"],
        exclude: [...isolatedSuites, ...repoScanSuites],
        isolate: false,
      },
    },
    {
      extends: true,
      test: {
        name: "isolated",
        include: isolatedSuites,
        // Even under coverage (vitest.shared.ts shares the graph there by default).
        isolate: true,
      },
    },
  ],
};

export default vitestDoctestActive
  ? mergeConfig(config, { test: { isolate: true, maxWorkers: doctestFileWorkers } })
  : { ...config, test: { ...config.test, ...(fcDeepSweepActive ? { projects: sweepProjects } : unitTest) } };
