/**
 * The nightly's second property step: property test files in packages with no
 * `test:property` script, run through Turbo's `test` task under the sweep's
 * floor and seed, and checked against the files that were expected to run.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { workspaceManifests } from "@beep/repo-cli-kit/RepoWorkspaces";
import { isPropertyTestFile, relativeImportCandidates } from "@beep/test-runner/PropertySelection";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { dual, pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as Tuple from "effect/Tuple";
import { CiCommandError } from "./Ci.errors.ts";

const $I = $RepoCliId.create("commands/Ci/CiPropertySweep");

const MODULE_FILE = /\.tsx?$/;
const TEST_FILE = /\.test\.tsx?$/;
const UNREAD_DIRECTORIES = ["node_modules", ".context"];
const FIXTURES_DIRECTORY = "fixtures";
const INTEGRATION_DIRECTORY = "test/integration/";
const INTEGRATION_EXCLUDE = "--exclude=test/integration/**";

/**
 * Where a package's sweep writes its receipts, relative to the package.
 *
 * **Example** (Read the directory)
 *
 * ```ts
 * import { PROPERTY_SWEEP_RECEIPTS } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(PROPERTY_SWEEP_RECEIPTS) // .beep/property-sweep
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const PROPERTY_SWEEP_RECEIPTS = ".beep/property-sweep";

/**
 * The property files of one package a sweep step must run, and the ones it
 * does not run because the package's unit script leaves them to the
 * integration lane.
 *
 * **Example** (A package with one property file)
 *
 * ```ts
 * import { PropertySweepPackage } from "@beep/repo-cli/commands/Ci"
 *
 * const entry = PropertySweepPackage.make({ name: "@beep/jsonl", dir: "packages/foundation/modeling/jsonl", files: ["test/Properties.test.ts"], integration: [] })
 * console.log(entry.files.length) // 1
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PropertySweepPackage extends S.Opaque<PropertySweepPackage, { readonly brand: unique symbol }>()(
  S.Struct({
    name: S.NonEmptyString,
    dir: S.NonEmptyString,
    files: S.Array(S.NonEmptyString),
    integration: S.Array(S.NonEmptyString),
  }).pipe(
    $I.annoteSchema("PropertySweepPackage", {
      description: "A package a property sweep step runs, its expected files and its integration files.",
    })
  )
) {}

/**
 * What one Vitest run of the sweep executed, as vitest.property-reporter.ts
 * writes it.
 *
 * **Example** (A receipt)
 *
 * ```ts
 * import { PropertySweepReceipt } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(PropertySweepReceipt.make({ files: [{ file: "test/a.test.ts", executed: 2 }] }).files.length) // 1
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PropertySweepReceipt extends S.Opaque<PropertySweepReceipt, { readonly brand: unique symbol }>()(
  S.Struct({
    schemaVersion: S.tag("property-sweep/v1"),
    files: S.Struct({ file: S.NonEmptyString, executed: S.Int }).pipe(S.Array),
  }).pipe(
    $I.annoteSchema("PropertySweepReceipt", {
      description: "The test files one property sweep run executed and how many tests of each ran.",
    })
  )
) {}

const decodeReceipt = S.decodeUnknownEffect(S.fromJsonString(PropertySweepReceipt));

const isUnder = (file: string, directories: ReadonlyArray<string>): boolean =>
  A.some(Str.split(file, "/"), (segment) => A.contains(directories, segment));

const isSweptTestFile = (file: string): boolean => TEST_FILE.test(file) && !isUnder(file, [FIXTURES_DIRECTORY]);

const testModulesOf = Effect.fnUntraced(function* (directory: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const entries = yield* fs.readDirectory(path.join(directory, "test"), { recursive: true }).pipe(
    Effect.catchIf(
      (error) => error.reason._tag === "NotFound",
      () => Effect.succeed(A.empty<string>())
    )
  );
  const modules = pipe(
    entries,
    A.map((entry) => `test/${Str.replaceAll(path.sep, "/")(entry)}`),
    A.filter((file) => MODULE_FILE.test(file) && !isUnder(file, UNREAD_DIRECTORIES))
  );
  const sources = yield* Effect.forEach(
    modules,
    Effect.fnUntraced(function* (file) {
      const absolute = path.join(directory, file);
      const { type } = yield* fs.stat(absolute);
      if (type !== "File") return O.none();
      const source = yield* fs.readFileString(absolute);
      return O.some(Tuple.make(file, source));
    }),
    { concurrency: 16 }
  );
  return HashMap.fromIterable(A.getSomes(sources));
});

const propertyFilesOf = Effect.fnUntraced(function* (directory: string) {
  const path = yield* Path.Path;
  const modules = yield* testModulesOf(directory);
  const readSource = (file: string) => HashMap.get(modules, file);
  const resolveCandidates = (importer: string, specifier: string) =>
    A.map(relativeImportCandidates(specifier), (candidate) =>
      Str.replaceAll(path.sep, "/")(path.join(path.dirname(importer), candidate))
    );
  return pipe(
    modules,
    HashMap.keys,
    A.fromIterable,
    A.filter((entry) => isSweptTestFile(entry) && isPropertyTestFile({ entry, readSource, resolveCandidates })),
    A.sort(Order.String)
  );
});

const isLeftToIntegration = (file: string, unitScript: O.Option<string>): boolean =>
  Str.startsWith(INTEGRATION_DIRECTORY)(file) && O.exists(unitScript, Str.includes(INTEGRATION_EXCLUDE));

const isPropertyScripted = (scripts: HashMap.HashMap<string, string>): boolean => HashMap.has(scripts, "test:property");

const packagesWithTheirPropertyFiles = Effect.fnUntraced(function* (
  repoRoot: string,
  isCandidate: (scripts: HashMap.HashMap<string, string>) => boolean
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  // Workspace directories are resolved through links, so the root they are relative to is too.
  const root = yield* fs.realPath(repoRoot);
  const workspaces = yield* workspaceManifests(root);
  const candidates = pipe(
    workspaces,
    HashMap.entries,
    A.fromIterable,
    A.filter(([, workspace]) => isCandidate(workspace.manifest.scripts))
  );
  const found = yield* Effect.forEach(
    candidates,
    Effect.fnUntraced(function* ([name, workspace]) {
      const all = yield* propertyFilesOf(workspace.dir);
      const unitScript = HashMap.get(workspace.manifest.scripts, "beep:test");
      const integration = A.filter(all, (file) => isLeftToIntegration(file, unitScript));
      const files = A.filter(all, (file) => !isLeftToIntegration(file, unitScript));
      const dir = Str.replaceAll(path.sep, "/")(path.relative(root, workspace.dir));
      return PropertySweepPackage.make({ name, dir, files, integration });
    }),
    { concurrency: 8 }
  );
  return A.sortWith(found, (entry) => entry.name, Order.String);
});

/**
 * The packages with property test files and no `test:property` script, read
 * from the tree with the selector the shared Vitest configuration uses.
 *
 * **Example** (Read the census)
 *
 * ```ts
 * import { propertySweepPackages } from "@beep/repo-cli/commands/Ci"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(propertySweepPackages("/repo"))) // true
 * ```
 *
 * @param repoRoot - the repository root
 * @returns the packages the second step sweeps, by name
 * @category use-cases
 * @since 0.0.0
 */
