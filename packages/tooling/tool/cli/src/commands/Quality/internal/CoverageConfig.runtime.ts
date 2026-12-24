/**
 * Resolve the coverage source census under the canonical invocation's actual runtime.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

import { messageWithCause } from "@beep/repo-cli-kit/cli/CommandErrorFields";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import { IstanbulCoverageProvider } from "@vitest/coverage-istanbul/dist/provider.js";
import { V8CoverageProvider } from "@vitest/coverage-v8/dist/provider.js";
import * as A from "effect/Array";
import * as Config from "effect/Config";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import { createVitest, parseCLI } from "vitest/node";
import { QualityTaskConfigurationError } from "../Quality.errors.ts";
import { CoverageCensusEntry, CoverageCensusReceipt, CoverageCensusRequest } from "./CoverageCensus.schemas.ts";
import type { Vitest } from "vitest/node";

const encodeFiles = S.encodeEffect(S.fromJsonString(S.Array(S.String)));
const decodeCensusRequests = S.decodeEffect(S.Array(S.fromJsonString(CoverageCensusRequest)));
const encodeCensusReceipt = S.encodeEffect(S.fromJsonString(CoverageCensusReceipt));
const boundaryError = (message: string) => (cause: unknown) =>
  QualityTaskConfigurationError.new(messageWithCause(message, cause));

const currentRuntime = () => ({
  testRuntime: process.versions.bun === undefined ? ("node" as const) : ("bun" as const),
  runtimeVersion: process.versions.bun ?? process.versions.node,
});

const parseCanonicalArguments = (argv: ReadonlyArray<string>) =>
  Effect.try({
    try: () => parseCLI(A.copy(argv)),
    catch: boundaryError("Cannot parse canonical coverage discovery arguments."),
  });

const initializeProvider = Effect.fnUntraced(function* (
  context: Vitest,
  name: NonNullable<CoverageCensusRequest["provider"]>
) {
  const provider = name === "v8" ? new V8CoverageProvider() : new IstanbulCoverageProvider();
  yield* Effect.try({
    try: () => provider.initialize(context),
    catch: boundaryError("Cannot initialize invocation coverage discovery."),
  });
  return provider;
});

const configuredSources = Effect.fnUntraced(function* (provider: IstanbulCoverageProvider | V8CoverageProvider) {
  const files = yield* Effect.tryPromise({
    try: () => provider.getUntestedFiles([]),
    catch: boundaryError("Cannot discover invocation coverage sources."),
  });
  return A.sort(A.dedupe(files), Order.String);
});

/**
 * Discover configured sources without collecting or executing test bodies.
 *
 * **Example** (Inspect discovery construction)
 * ```ts
 * import { CoverageConfig } from "@beep/repo-cli/test/Quality"
 * import * as Effect from "effect/Effect"
 * console.log(Effect.isEffect(CoverageConfig.inspectCoverageRuntimeSources(["vitest", "run"])))
 * ```
 * @internal
 * @category use-cases
 * @since 0.0.0
 */
export const inspectCoverageRuntimeSources = Effect.fn("CoverageConfig.inspectSources")(function* (
  argv: ReadonlyArray<string>
) {
  const zeroWitness = yield* Config.String("BEEP_COVERAGE_V8_ZERO_WITNESS").pipe(Config.option);
  const expectedRuntime = yield* Config.String("BEEP_COVERAGE_EXPECTED_RUNTIME");
  const expectedVersion = yield* Config.String("BEEP_COVERAGE_EXPECTED_RUNTIME_VERSION");
  const expectedProvider = yield* Config.Literals(["istanbul", "v8"], "BEEP_COVERAGE_EXPECTED_PROVIDER");
  const { testRuntime: actualRuntime, runtimeVersion: actualVersion } = currentRuntime();
  if (actualRuntime !== expectedRuntime || actualVersion !== expectedVersion) {
    return yield* QualityTaskConfigurationError.new(
      `Coverage discovery runtime differs from the canonical invocation: expected ${expectedRuntime} ${expectedVersion}; received ${actualRuntime} ${actualVersion}.`
    );
  }
  const parsed = yield* parseCanonicalArguments(argv);
  return yield* Effect.acquireUseRelease(
    Effect.tryPromise({
      try: () =>
        createVitest({
          root: process.cwd(),
          ...parsed.options,
          watch: false,
          coverage: { ...parsed.options.coverage, enabled: true, provider: expectedProvider, clean: false },
        }),
      catch: boundaryError("Cannot resolve invocation coverage configuration."),
    }),
    Effect.fnUntraced(function* (context: Vitest) {
      const provider = yield* initializeProvider(context, expectedProvider);
      if (O.isSome(zeroWitness)) {
        if (!(provider instanceof V8CoverageProvider))
          return yield* QualityTaskConfigurationError.new("Zero-unit discovery requires the V8 provider.");
        const map = yield* Effect.tryPromise({
          try: () => provider.generateCoverage({ allTestsRun: true }),
          catch: boundaryError("Cannot derive provider-backed V8 zero-unit witnesses."),
        });
        return A.filter(map.files(), (file) => {
          const data = map.fileCoverageFor(file).toJSON();
          return (
            R.keys(data.statementMap).length === 0 &&
            R.keys(data.fnMap).length === 0 &&
            R.keys(data.branchMap).length === 0
          );
        });
      }
      return yield* configuredSources(provider);
    }),
    (context) => Effect.promise(() => context.close())
  );
});

const processEnvironment = (): Readonly<Record<string, string | undefined>> => ({ ...process.env });

