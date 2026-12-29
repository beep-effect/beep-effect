/**
 * Live host and cgroup memory budgets for repository admission, and the host
 * pressure readings stamped on admission rows.
 * @packageDocumentation
 * @since 0.0.0
 */
import * as NodeOS from "node:os";
import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as FileSystem from "effect/FileSystem";
import { dual, pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as Num from "effect/Number";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as Tuple from "effect/Tuple";
import { constrainedCeilingGib, liveComputeMemorySource } from "./ComputeProfile.ts";
import { CgroupBytes, CgroupMemoryBudget, CgroupMemoryReading, QualityHostBudgetFile } from "./MemoryStats.schemas.ts";
import { processIdentityStatus } from "./ProcessIdentity.ts";
import { QualitySchedulerError } from "./QualityScheduler.schemas.ts";
import { RunScopeCgroupPath } from "./RunScope.schemas.ts";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import type { ComputeMemorySource } from "./ComputeProfile.ts";
import type { AdmissionConfig, AdmissionPressureStamp, YeetAdmissionLease } from "./QualityScheduler.schemas.ts";

// Preserve the existing Context key while its implementation gains an owner.
const $legacyServiceId = $RepoCliId.create("internal/repo-run/QualityScheduler");
const GIB = 1024 * 1024 * 1024;
const MEMINFO_PATH = "/proc/meminfo";
const MOUNTINFO_PATH = "/proc/self/mountinfo";
const PRESSURE_DIRECTORY = "/proc/pressure";
const AGENT_RUNS_SLICE_SUFFIX = "/agent-runs.slice";

/**
 * Shape of the {@link MemoryStats} service.
 *
 * @category services
 * @since 0.0.0
 */
export interface MemoryStatsShape {
  /**
   * Currently available memory in GiB, re-read on every evaluation.
   *
   * Under a cgroup ceiling this is `min(MemAvailable, ceilingGib - process RSS)`:
   * this compatibility reading uses the runtime ceiling and RSS. Reservation
   * budgeting additionally reads ancestor `memory.current` through procfs.
   */
  readonly availableGib: Effect.Effect<number>;

  /**
   * The process memory ceiling in GiB: the cgroup ceiling from
   * `process.constrainedMemory()` when it is tighter than installed memory,
   * otherwise `MemTotal`.
   */
  readonly ceilingGib: Effect.Effect<number>;
  /** Capacity in the host domain, tightened by reservations in each caller ancestor.
   * Legacy providers omit this and retain conservative global accounting.
   */
  readonly reservationCapacity?: (
    leases: ReadonlyArray<YeetAdmissionLease>,
    config: AdmissionConfig,
    destination?: O.Option<string>
  ) => Effect.Effect<number>;
  /** The caller's own run scope `memory.stat` anon and file bytes, `None` outside a run scope or when unreadable.
   * Legacy providers omit this and the admission sampler records nothing.
   */
  readonly runScopeMemory?: (unitName: string) => Effect.Effect<O.Option<CgroupMemoryReading>>;
  /** Installed physical memory in GiB (`MemTotal`). */
  readonly totalGib: Effect.Effect<number>;
}

/**
 * Service reporting live machine memory availability for admission decisions.
 *
 * **Example** (Provide a fixed reading in tests)
 *
 * ```ts
 * import { MemoryStats } from "@beep/repo-cli/test/RepoRun"
 * import * as Effect from "effect/Effect";
 * import * as Layer from "effect/Layer";
 * const fixed = Layer.succeed(
 *   MemoryStats,
 *   MemoryStats.of({ availableGib: Effect.succeed(50), totalGib: Effect.succeed(128), ceilingGib: Effect.succeed(128) })
 * )
 * console.log(Layer.isLayer(fixed)) // true
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class MemoryStats extends Context.Service<MemoryStats, MemoryStatsShape>()($legacyServiceId`MemoryStats`) {}

/**
 * Read a meminfo field in GiB for the scheduler's existing parser test seam.
 *
 * **Example** (Decode available memory)
 *
 * ```ts
 * import { qualitySchedulerForTesting } from "@beep/repo-cli/test/RepoRun"
 * import * as O from "effect/Option"
 * console.log(O.isSome(qualitySchedulerForTesting.parseMeminfoFieldGib("MemAvailable: 1024 kB", "MemAvailable:"))) // true
 * ```
 *
 * @internal
 * @category parsing
 * @since 0.0.0
 */
export const parseMeminfoFieldGib: {
  (meminfo: string, field: string): O.Option<number>;
  (field: string): (meminfo: string) => O.Option<number>;
} = dual(
  2,
  (meminfo: string, field: string): O.Option<number> =>
    pipe(
      Str.split(meminfo, "\n"),
      A.findFirst(Str.startsWith(field)),
      O.flatMap((line) => A.get(A.filter(Str.split(line, /\s+/), Str.isNonEmpty), 1)),
      O.map(Number),
      O.filter((kib) => !Number.isNaN(kib)),
      O.map((kib) => (kib * 1024) / GIB)
    )
);

// Membership is read live rather than persisted: enterRunScope can move an
// admitted owner. Invalid or unreadable metadata never proves disjointness.
const cgroupMembership = (text: string): O.Option<string> =>
  pipe(
    Str.split(Str.trim(text), "\n"),
    A.filter(Str.startsWith("0::/")),
    O.liftPredicate((lines: ReadonlyArray<string>) => A.length(lines) === 1),
    O.flatMap(A.head),
    O.map(Str.slice(3)),
    O.filter(S.is(RunScopeCgroupPath))
  );

const cgroupContains = (ancestor: string, member: string): boolean =>
  ancestor === "/" || member === ancestor || Str.startsWith(`${ancestor}/`)(member);

const decodeCgroupBytes = S.decodeUnknownOption(CgroupBytes);

const invalidBudget = () => QualitySchedulerError.make({ message: "Cannot establish cgroup admission budget." });
const requireBudgetMetadata = <T>(value: O.Option<T>) => Effect.fromOption(value).pipe(Effect.mapError(invalidBudget));

const readCgroupMembership = Effect.fn("MemoryStats.readCgroupMembership")(function* (pid: number) {
  const fs = yield* FileSystem.FileSystem;
  return yield* fs
    .readFileString(`/proc/${pid}/cgroup`)
    .pipe(Effect.map(cgroupMembership), Effect.orElseSucceed(O.none<string>));
});

const readLeaseMembership = Effect.fnUntraced(function* (lease: YeetAdmissionLease) {
  const before = yield* processIdentityStatus(lease);
  const member = yield* readCgroupMembership(lease.pid);
  const finalMember = yield* readCgroupMembership(lease.pid);
  const after = yield* processIdentityStatus(lease);
  return lease.runScope !== undefined &&
    Equal.equals(member, finalMember) &&
    before === "alive" &&
    after === "alive" &&
    Str.isNonEmpty(lease.procStart)
    ? member
    : O.none<string>();
});

// Native roots lack both controller files; namespace roots can expose limits.
// Permission failures, a partial controller pair and malformed bytes stay errors.
const readControllerBudget = Effect.fnUntraced(function* (ancestor: string, directory: string, isRoot: boolean) {
  const fs = yield* FileSystem.FileSystem;
  const limitTexts = yield* Effect.forEach(
    ["memory.high", "memory.max"],
    (name) =>
      fs.readFileString(`${directory}/${name}`).pipe(
        Effect.asSome,
        Effect.catchIf(
          (error) => error.reason._tag === "NotFound",
          () => Effect.succeed(O.none<string>())
        )
      ),
    { concurrency: 1 }
  );
  if (isRoot && A.every(limitTexts, O.isNone)) return O.none<CgroupMemoryBudget>();
  const limits = yield* Effect.forEach(
    limitTexts,
    Effect.fnUntraced(function* (text) {
      const raw = yield* requireBudgetMetadata(text);
      const value = Str.trim(raw);
      return value === "max" ? Number.POSITIVE_INFINITY : yield* requireBudgetMetadata(decodeCgroupBytes(value));
    }),
    { concurrency: 1 }
  );
  const ceiling = A.reduce(limits, Number.POSITIVE_INFINITY, Num.min);
  if (!S.is(S.Finite)(ceiling)) return O.none<CgroupMemoryBudget>();
  const currentText = yield* fs.readFileString(`${directory}/memory.current`);
  const current = yield* requireBudgetMetadata(decodeCgroupBytes(Str.trim(currentText)));
  return CgroupMemoryBudget.makeOption({
    path: ancestor,
    ceilingGib: ceiling / GIB,
    availableGib: Math.max(0, (ceiling - current) / GIB),
  });
});

const parentCgroupOf = (cgroup: string): string => {
  const rawParent = pipe(Str.split(cgroup, "/"), A.dropRight(1), A.join("/"));
  return Str.isEmpty(rawParent) ? "/" : rawParent;
};

// The controller directory of a cgroup path below the cgroup v2 mount.
const cgroupDirectoryFor = (mountRoot: string, mountPoint: string, cgroup: string): string => {
  const suffix = mountRoot === "/" ? cgroup : Str.slice(mountRoot.length)(cgroup);
  return `${mountPoint}${suffix === "/" ? "" : suffix}`;
};

const readAncestorBudgets = Effect.fnUntraced(function* (target: string, mountRoot: string, mountPoint: string) {
  const ancestors = A.unfold<O.Option<string>, string>(O.some(target), (current) =>
    pipe(
      current,
      O.map((ancestor) =>
        Tuple.make(ancestor, ancestor === mountRoot ? O.none<string>() : O.some(parentCgroupOf(ancestor)))
      )
    )
  );
  return yield* Effect.forEach(
    ancestors,
    (ancestor) =>
      readControllerBudget(ancestor, cgroupDirectoryFor(mountRoot, mountPoint, ancestor), ancestor === mountRoot),
    { concurrency: 1 }
  ).pipe(Effect.map(A.getSomes));
});

// The cgroup v2 mount in `/proc/self/mountinfo`: its root in this namespace and where it is mounted.
const cgroupMountOf = (mounts: string): O.Option<{ readonly root: string; readonly point: string }> =>
  pipe(
    Str.split(mounts, "\n"),
    A.findFirst((line) => pipe(line, Str.includes(" - cgroup2 "))),
    O.map((line) => Str.split(line, " ")),
    O.flatMap((fields) => O.all({ root: A.get(fields, 3), point: A.get(fields, 4) })),
    O.filter(({ point, root }) => S.is(RunScopeCgroupPath)(point) && S.is(RunScopeCgroupPath)(root))
  );

const makeReservationCapacity = (
  fs: FileSystem.FileSystem,
  source: ComputeMemorySource,
  hostAvailableGib: Effect.Effect<number>,
  fallbackAvailableGib: Effect.Effect<number>
) =>
  Effect.fn("MemoryStats.reservationCapacity")(function* (
    leases: ReadonlyArray<YeetAdmissionLease>,
    config: AdmissionConfig,
    destination: O.Option<string> = O.none()
  ) {
    const fallback = fallbackAvailableGib.pipe(
      Effect.map((available) => admissionCapacityTokensFor(available, config))
    );
    const inspect = Effect.gen(function* () {
      const ownerMembership = yield* readCgroupMembership(process.pid);
      const owner = yield* requireBudgetMetadata(ownerMembership);
      const budgetPath = pipe(
        destination,
        O.getOrElse(() => owner)
      );
      const callerOption = O.liftPredicate(S.is(RunScopeCgroupPath))(budgetPath);
      const caller = yield* requireBudgetMetadata(callerOption);
      const mounts = yield* fs.readFileString(MOUNTINFO_PATH);
      const { point: mountPoint, root: mountRoot } = yield* requireBudgetMetadata(cgroupMountOf(mounts));
      if (!cgroupContains(mountRoot, caller)) {
        return yield* invalidBudget();
      }
      const memberships = yield* Effect.forEach(leases, readLeaseMembership, { concurrency: 1 });
      const availableGib = yield* hostAvailableGib;
      const hostCapacity = admissionCapacityTokensFor(availableGib, config);
      const globalTokens = A.reduce(leases, 0, (total, lease) => total + lease.weightTokens);
      const budgets = yield* readAncestorBudgets(caller, mountRoot, mountPoint);
      const capacity = A.reduce(budgets, hostCapacity, (remaining, budget) => {
        const localTokens = A.reduce(
          A.zip(leases, memberships),
          0,
          (total, [lease, member]) =>
            total +
            (O.match(member, { onNone: () => true, onSome: (value) => cgroupContains(budget.path, value) })
              ? lease.weightTokens
              : 0)
        );
        return Math.min(
          remaining,
          globalTokens - localTokens + admissionCapacityTokensFor(budget.availableGib, config)
        );
      });
      const minimumLimitGib = A.reduce(budgets, Number.POSITIVE_INFINITY, (limit, budget) =>
        Math.min(limit, budget.ceilingGib)
      );
      const constrained = constrainedCeilingGib(source);
      if (O.isNone(destination) && O.isSome(constrained) && constrained.value < minimumLimitGib) return yield* fallback;
      const finalMembership = yield* readCgroupMembership(process.pid);
      const finalCaller = yield* requireBudgetMetadata(finalMembership);
      return owner === finalCaller ? capacity : yield* invalidBudget();
    });
    return yield* inspect.pipe(
      Effect.provideService(FileSystem.FileSystem, fs),
      Effect.catch(() => fallback)
    );
  });

const PressureResource = LiteralKit(["cpu", "memory", "io"]);
type PressureResource = typeof PressureResource.Type;
const percent = S.FiniteFromString.pipe(S.decodeTo(S.Finite.check(S.isBetween({ minimum: 0, maximum: 100 }))));
const PressureStats = S.Struct({
  avg10: percent,
  avg60: percent,
  avg300: percent,
  total: S.FiniteFromString.pipe(S.decodeTo(S.Finite.check(S.isGreaterThanOrEqualTo(0)))),
});
const PressureLine = S.Struct({ scope: S.Literals(["some", "full"]), ...PressureStats.fields });
type PressureLine = typeof PressureLine.Type;
const LINE = /^(\S+) avg10=(\S+) avg60=(\S+) avg300=(\S+) total=(\S+)$/;

const decodeLine = S.decodeUnknownOption(PressureLine);

const parsePressureLine = (line: string): O.Option<PressureLine> =>
  pipe(
    Str.trim(line),
    Str.match(LINE),
    O.flatMap((groups) =>
      decodeLine({ scope: groups[1], avg10: groups[2], avg60: groups[3], avg300: groups[4], total: groups[5] })
    )
  );

/**
 * Parse a whole pressure file into its `some` and `full` lines.
 *
 * **Details**
 *
 * Blank lines are ignored. Every other line that does not parse counts as
 * malformed. When a scope appears twice, the first line wins.
 *
 * **Example** (Parse a CPU pressure file)
 *
 * ```ts
 * import { parsePressureFile } from "@beep/repo-cli/test/RepoRun"
 * import * as O from "effect/Option"
 *
 * const reading = parsePressureFile("some avg10=2.00 avg60=1.00 avg300=0.50 total=900\nfull avg10=0.00 avg60=0.00 avg300=0.00 total=0\n")
 * console.log(O.getOrUndefined(O.map(reading.some, (stats) => stats.avg10))) // 2
 * console.log(reading.malformedLines) // 0
 * ```
 *
 * @param text - Raw contents of one `/proc/pressure/<resource>` file.
 * @returns The parsed `some` and `full` figures and the malformed-line count.
 * @category parsing
 * @since 0.0.0
 */
export const parsePressureFile = (text: string) => {
  const lines = A.filter(A.map(Str.split(text, "\n"), Str.trim), Str.isNonEmpty);
  const parsed = A.getSomes(A.map(lines, parsePressureLine));
  const scoped = (scope: PressureLine["scope"]) =>
    O.map(
      A.findFirst(parsed, (line) => line.scope === scope),
      ({ avg10, avg60, avg300, total }) => ({ avg10, avg60, avg300, total })
    );
  return {
    some: scoped("some"),
    full: scoped("full"),
    malformedLines: lines.length - parsed.length,
  };
};

const readPressureSome10 = (fs: FileSystem.FileSystem, resource: PressureResource) =>
  fs.readFileString(`${PRESSURE_DIRECTORY}/${resource}`).pipe(
    Effect.map((text) => O.map(parsePressureFile(text).some, (stats) => stats.avg10)),
    Effect.orElseSucceed(O.none<number>)
  );

const readCgroupMemoryBytes = Effect.fnUntraced(function* (directory: string) {
  const fs = yield* FileSystem.FileSystem;
  const text = yield* fs.readFileString(`${directory}/memory.current`);
  return yield* requireBudgetMetadata(decodeCgroupBytes(Str.trim(text)));
});

// The writer's own cgroup is its lease's run scope (or detached proof unit), so its parent is
// `agent-runs.slice` exactly when run scopes are active. Lease owners are read by pid: the
// scan that listed them has just verified each one alive. A lease whose membership cannot be
// read (its owner exited since the scan) makes the remainder unknown rather than overstated,
// so every membership must read; readable memberships outside the slice are left out.
const readUnadmittedSliceBytes = Effect.fnUntraced(function* (leases: ReadonlyArray<YeetAdmissionLease>) {
  const fs = yield* FileSystem.FileSystem;
  const ownMembership = yield* readCgroupMembership(process.pid);
  const slice = yield* requireBudgetMetadata(
    pipe(ownMembership, O.map(parentCgroupOf), O.filter(Str.endsWith(AGENT_RUNS_SLICE_SUFFIX)))
  );
  const mounts = yield* fs.readFileString(MOUNTINFO_PATH);
  const mount = yield* requireBudgetMetadata(cgroupMountOf(mounts));
  const memberships = yield* Effect.forEach(leases, (lease) => readCgroupMembership(lease.pid), { concurrency: 1 });
  const everyMembership = yield* requireBudgetMetadata(O.all(memberships));
  const leaseCgroups = A.dedupe(A.filter(everyMembership, Str.startsWith(`${slice}/`)));
  const sliceBytes = yield* readCgroupMemoryBytes(cgroupDirectoryFor(mount.root, mount.point, slice));
  const leaseBytes = yield* Effect.forEach(
    leaseCgroups,
    (cgroup) => readCgroupMemoryBytes(cgroupDirectoryFor(mount.root, mount.point, cgroup)),
    { concurrency: 1 }
  );
  return Math.max(0, sliceBytes - Num.sumAll(leaseBytes));
});

const memoryStatField = (lines: ReadonlyArray<string>, field: string): O.Option<number> =>
  pipe(
    lines,
    A.findFirst(Str.startsWith(`${field} `)),
    O.flatMap((line) => decodeCgroupBytes(Str.trim(Str.slice(field.length + 1)(line))))
  );

/**
 * Parse the `anon` and `file` byte counts out of one cgroup's `memory.stat` text.
 *
 * **Example** (Read anon and file bytes)
 *
 * ```ts
 * import { parseCgroupMemoryStat } from "@beep/repo-cli/test/RepoRun"
 * import * as O from "effect/Option"
 *
 * const reading = parseCgroupMemoryStat("anon 4096\nfile 8192\nkernel 12\n")
 * console.log(O.isSome(reading)) // true
 * ```
 *
 * @param text - The `memory.stat` file contents.
 * @returns Both byte counts, or `None` when either line is missing or malformed.
 * @internal
 * @category parsing
 * @since 0.0.0
 */
export const parseCgroupMemoryStat = (text: string): O.Option<CgroupMemoryReading> => {
  const lines = Str.split(text, "\n");
  return pipe(
    O.all({ anonBytes: memoryStatField(lines, "anon"), fileBytes: memoryStatField(lines, "file") }),
    O.flatMap(CgroupMemoryReading.makeOption)
  );
};

const readOwnRunScopeMemory = Effect.fnUntraced(function* (unitName: string) {
  const fs = yield* FileSystem.FileSystem;
  const ownMembership = yield* readCgroupMembership(process.pid);
  const scope = yield* requireBudgetMetadata(
    O.filter(ownMembership, (cgroup) => Str.endsWith(`${AGENT_RUNS_SLICE_SUFFIX}/${unitName}`)(cgroup))
  );
  const mounts = yield* fs.readFileString(MOUNTINFO_PATH);
  const mount = yield* requireBudgetMetadata(cgroupMountOf(mounts));
  const mountedScope = yield* requireBudgetMetadata(O.liftPredicate(scope, (path) => cgroupContains(mount.root, path)));
  const text = yield* fs.readFileString(`${cgroupDirectoryFor(mount.root, mount.point, mountedScope)}/memory.stat`);
  return parseCgroupMemoryStat(text);
});

/**
 * Read the host-pressure part of an admission row's pressure stamp (SCHE-09 slice 2).
 *
 * **Details**
 *
 * The three `psi*Some10` readings are the `some avg10` share of
 * `/proc/pressure/{cpu,memory,io}`. `unadmittedSliceGib` is `agent-runs.slice` `memory.current` minus
 * the `memory.current` of each live lease owner's cgroup inside the slice,
 * rounded to 0.001 GiB. Every reading is best effort: a missing or malformed
 * pressure file, a writer outside the slice, a lease owner whose cgroup
 * membership cannot be read, or an unreadable cgroup file reads `None`, so a
 * partial reading is never reported as a number. Nothing here fails or feeds
 * an admission decision.
 *
 * **Example** (Build the reading effect)
 *
 * ```ts
 * import { readAdmissionHostPressure } from "@beep/repo-cli/test/RepoRun"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(readAdmissionHostPressure([]))) // true
 * ```
 *
 * @param leases - The live leases whose cgroups are subtracted from the slice.
 * @returns The PSI readings and the unadmitted slice memory, each `None` when unreadable.
 * @category admission
 * @since 0.0.0
 */
export const readAdmissionHostPressure = Effect.fn("MemoryStats.readAdmissionHostPressure")(function* (
  leases: ReadonlyArray<YeetAdmissionLease>
): Effect.fn.Return<
  Pick<AdmissionPressureStamp, "psiCpuSome10" | "psiMemorySome10" | "psiIoSome10" | "unadmittedSliceGib">,
  never,
  FileSystem.FileSystem
> {
  const fs = yield* FileSystem.FileSystem;
  return yield* Effect.all(
    {
      psiCpuSome10: readPressureSome10(fs, PressureResource.Enum.cpu),
      psiMemorySome10: readPressureSome10(fs, PressureResource.Enum.memory),
      psiIoSome10: readPressureSome10(fs, PressureResource.Enum.io),
      unadmittedSliceGib: readUnadmittedSliceBytes(leases).pipe(
        Effect.map((bytes) => Num.round(bytes / GIB, 3)),
        Effect.option
      ),
    },
    { concurrency: 1 }
  );
});

const makeMemoryStats = Effect.fnUntraced(function* (
  source: ComputeMemorySource
): Effect.fn.Return<MemoryStatsShape, never, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  const meminfoFieldGib = (field: string, fallback: () => number) =>
    fs.readFileString(MEMINFO_PATH).pipe(
      Effect.map((meminfo) => parseMeminfoFieldGib(meminfo, field)),
      Effect.orElseSucceed(O.none<number>),
      Effect.map(O.getOrElse(fallback))
    );
  // Non-Linux fallback: NodeOS.freemem() under-reports (no reclaimable cache), which
  // only makes admission more conservative.
  const memAvailableGib = meminfoFieldGib("MemAvailable:", () => NodeOS.freemem() / GIB);
  const totalGib = meminfoFieldGib("MemTotal:", () => NodeOS.totalmem() / GIB);
  const constrainedGib = Effect.sync(() => constrainedCeilingGib(source));
  const availableGib = Effect.flatMap(
    constrainedGib,
    O.match({
      onNone: () => memAvailableGib,
      onSome: (ceilingGib) =>
        Effect.map(memAvailableGib, (available) =>
          Math.min(available, Math.max(0, ceilingGib - source.residentBytes() / GIB))
        ),
    })
  );
  return {
    availableGib,
    runScopeMemory: (unitName) =>
      readOwnRunScopeMemory(unitName).pipe(
        Effect.provideService(FileSystem.FileSystem, fs),
        Effect.orElseSucceed(O.none<CgroupMemoryReading>)
      ),
    reservationCapacity: makeReservationCapacity(fs, source, memAvailableGib, availableGib),
    totalGib,
    ceilingGib: Effect.flatMap(constrainedGib, O.match({ onNone: () => totalGib, onSome: Effect.succeed })),
  };
});