export const propertySweepPackages = Effect.fn("CiPropertySweep.packages")(
  function* (repoRoot: string) {
    const found = yield* packagesWithTheirPropertyFiles(
      repoRoot,
      (scripts) => HashMap.has(scripts, "test") && !isPropertyScripted(scripts)
    );
    return A.filter(
      found,
      (entry) => A.isReadonlyArrayNonEmpty(entry.files) || A.isReadonlyArrayNonEmpty(entry.integration)
    );
  },
  Effect.mapError(CiCommandError.new("Failed to read the property sweep's packages."))
);

/**
 * The packages with a `test:property` script, which the sweep's first step
 * runs, with their property files. A package whose script finds no property
 * file is listed too, because the first step still runs it.
 *
 * **Example** (Read the census)
 *
 * ```ts import.meta.vitest name="Read the census"
 * import { propertyScriptPackages } from "@beep/repo-cli/commands/Ci"
 * import * as Effect from "effect/Effect"
 *
 * Effect.isEffect(propertyScriptPackages("/repo")) // => true
 * ```
 *
 * @param repoRoot - the repository root
 * @returns the packages the first step runs, by name
 * @category use-cases
 * @since 0.0.0
 */
export const propertyScriptPackages = Effect.fn("CiPropertySweep.scriptPackages")(
  function* (repoRoot: string) {
    return yield* packagesWithTheirPropertyFiles(repoRoot, isPropertyScripted);
  },
  Effect.mapError(CiCommandError.new("Failed to read the packages with a property script."))
);

