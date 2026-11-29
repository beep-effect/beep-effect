/**
 * The SCHE-07 memory shadow: a raise-only calibration replayed over sampled admission releases.
 * @packageDocumentation
 * @since 0.0.0
 */
import * as A from "effect/Array";
import { dual, pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as S from "effect/Schema";
import { AdmissionJournalReleasedV3 } from "./AdmissionJournal.ts";
import { AdmissionMemoryShadowReport, AdmissionMemoryShadowUnit } from "./AdmissionMemoryShadow.schemas.ts";
import { AdmissionUnit } from "./QualityScheduler.schemas.ts";
import type { AdmissionJournalEvent } from "./AdmissionJournal.ts";
import type { AdmissionMemorySample, RecordedAdmissionWorkKind } from "./QualityScheduler.schemas.ts";

const GIB = 1024 ** 3;

/**
 * How long the SCHE-07 shadow runs before it can be read: 14 days.
 *
 * **Example** (Read the shadow span in days)
 *
 * ```ts
 * import { ADMISSION_MEMORY_SHADOW_SPAN_MILLIS } from "@beep/repo-cli/test/RepoRun"
 *
 * console.log(ADMISSION_MEMORY_SHADOW_SPAN_MILLIS / 86_400_000) // 14
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const ADMISSION_MEMORY_SHADOW_SPAN_MILLIS = 14 * 24 * 60 * 60 * 1000;

/**
 * Name the admission unit a sampled release belongs to.
 *
 * **Details**
 *
 * A release without a unit, or with a `tier` unit, is the whole work kind
 * (`tier:<kind>`); a lane is `lane:<gate route>` and a package is
 * `package:<name>#<task>`, its Turbo task id.
 *
 * **Example** (Key a legacy release)
 *
 * ```ts
 * import { admissionMemoryUnitKey } from "@beep/repo-cli/test/RepoRun"
 * import * as O from "effect/Option"
 *
 * console.log(admissionMemoryUnitKey(O.none(), "full-proof")) // "tier:full-proof"
 * ```
 *
 * @param unit - The release row's admission unit, when it carries one.
 * @param kind - The work kind the lease was charged as.
 * @returns The unit's key.
 * @category utilities
 * @since 0.0.0
 */
export const admissionMemoryUnitKey: {
  (unit: O.Option<AdmissionUnit>, kind: RecordedAdmissionWorkKind): string;
  (kind: RecordedAdmissionWorkKind): (unit: O.Option<AdmissionUnit>) => string;
} = dual(2, (unit: O.Option<AdmissionUnit>, kind: RecordedAdmissionWorkKind): string =>
  O.match(unit, {
    onNone: () => `tier:${kind}`,
    onSome: AdmissionUnit.match({
      tier: () => `tier:${kind}`,
      lane: ({ lane }) => `lane:${lane}`,
      package: ({ packageName, task }) => `package:${packageName}#${task}`,
    }),
  })
);

/**
 * Convert a sampled anon peak into admission tokens: at least one, rounded up to whole slots.
 *
 * **Details**
 *
 * Only `anon` counts: file pages are reclaimable and `MemAvailable`, which
 * capacity is read from, already counts them as available. The file peak is
 * recorded for the census, not charged.
 *
 * **Example** (Six GiB of anon in 5 GiB slots)
 *
 * ```ts
 * import { measuredAdmissionTokens } from "@beep/repo-cli/test/RepoRun"
 *
 * console.log(measuredAdmissionTokens(6 * 1024 ** 3, 5)) // 2
 * ```
 *
 * @param anonPeakBytes - Largest sampled `anon` byte count.
 * @param slotSizeGib - GiB per admission token.
 * @returns The measured weight in tokens.
 * @category utilities
 * @since 0.0.0
 */
export const measuredAdmissionTokens: {
  (anonPeakBytes: number, slotSizeGib: number): number;
  (slotSizeGib: number): (anonPeakBytes: number) => number;
} = dual(2, (anonPeakBytes: number, slotSizeGib: number): number =>
  Math.max(1, Math.ceil(anonPeakBytes / (slotSizeGib * GIB)))
);

interface SampledRelease {
  readonly releasedAtMillis: number;
  readonly sample: AdmissionMemorySample;
  readonly unitKey: string;
}

const sampledReleaseOrder = Order.mapInput(Order.Number, (release: SampledRelease) => release.releasedAtMillis);

const sampledReleases = (events: ReadonlyArray<AdmissionJournalEvent>): ReadonlyArray<SampledRelease> =>
  pipe(
    A.filter(events, S.is(AdmissionJournalReleasedV3)),
    A.map((row) =>
      O.map(
        row.memorySample,
        (sample): SampledRelease => ({
          releasedAtMillis: row.releasedAtMillis,
          unitKey: admissionMemoryUnitKey(row.unit, sample.kind),
          sample,
        })
      )
    ),
    A.getSomes,
    A.sort(sampledReleaseOrder)
  );

const emptyUnit = (unitKey: string, seedTokens: number) =>
  AdmissionMemoryShadowUnit.make({
    unitKey,
    samples: 0,
    seedTokens,
    peakMeasuredTokens: 0,
    calibratedTokens: seedTokens,
    undercharges: 0,
    seedUndercharges: 0,
  });

const updateUnit = (
  unit: AdmissionMemoryShadowUnit,
  charged: number,
  measured: number,
  phase: "admit" | "release"
): AdmissionMemoryShadowUnit => {
  if (phase === "release") {
    return AdmissionMemoryShadowUnit.make({
      ...unit,
      peakMeasuredTokens: Math.max(unit.peakMeasuredTokens, measured),
      calibratedTokens: Math.max(unit.calibratedTokens, measured),
    });
  }
  const calibratedTokens = Math.max(unit.calibratedTokens, charged);
  return AdmissionMemoryShadowUnit.make({
    ...unit,
    samples: unit.samples + 1,
    seedTokens: Math.max(unit.seedTokens, charged),
    calibratedTokens,
    undercharges: unit.undercharges + (measured > calibratedTokens ? 1 : 0),
    seedUndercharges: unit.seedUndercharges + (measured > charged ? 1 : 0),
  });
};

interface ReplayEvent {
  readonly atMillis: number;
  readonly phase: "admit" | "release";
  readonly release: SampledRelease;
}

const replayEvents = (releases: ReadonlyArray<SampledRelease>) =>
  pipe(
    releases,
    A.flatMap(
      (release): ReadonlyArray<ReplayEvent> => [
        { phase: "admit", atMillis: release.sample.admittedAtMillis, release },
        { phase: "release", atMillis: release.releasedAtMillis, release },
      ]
    ),
    A.sort(
      Order.combine(
        Order.mapInput(Order.Number, (event: ReplayEvent) => event.atMillis),
        Order.mapInput(Order.String, (event: ReplayEvent) => event.phase)
      )
    )
  );

const unitKeyOrder = Order.mapInput(Order.String, (unit: AdmissionMemoryShadowUnit) => unit.unitKey);

/**
 * Replay the raise-only calibration over every sampled release in the history.
 *
 * **Details**
 *
 * Each unit's calibration starts at its charged weight and rises as earlier
 * leases complete and their measurements become available. An undercharge
 * means the sampled peak exceeded the calibration available at admission.
 * Releases at the same timestamp as an admission cannot inform that admission.
 * The report covers the first 14 days of sampled releases.
 *
 * **Example** (Fold an empty history)
 *
 * ```ts
 * import { foldAdmissionMemoryShadow } from "@beep/repo-cli/test/RepoRun"
 *
 * console.log(foldAdmissionMemoryShadow([], 5).samples) // 0
 * ```
 *
 * @param events - Decoded admission history rows.
 * @param slotSizeGib - GiB per admission token.
 * @returns The shadow report.
 * @category utilities
 * @since 0.0.0
 */
export const foldAdmissionMemoryShadow: {
  (events: ReadonlyArray<AdmissionJournalEvent>, slotSizeGib: number): AdmissionMemoryShadowReport;
  (slotSizeGib: number): (events: ReadonlyArray<AdmissionJournalEvent>) => AdmissionMemoryShadowReport;
} = dual(2, (events: ReadonlyArray<AdmissionJournalEvent>, slotSizeGib: number): AdmissionMemoryShadowReport => {
  const releases = sampledReleases(events);
  const windowStartMillis = O.map(A.head(releases), (release) => release.releasedAtMillis);
  const readableAtMillis = O.map(windowStartMillis, (start) => start + ADMISSION_MEMORY_SHADOW_SPAN_MILLIS);
  const inWindow = A.takeWhile(releases, (release) =>
    O.exists(readableAtMillis, (end) => release.releasedAtMillis < end)
  );
  const units = A.reduce(replayEvents(inWindow), HashMap.empty<string, AdmissionMemoryShadowUnit>(), (byKey, event) => {
    const { unitKey, sample } = event.release;
    const before = O.getOrElse(HashMap.get(byKey, unitKey), () => emptyUnit(unitKey, sample.chargedTokens));
    const measured = measuredAdmissionTokens(sample.anonPeakBytes, slotSizeGib);
    return HashMap.set(byKey, unitKey, updateUnit(before, sample.chargedTokens, measured, event.phase));
  });
  const standings = pipe(HashMap.values(units), A.fromIterable, A.sort(unitKeyOrder));
  return AdmissionMemoryShadowReport.make({
    windowStartMillis,
    readableAtMillis,
    samples: A.length(inWindow),
    undercharges: A.reduce(standings, 0, (total, unit) => total + unit.undercharges),
    seedUndercharges: A.reduce(standings, 0, (total, unit) => total + unit.seedUndercharges),
    units: standings,
  });
});