/**
 * Build a {@link MemoryStats} layer from an explicit memory source.
 *
 * **Details**
 *
 * `/proc/meminfo` supplies `MemAvailable` and `MemTotal`; the source supplies
 * the cgroup ceiling and process RSS. Under a ceiling tighter than installed
 * memory, `availableGib` is clamped to `ceilingGib - RSS` and `ceilingGib`
 * reports the ceiling, otherwise `MemTotal`.
 *
 * **Example** (Build a layer for a 7 GiB slice)
 *
 * ```ts
 * import { memoryStatsLayerFor } from "@beep/repo-cli/test/RepoRun"
 * import * as Layer from "effect/Layer";
 * const GIB = 1024 ** 3
 * const layer = memoryStatsLayerFor({
 *   constrainedMemoryBytes: () => 7 * GIB,
 *   totalMemoryBytes: () => 15 * GIB,
 *   residentBytes: () => 0,
 * })
 * console.log(Layer.isLayer(layer)) // true
 * ```
 *
 * @param source - Cgroup ceiling, installed memory, and RSS readings.
 * @returns A layer reading live meminfo through the given source.
 * @category services
 * @since 0.0.0
 */
export const memoryStatsLayerFor = (
  source: ComputeMemorySource
): Layer.Layer<MemoryStats, never, FileSystem.FileSystem> =>
  Layer.effect(MemoryStats, Effect.map(makeMemoryStats(source), MemoryStats.of));