const receiptsOf = Effect.fnUntraced(function* (repoRoot: string, entry: PropertySweepPackage) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = path.join(repoRoot, entry.dir, PROPERTY_SWEEP_RECEIPTS);
  const names = yield* fs.readDirectory(directory).pipe(Effect.orElseSucceed(A.empty<string>));
  return yield* Effect.forEach(
    names,
    (name) => Effect.flatMap(fs.readFileString(path.join(directory, name)), decodeReceipt),
    { concurrency: 1 }
  );
});

/**
 * Remove the packages' receipts, so only this run's are read.
 *
 * **Example** (Clear before a run)
 *
 * ```ts
 * import { clearPropertySweepReceipts } from "@beep/repo-cli/commands/Ci"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(clearPropertySweepReceipts("/repo", []))) // true
 * ```
 *
 * @param repoRoot - the repository root
 * @param packages - the packages about to be swept
 * @category use-cases
 * @since 0.0.0
 */
export const clearPropertySweepReceipts = Effect.fn("CiPropertySweep.clear")(
  function* (repoRoot: string, packages: ReadonlyArray<PropertySweepPackage>) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* Effect.forEach(
      packages,
      (entry) => fs.remove(path.join(repoRoot, entry.dir, PROPERTY_SWEEP_RECEIPTS), { recursive: true, force: true }),
      { concurrency: 8, discard: true }
    );
  },
  Effect.mapError(CiCommandError.new("Failed to clear the property sweep's receipts."))
);

/**
 * How one package's sweep compares with the files it was expected to run.
 *
 * **Example** (A file that did not run)
 *
 * ```ts
 * import { PropertySweepPackage, PropertySweepVerdict } from "@beep/repo-cli/commands/Ci"
 *
 * const entry = PropertySweepPackage.make({ name: "@beep/jsonl", dir: "packages/jsonl", files: ["test/a.test.ts"], integration: [] })
 * console.log(PropertySweepVerdict.make({ package: entry, executed: 0, missing: ["test/a.test.ts"] }).missing.length) // 1
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PropertySweepVerdict extends S.Opaque<PropertySweepVerdict, { readonly brand: unique symbol }>()(
  S.Struct({
    package: PropertySweepPackage,
    executed: S.Int,
    missing: S.Array(S.NonEmptyString),
  }).pipe(
    $I.annoteSchema("PropertySweepVerdict", {
      description:
        "A swept package, how many files it executed, and its expected property files that executed no test.",
    })
  )
) {}

/**
 * Compare the receipts of this run with the expected files: a file with no
 * executed test is missing.
 *
 * **Example** (Judge a run)
 *
 * ```ts
 * import { judgePropertySweep } from "@beep/repo-cli/commands/Ci"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(judgePropertySweep("/repo", []))) // true
 * ```
 *
 * @param repoRoot - the repository root
 * @param packages - the packages that were swept
 * @returns a verdict per package
 * @category use-cases
 * @since 0.0.0
 */
export const judgePropertySweep = Effect.fn("CiPropertySweep.judge")(
  function* (repoRoot: string, packages: ReadonlyArray<PropertySweepPackage>) {
    return yield* Effect.forEach(
      packages,
      Effect.fnUntraced(function* (entry) {
        const receipts = yield* receiptsOf(repoRoot, entry);
        const executed = pipe(
          receipts,
          A.flatMap((receipt) => receipt.files),
          A.filter((file) => file.executed > 0),
          A.map((file) => file.file),
          A.dedupe
        );
        return PropertySweepVerdict.make({
          package: entry,
          executed: A.length(executed),
          missing: A.filter(entry.files, (file) => !A.contains(executed, file)),
        });
      }),
      { concurrency: 8 }
    );
  },
  Effect.mapError(CiCommandError.new("Failed to read the property sweep's receipts."))
);

type SweepReplay = { readonly seed: string; readonly runs: string };

const countOf = (
  verdicts: ReadonlyArray<PropertySweepVerdict>,
  files: (entry: PropertySweepVerdict) => ReadonlyArray<string>
) => A.reduce(verdicts, 0, (total, verdict) => total + A.length(files(verdict)));

