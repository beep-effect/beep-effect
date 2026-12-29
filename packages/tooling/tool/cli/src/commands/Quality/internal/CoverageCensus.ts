/**
 * The coverage comparator's own recount of configured tests and sources, taken by a few warm processes.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */
import * as NodeOS from "node:os";
import { runCaptured } from "@beep/repo-cli-kit/process/StepExec";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { pipe } from "effect/Function";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import { QualityTaskConfigurationError } from "../Quality.errors.ts";
import { CoverageCensusAnswer, CoverageCensusReceipt, CoverageCensusRequest } from "./CoverageCensus.schemas.ts";
import { coverageProducerEnvironment } from "./CoverageEnvironment.ts";
import type { CoverageCensusInvocation } from "./CoverageCensus.schemas.ts";

const GIB = 1024 * 1024 * 1024;
const UNCAPPED_SENTINEL_BYTES = 2 ** 62;
const isFiniteNumber = S.is(S.Finite);
interface CensusMemorySource {
  readonly constrainedMemoryBytes: () => number | undefined;
  readonly totalMemoryBytes: () => number | undefined;
}

const readSafely = (read: () => number | undefined): number | undefined => {
  try {
    return read();
  } catch {
    return undefined;
  }
};

const liveCensusMemorySource: CensusMemorySource = {
  constrainedMemoryBytes: () => process.constrainedMemory(),
  totalMemoryBytes: NodeOS.totalmem,
};

const usableBytes = (value: number | undefined): O.Option<number> =>
  pipe(
    O.fromUndefinedOr(value),
    O.filter((bytes) => isFiniteNumber(bytes) && bytes > 0 && bytes < UNCAPPED_SENTINEL_BYTES)
  );

const memoryCeilingGib = (source: CensusMemorySource): O.Option<number> =>
  pipe(
    usableBytes(readSafely(source.constrainedMemoryBytes)),
    O.orElse(() => usableBytes(readSafely(source.totalMemoryBytes))),
    O.map((bytes) => bytes / GIB)
  );

const censusError = (message: string) => QualityTaskConfigurationError.new(`Coverage census: ${message}`);
const mapError = (message: string) => QualityTaskConfigurationError.mapError(`Coverage census: ${message}`);
const encodeString = S.encodeEffect(S.fromJsonString(S.String));
const encodeRequest = S.encodeEffect(S.fromJsonString(CoverageCensusRequest));
const decodeReceipt = S.decodeUnknownEffect(S.fromJsonString(CoverageCensusReceipt));

const KEY_SEPARATOR = "\u0000";
const launchKey = ({ testEnvironment, testRuntime }: CoverageCensusInvocation) =>
  A.join(
    [
      testRuntime,
      ...A.sort(
        A.map(R.toEntries(testEnvironment), ([name, value]) => `${name}=${value}`),
        Order.String
      ),
    ],
    KEY_SEPARATOR
  );

/**
 * Identify a census invocation by its package, launch and canonical arguments.
 *
 * **Details**
 *
 * Whether sources were asked for is not part of the key: an answer that has
 * them also answers a request for the test files alone.
 *
 * **Example** (The same command under another runtime is another invocation)
 *
 * ```ts import.meta.vitest name="The same command under another runtime is another invocation"
 * import { CoverageCensus, CoverageCensusInvocation, CoverageCensusRequest } from "@beep/repo-cli/test/Quality"
 *
 * const key = (testRuntime: "bun" | "node") =>
 *   CoverageCensus.coverageCensusKey(
 *     CoverageCensusInvocation.make({
 *       packageName: "@beep/example",
 *       testRuntime,
 *       testEnvironment: {},
 *       request: CoverageCensusRequest.make({ cwd: "/repo/packages/example", argv: ["vitest", "run"] })
 *     })
 *   )
 * key("bun") === key("node") // => false
 * ```
 *
 * @param invocation - The package, launch and canonical command to identify.
 * @returns A key shared by every request for the same command under the same launch.
 * @internal
 * @category utilities
 * @since 0.0.0
 */
export const coverageCensusKey = (invocation: CoverageCensusInvocation): string =>
  A.join([invocation.packageName, launchKey(invocation), ...invocation.request.argv], KEY_SEPARATOR);

const CENSUS_PROCESS_REQUESTS = 24;
const CENSUS_PROCESS_MEMORY_GIB = 2;

/**
 * Derive how many census processes run at once from a host's cores and memory ceiling.
 *
 * **Details**
 *
 * Each process is one CPU-bound Vite and Vitest boot after another, so more
 * processes than cores only add switching, and each is allowed 2 GiB. The
 * hosted 4-vCPU, 16 GB runner gets four. A cgroup limit counts before installed
 * memory, and one process runs when neither can be read.
 *
 * **Example** (A hosted runner and a worker limited to 7 GiB)
 *
 * ```ts import.meta.vitest name="A hosted runner and a worker limited to 7 GiB"
 * import { CoverageCensus } from "@beep/repo-cli/test/Quality"
 *
 * const GIB = 1024 ** 3
 * const memory = (limit: number | undefined) => ({
 *   constrainedMemoryBytes: () => limit,
 *   totalMemoryBytes: () => 16 * GIB,
 * })
 * CoverageCensus.coverageCensusWidth({ cores: 4, memory: memory(undefined) }) // => 4
 * CoverageCensus.coverageCensusWidth({ cores: 8, memory: memory(7 * GIB) }) // => 3
 * ```
 *
 * @param host - `os.availableParallelism()` and the memory readings of the host.
 * @returns The number of census processes to run side by side, at least one.
 * @internal
 * @category utilities
 * @since 0.0.0
 */