/**
 * Production {@link MemoryStats} layer reading `/proc/meminfo` `MemAvailable`,
 * clamped by the process cgroup ceiling from `process.constrainedMemory()`.
 *
 * **Example** (Reference the live layer)
 *
 * ```ts
 * import { MemoryStatsLive } from "@beep/repo-cli/test/RepoRun"
 * import * as Layer from "effect/Layer";
 * console.log(Layer.isLayer(MemoryStatsLive)) // true
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export const MemoryStatsLive: Layer.Layer<MemoryStats, never, SecureRandom.SecureRandom | FileSystem.FileSystem> =
  memoryStatsLayerFor(liveComputeMemorySource);

/**
 * Compute the admission capacity in tokens for one memory reading.
 *
 * Chartered formula (SPEC D1): `min(capacityMax, floor((available − reserve) / slot))`,
 * with a hard zero below the admission floor.
 *
 * **Example** (Capacity at 50 GiB available)
 *
 * ```ts
 * import { AdmissionConfig, admissionCapacityTokensFor } from "@beep/repo-cli/test/RepoRun"
 *
 * console.log(admissionCapacityTokensFor(50, AdmissionConfig.make({}))) // 8
 * ```
 *
 * @param availableGib - Live `MemAvailable` reading in GiB.
 * @param config - Admission policy knobs.
 * @returns Whole token capacity, never negative.
 * @category admission
 * @since 0.0.0
 */
