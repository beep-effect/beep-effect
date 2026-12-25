/**
 * How the nightly property sweep is split over hosted jobs: which packages a
 * slice runs, at how many runs and from which seed.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { pipe } from "effect/Function";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import { CiCommandError } from "./Ci.errors.ts";
import { CiLanePartitionShard } from "./CiLanePartitions.ts";
import { lptAssign } from "./CiLptAssign.ts";
import { PropertySweepPackage } from "./CiPropertySweep.ts";

const $I = $RepoCliId.create("commands/Ci/CiPropertySweepPlan");

const INT32_MIN = -2_147_483_648;
const INT32_COUNT = 4_294_967_296;

const FileShardSlice = LiteralKit(["cli-1", "cli-2", "cli-3"]);
const SeedChunkSlice = LiteralKit(["deep-1", "deep-2", "deep-3", "deep-4"]);
const PackageBinSlice = LiteralKit([
  "rest-1",
  "rest-2",
  "rest-3",
  "rest-4",
  "rest-5",
  "rest-6",
  "rest-7",
  "rest-8",
  "rest-9",
  "rest-10",
  "rest-11",
  "rest-12",
]);

const FILE_SHARDED_PACKAGE = "@beep/repo-cli";
const SEED_CHUNKED_PACKAGES = ["@beep/annotation", "@beep/markdown", "@beep/rdf"];
const SPLIT_PACKAGES = [FILE_SHARDED_PACKAGE, ...SEED_CHUNKED_PACKAGES];

/**
 * One hosted job of the nightly property sweep.
 *
 * **Details**
 *
 * A `cli-*` slice runs one Vitest shard of `@beep/repo-cli`. A `deep-*` slice
 * runs the packages whose single slowest property outlasts a job at the full
 * run count, at a quarter of the runs and from its own seed. The `rest-*`
 * slices share out every other package.
 *
 * **Example** (Count the slices)
 *
 * ```ts import.meta.vitest name="Count the slices"
 * import { PropertySweepSlice } from "@beep/repo-cli/commands/Ci"
 *
 * PropertySweepSlice.literals.length // => 19
 * ```
 *
 * @category models
 * @since 0.0.0
 */
// decision: property-sweep-runs-as-slices
export const PropertySweepSlice = LiteralKit([
  ...FileShardSlice.literals,
  ...SeedChunkSlice.literals,
  ...PackageBinSlice.literals,
]).pipe(
  $I.annoteSchema("PropertySweepSlice", {
    description: "One hosted job of the nightly property sweep.",
  })
);