/**
 * The lines of a sweep's verdict: the totals, each package's expected and
 * executed file counts (a package may execute more than its property files),
 * each integration file left out,
 * and each expected file that did not run with the command that replays its
 * package.
 *
 * **Example** (Nothing to sweep)
 *
 * ```ts
 * import { propertySweepLines } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(propertySweepLines([], { seed: "1", runs: "400" })[0]) // [property-sweep] 0 package(s): 0 of 0 expected file(s) executed, 0 left to the integration lane
 * ```
 *
 * @param verdicts - a verdict per swept package
 * @param replay - the seed and run floor of this run
 * @returns the lines to print
 * @category projections
 * @since 0.0.0
 */
export const propertySweepLines: {
  (verdicts: ReadonlyArray<PropertySweepVerdict>, replay: SweepReplay): ReadonlyArray<string>;
  (replay: SweepReplay): (verdicts: ReadonlyArray<PropertySweepVerdict>) => ReadonlyArray<string>;
} = dual(2, (verdicts: ReadonlyArray<PropertySweepVerdict>, replay: SweepReplay): ReadonlyArray<string> => {
  const expected = countOf(verdicts, (verdict) => verdict.package.files);
  const missing = countOf(verdicts, (verdict) => verdict.missing);
  const integration = countOf(verdicts, (verdict) => verdict.package.integration);
  return [
    `[property-sweep] ${A.length(verdicts)} package(s): ${expected - missing} of ${expected} expected file(s) executed, ${integration} left to the integration lane`,
    ...A.map(
      verdicts,
      (verdict) =>
        `[property-sweep] ${verdict.package.name}: ${A.length(verdict.package.files)} expected, ${verdict.executed} executed`
    ),
    ...A.flatMap(verdicts, (verdict) =>
      A.map(
        verdict.package.integration,
        (file) => `[property-sweep] left to the integration lane: ${verdict.package.dir}/${file}`
      )
    ),
    ...A.flatMap(verdicts, (verdict) =>
      A.map(verdict.missing, (file) => `[property-sweep] expected and not executed: ${verdict.package.dir}/${file}`)
    ),
    ...A.map(
      A.filter(verdicts, (verdict) => A.isReadonlyArrayNonEmpty(verdict.missing)),
      (verdict) => `[property-sweep] replay: ${propertySweepReplay(verdict.package.name, replay)}`
    ),
  ];
});

/**
 * The command that replays one package of a sweep.
 *
 * **Example** (Replay a package)
 *
 * ```ts
 * import { propertySweepReplay } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(propertySweepReplay("@beep/jsonl", { seed: "7", runs: "1000" }))
 * // BEEP_FC_SEED=7 BEEP_FC_NUM_RUNS=1000 bunx turbo run test --filter=@beep/jsonl --cache=local:,remote:
 * ```
 *
 * @param name - the package to replay
 * @param replay - the seed and run floor of the sweep
 * @returns a shell command
 * @category projections
 * @since 0.0.0
 */
export const propertySweepReplay: {
  (name: string, replay: SweepReplay): string;
  (replay: SweepReplay): (name: string) => string;
} = dual(
  2,
  (name: string, replay: SweepReplay): string =>
    `BEEP_FC_SEED=${replay.seed} BEEP_FC_NUM_RUNS=${replay.runs} bunx turbo run test --filter=${name} ${PROPERTY_SWEEP_NO_CACHE}`
);

/**
 * The Turbo flag that neither reads nor writes any cache.
 *
 * **Example** (Read the flag)
 *
 * ```ts
 * import { PROPERTY_SWEEP_NO_CACHE } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(PROPERTY_SWEEP_NO_CACHE) // --cache=local:,remote:
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const PROPERTY_SWEEP_NO_CACHE = "--cache=local:,remote:";

/**
 * Whether a failed sweep is red: some expected file executed no test, or a
 * package was selected with none.
 *
 * **Example** (An empty sweep passes)
 *
 * ```ts
 * import { propertySweepIsComplete } from "@beep/repo-cli/commands/Ci"
 *
 * console.log(propertySweepIsComplete([])) // true
 * ```
 *
 * @param verdicts - a verdict per swept package
 * @returns whether every expected file executed
 * @category predicates
 * @since 0.0.0
 */
export const propertySweepIsComplete = (verdicts: ReadonlyArray<PropertySweepVerdict>): boolean =>
  A.every(verdicts, (verdict) => A.isReadonlyArrayEmpty(verdict.missing));