export const admissionCapacityTokensFor: {
  (availableGib: number, config: AdmissionConfig): number;
  (config: AdmissionConfig): (availableGib: number) => number;
} = dual(2, (availableGib: number, config: AdmissionConfig): number => {
  if (availableGib < config.hardFloorGib) {
    return 0;
  }
  const raw = Math.floor((availableGib - config.reserveGib) / config.slotSizeGib);
  return Math.max(0, Math.min(config.capacityMaxTokens, raw));
});

/**
 * Path of the fleet host-budget file, relative to the home directory.
 *
 * **Example** (Read the relative path)
 *
 * ```ts
 * import { QUALITY_HOST_BUDGET_FILE } from "@beep/repo-cli/test/Quality"
 *
 * console.log(QUALITY_HOST_BUDGET_FILE) // ".config/beep/host-budget.json"
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const QUALITY_HOST_BUDGET_FILE = ".config/beep/host-budget.json";

const QUALITY_HOST_BUDGET_READ_TIMEOUT = "2 seconds";
const QUALITY_HOST_BUDGET_FILE_BYTE_LIMIT = BigInt(64 * 1024);

const decodeHostBudgetFileJson = S.decodeUnknownOption(S.fromJsonString(QualityHostBudgetFile));

/**
 * Read the fleet host-budget file under a home directory.
 *
 * **Details**
 *
 * A missing, unreadable or invalid file yields `None` and is never fatal; the
 * plan then falls back to the derived budget. So does a path that is not a
 * regular file, a file larger than 64 KiB, or a read that takes longer than
 * two seconds.
 *
 * **Example** (Build the reader effect)
 *
 * ```ts
 * import { readQualityHostBudgetFile } from "@beep/repo-cli/test/Quality"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(readQualityHostBudgetFile("/home/user"))) // true
 * ```
 *
 * @param homeDirectory - The home directory holding `.config/beep/host-budget.json`.
 * @returns The decoded file, or `None`.
 * @category configuration
 * @since 0.0.0
 */
export const readQualityHostBudgetFile = Effect.fn("QualityPlan.readQualityHostBudgetFile")(function* (
  homeDirectory: string
): Effect.fn.Return<O.Option<QualityHostBudgetFile>, never, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const file = path.join(homeDirectory, QUALITY_HOST_BUDGET_FILE);
  const none = O.none<QualityHostBudgetFile>();
  return yield* fs.stat(file).pipe(
    Effect.flatMap((info) =>
      info.type === "File" && info.size <= QUALITY_HOST_BUDGET_FILE_BYTE_LIMIT
        ? Effect.map(fs.readFileString(file), decodeHostBudgetFileJson)
        : Effect.succeed(none)
    ),
    Effect.orElseSucceed(() => none),
    Effect.timeoutOption(QUALITY_HOST_BUDGET_READ_TIMEOUT),
    Effect.map(O.flatten)
  );
});