/**
 * **Example** (Type a slice)
 *
 * ```ts import.meta.vitest name="Type a slice"
 * import type { PropertySweepSlice } from "@beep/repo-cli/commands/Ci"
 *
 * const slice: PropertySweepSlice = "deep-1"
 * slice // => "deep-1"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type PropertySweepSlice = typeof PropertySweepSlice.Type;

const PositiveRuns = S.FiniteFromString.check(S.isInt(), S.isGreaterThanOrEqualTo(1));
const Int32Seed = S.FiniteFromString.check(S.isInt32());

/**
 * What a slice is planned from: the packages of both sweep steps, and the run
 * floor and seed of the whole sweep.
 *
 * **Details**
 *
 * `scripted` holds the packages with a `test:property` script and `tested` the
 * ones swept through their `test` script.
 *
 * **Example** (A request)
 *
 * ```ts import.meta.vitest name="A request"
 * import { PropertySweepSliceRequest } from "@beep/repo-cli/commands/Ci"
 *
 * const request = PropertySweepSliceRequest.make({ slice: "rest-1", scripted: [], tested: [], runs: 1000, seed: 7 })
 * request.runs // => 1000
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PropertySweepSliceRequest extends S.Opaque<PropertySweepSliceRequest, { readonly brand: unique symbol }>()(
  S.Struct({
    slice: PropertySweepSlice,
    scripted: S.Array(PropertySweepPackage),
    tested: S.Array(PropertySweepPackage),
    runs: PositiveRuns,
    seed: Int32Seed,
  }).pipe(
    $I.annoteSchema("PropertySweepSliceRequest", {
      description: "The packages, run floor and seed of a whole property sweep, and the slice to plan from them.",
    })
  )
) {}

/**
 * What one slice runs.
 *
 * **Example** (A plan)
 *
 * ```ts import.meta.vitest name="A plan"
 * import { PropertySweepSlicePlan } from "@beep/repo-cli/commands/Ci"
 *
 * const plan = PropertySweepSlicePlan.make({ scripted: ["@beep/csv"], tested: [], runs: 1000, seed: 7 })
 * plan.scripted.length // => 1
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PropertySweepSlicePlan extends S.Opaque<PropertySweepSlicePlan, { readonly brand: unique symbol }>()(
  S.Struct({
    scripted: S.Array(S.NonEmptyString),
    tested: S.Array(PropertySweepPackage),
    runs: S.Int,
    seed: S.Int,
    shard: S.optionalKey(CiLanePartitionShard),
  }).pipe(
    $I.annoteSchema("PropertySweepSlicePlan", {
      description: "The packages one slice of the property sweep runs, with its run floor, seed and Vitest shard.",
    })
  )
) {}

type SliceShare = {
  readonly packages: ReadonlyArray<string>;
  readonly runs: number;
  readonly seed: number;
  readonly shard?: CiLanePartitionShard;
};

const positionIn = (slices: ReadonlyArray<string>, slice: PropertySweepSlice): O.Option<number> =>
  A.findFirstIndex(slices, (candidate) => candidate === slice);

const evenlySpacedSeed = (seed: number, index: number, chunks: number): number =>
  ((seed - INT32_MIN + index * Math.floor(INT32_COUNT / chunks)) % INT32_COUNT) + INT32_MIN;

const allPackages = (request: PropertySweepSliceRequest): ReadonlyArray<PropertySweepPackage> =>
  A.appendAll(request.scripted, request.tested);

const fileShardShare = (request: PropertySweepSliceRequest): O.Option<SliceShare> =>
  O.map(positionIn(FileShardSlice.literals, request.slice), (index) => ({
    packages: [FILE_SHARDED_PACKAGE],
    runs: request.runs,
    seed: request.seed,
    shard: CiLanePartitionShard.make({ index: index + 1, total: A.length(FileShardSlice.literals) }),
  }));

const seedChunkShare = (request: PropertySweepSliceRequest): O.Option<SliceShare> => {
  const chunks = A.length(SeedChunkSlice.literals);
  return O.map(positionIn(SeedChunkSlice.literals, request.slice), (index) => ({
    packages: SEED_CHUNKED_PACKAGES,
    runs: Math.ceil(request.runs / chunks),
    seed: evenlySpacedSeed(request.seed, index, chunks),
  }));
};

const packageBinShare = (request: PropertySweepSliceRequest): SliceShare => {
  const items = pipe(
    allPackages(request),
    A.filter((entry) => !A.contains(SPLIT_PACKAGES, entry.name)),
    A.map((entry) => ({ key: entry.name, value: entry.name, weight: A.length(entry.files) + 1 }))
  );
  const bins = lptAssign(items, A.length(PackageBinSlice.literals));
  return {
    packages: pipe(
      positionIn(PackageBinSlice.literals, request.slice),
      O.flatMap((index) => A.get(bins, index)),
      O.map((bin) => bin.items),
      O.getOrElse(A.empty<string>)
    ),
    runs: request.runs,
    seed: request.seed,
  };
};

const shareOf = (request: PropertySweepSliceRequest): SliceShare =>
  pipe(
    fileShardShare(request),
    O.orElse(() => seedChunkShare(request)),
    O.getOrElse(() => packageBinShare(request))
  );

/**
 * Plan one slice of the nightly property sweep.
 *
 * **Details**
 *
 * Every package of both steps is in the slices of exactly one kind. A package
 * no kind names goes to a `rest-*` slice, so a new package needs no edit here.
 * The `deep-*` slices together do at least the requested runs of each
 * property, each from a different seed. Planning fails when a package split by
 * name has left the sweep, or when the slice would run nothing.
 *
 * **Example** (Plan a slice)
 *
 * ```ts import.meta.vitest name="Plan a slice"
 * import { planPropertySweepSlice, PropertySweepSliceRequest } from "@beep/repo-cli/commands/Ci"
 * import * as Effect from "effect/Effect"
 *
 * const request = PropertySweepSliceRequest.make({ slice: "rest-1", scripted: [], tested: [], runs: 1000, seed: 7 })
 * Effect.isEffect(planPropertySweepSlice(request)) // => true
 * ```
 *
 * @param request - the slice, the packages of both steps, and the sweep's runs and seed
 * @returns the packages, run floor, seed and shard of the slice
 * @category use-cases
 * @since 0.0.0
 */
export const planPropertySweepSlice = Effect.fn("CiPropertySweepPlan.plan")(function* (
  request: PropertySweepSliceRequest
) {
  const names = A.map(allPackages(request), (entry) => entry.name);
  const absent = A.filter(SPLIT_PACKAGES, (name) => !A.contains(names, name));
  if (A.isReadonlyArrayNonEmpty(absent)) {
    return yield* CiCommandError.make({
      message: `The property sweep splits ${A.join(absent, ", ")} by name, but no sweep step runs it.`,
    });
  }
  const { packages, ...share } = shareOf(request);
  const isMine = (entry: PropertySweepPackage): boolean => A.contains(packages, entry.name);
  const scripted = A.map(A.filter(request.scripted, isMine), (entry) => entry.name);
  const tested = A.filter(request.tested, isMine);
  if (A.isReadonlyArrayEmpty(scripted) && A.every(tested, (entry) => A.isReadonlyArrayEmpty(entry.files))) {
    return yield* CiCommandError.make({ message: `Property sweep slice ${request.slice} has no package to run.` });
  }
  return PropertySweepSlicePlan.make({ ...share, scripted, tested });
});