// decision: coverage-census-warm-processes
export const coverageCensusWidth = (host: { readonly cores: number; readonly memory: CensusMemorySource }): number =>
  pipe(
    memoryCeilingGib(host.memory),
    O.match({
      onNone: () => 1,
      onSome: (gibibytes) => Math.max(1, Math.min(host.cores, Math.floor(gibibytes / CENSUS_PROCESS_MEMORY_GIB))),
    })
  );

const censusProcess = Effect.fn("CoverageCensus.process")(function* (
  repoRoot: string,
  batch: A.NonEmptyReadonlyArray<CoverageCensusInvocation>
) {
  const { testEnvironment, testRuntime } = batch[0];
  const packages = A.join(A.dedupe(A.map(batch, (invocation) => invocation.packageName)), ", ");
  const helper = new URL("./CoverageConfig.runtime.ts", import.meta.url);
  const helperUrl = yield* encodeString(helper.href).pipe(mapError("cannot encode the census helper URL."));
  const requests = yield* Effect.forEach(batch, (invocation) => encodeRequest(invocation.request), {
    concurrency: 1,
  }).pipe(mapError(`cannot encode the requests of ${packages}.`));
  const result = yield* runCaptured({
    command: testRuntime,
    args: [
      ...(testRuntime === "node" ? ["--experimental-strip-types"] : []),
      "--input-type=module",
      "--eval",
      `import(${helperUrl}).then(m=>m.runCoverageCensusProcess(process.argv))`,
      "--",
      ...requests,
    ],
    cwd: repoRoot,
    env: { ...coverageProducerEnvironment(), ...testEnvironment },
    extendEnv: true,
    source: "stdout",
    trim: true,
  }).pipe(mapError(`cannot start the ${testRuntime} process for ${packages}.`));
  if (result.exitCode !== 0 || result.truncated)
    return yield* censusError(
      `the ${testRuntime} process failed or exceeded its capture bound for ${packages}: ${result.output}`
    );
  const receipt = yield* decodeReceipt(result.output).pipe(mapError(`invalid receipt for ${packages}.`));
  if (receipt.testRuntime !== testRuntime || A.length(receipt.entries) !== A.length(batch))
    return yield* censusError(
      `expected ${A.length(batch)} ${testRuntime} entries for ${packages}, received ${A.length(receipt.entries)} from ${receipt.testRuntime}.`
    );
  return yield* Effect.forEach(
    A.zip(batch, receipt.entries),
    Effect.fnUntraced(function* ([invocation, entry]) {
      if (entry._tag === "refused") return yield* censusError(`${invocation.packageName}: ${entry.message}`);
      return CoverageCensusAnswer.make({
        invocation,
        runtimeVersion: receipt.runtimeVersion,
        testFiles: entry.testFiles,
        sources: entry.sources,
      });
    }),
    { concurrency: 1 }
  );
});

/**
 * Resolve the configured tests and sources of many canonical commands without running a test.
 *
 * **Details**
 *
 * Invocations that share a runtime and a package environment share a process,
 * so each command sees the launch it would have had alone. One unreadable
 * command, a missing entry or a failed process fails the whole census.
 *
 * **Example** (Inspect an empty census)
 *
 * ```ts import.meta.vitest name="Inspect an empty census"
 * import { CoverageCensus } from "@beep/repo-cli/test/Quality"
 * import * as Effect from "effect/Effect"
 *
 * Effect.isEffect(CoverageCensus.runCoverageCensus("/repo", [])) // => true
 * ```
 *
 * @param repoRoot - The checkout the census processes start in.
 * @param invocations - The canonical commands to resolve.
 * @returns One answer per invocation; answers of one launch keep their request order.
 * @internal
 * @category use-cases
 * @since 0.0.0
 */
export const runCoverageCensus = Effect.fn("CoverageCensus.run")(function* (
  repoRoot: string,
  invocations: ReadonlyArray<CoverageCensusInvocation>
) {
  const batches = A.flatMap(R.values(A.groupBy(invocations, launchKey)), (launch) =>
    A.chunksOf(launch, CENSUS_PROCESS_REQUESTS)
  );
  const answers = yield* Effect.forEach(batches, (batch) => censusProcess(repoRoot, batch), {
    concurrency: coverageCensusWidth({ cores: NodeOS.availableParallelism(), memory: liveCensusMemorySource }),
  });
  return A.flatten(answers);
});