const enterInvocation = (launchEnvironment: Readonly<Record<string, string>>, request: CoverageCensusRequest) =>
  Effect.try({
    try: () => {
      const environment = process.env;
      const leftBehind = A.difference(R.keys(processEnvironment()), R.keys(launchEnvironment));
      for (const name of leftBehind) Reflect.deleteProperty(environment, name);
      for (const [name, value] of R.toEntries(launchEnvironment)) environment[name] = value;
      process.argv = [process.execPath, ...request.argv];
      process.chdir(request.cwd);
    },
    catch: boundaryError("Cannot enter the package of a census request."),
  });

const listInvocation = Effect.fnUntraced(function* ({ argv, provider }: CoverageCensusRequest) {
  const { filter, options } = yield* parseCanonicalArguments(argv);
  const { exclude, ...configured } = options;
  return yield* Effect.acquireUseRelease(
    Effect.tryPromise({
      try: () =>
        createVitest({
          root: process.cwd(),
          ...configured,
          ...(exclude === undefined ? {} : { cliExclude: A.ensure(exclude) }),
          ...(provider === undefined
            ? {}
            : { coverage: { ...configured.coverage, enabled: true, provider, clean: false } }),
          reporter: "default",
          run: true,
          watch: false,
        }),
      catch: boundaryError("Cannot resolve invocation coverage configuration."),
    }),
    Effect.fnUntraced(function* (context: Vitest) {
      const specifications = yield* Effect.tryPromise({
        try: () => context.getRelevantTestSpecifications(filter),
        catch: boundaryError("Cannot list invocation test files."),
      });
      const sources =
        provider === undefined
          ? A.empty<string>()
          : yield* initializeProvider(context, provider).pipe(Effect.flatMap(configuredSources));
      return CoverageCensusEntry.cases.listed.make({
        testFiles: A.map(specifications, (specification) => specification.moduleId),
        sources,
      });
    }),
    (context) => Effect.promise(() => context.close())
  );
});

/**
 * Resolve many packages' configured tests and sources in one process, without running a test.
 *
 * **Details**
 *
 * Each request is answered as if its command had started alone: the process
 * enters the package directory, shows the command's own argv, and puts the
 * environment back to what it held at launch before Vitest loads the
 * configuration. The list options match `vitest list --filesOnly`. A request
 * whose configuration cannot be read becomes a `refused` entry, so the
 * caller can name its package.
 *
 * **Example** (Inspect census construction)
 *
 * ```ts import.meta.vitest name="Inspect census construction"
 * import { CoverageConfig, CoverageCensusRequest } from "@beep/repo-cli/test/Quality"
 * import * as Effect from "effect/Effect"
 *
 * const request = CoverageCensusRequest.make({ cwd: "/repo/packages/example", argv: ["vitest", "run"] })
 * Effect.isEffect(CoverageConfig.inspectCoverageCensus([request])) // => true
 * ```
 *
 * @param requests - The commands to resolve, all with this process's runtime and environment.
 * @returns The runtime of this process and one entry per request, in request order.
 * @internal
 * @category use-cases
 * @since 0.0.0
 */
export const inspectCoverageCensus = Effect.fn("CoverageConfig.inspectCensus")(function* (
  requests: ReadonlyArray<CoverageCensusRequest>
) {
  const inherited = R.filter(processEnvironment(), P.isString);
  const launchEnvironment = { NODE_ENV: "test", ...inherited, TEST: "true", VITEST: "true" };
  const entries = yield* Effect.forEach(
    requests,
    (request) =>
      enterInvocation(launchEnvironment, request).pipe(
        Effect.flatMap(() => listInvocation(request)),
        Effect.match({
          onFailure: (error): CoverageCensusEntry => CoverageCensusEntry.cases.refused.make({ message: error.message }),
          onSuccess: (listed): CoverageCensusEntry => listed,
        })
      ),
    { concurrency: 1 }
  );
  return CoverageCensusReceipt.make({ ...currentRuntime(), entries });
});

/**
 * Run the isolated runtime's discovery entry point with its canonical argv.
 *
 * **Example** (Inspect the child bootstrap)
 * ```ts
 * import { CoverageConfig } from "@beep/repo-cli/test/Quality"
 * console.log(typeof CoverageConfig.runCoverageConfigRuntimeDiscovery) // "function"
 * ```
 * @param argv - Child process arguments followed by the canonical Vitest invocation.
 * @internal
 * @category processes
 * @since 0.0.0
 */
export const runCoverageConfigRuntimeDiscovery = (argv: ReadonlyArray<string>): void => {
  NodeRuntime.runMain(
    inspectCoverageRuntimeSources(A.drop(argv, 1)).pipe(Effect.flatMap(encodeFiles), Effect.flatMap(Console.log))
  );
};

/**
 * Run the warm census entry point with one encoded request per argument.
 *
 * **Example** (Inspect the census bootstrap)
 *
 * ```ts import.meta.vitest name="Inspect the census bootstrap"
 * import { CoverageConfig } from "@beep/repo-cli/test/Quality"
 *
 * typeof CoverageConfig.runCoverageCensusProcess // => "function"
 * ```
 *
 * @param argv - Child process arguments: the executable, then the encoded requests.
 * @internal
 * @category processes
 * @since 0.0.0
 */
export const runCoverageCensusProcess = (argv: ReadonlyArray<string>): void => {
  NodeRuntime.runMain(
    decodeCensusRequests(A.drop(argv, 1)).pipe(
      Effect.flatMap(inspectCoverageCensus),
      Effect.flatMap(encodeCensusReceipt),
      Effect.flatMap(Console.log)
    )
  );
};
