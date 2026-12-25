/**
 * Service implementation of the corpus restore programs.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $CorpusRestoreId } from "@beep/identity/packages";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { preserveRestorationArchiveImpl, verifyRestorationArchiveImpl } from "./internal/Restoration.ts";
import {
  reconcileRestorationAcceptanceImpl,
  restoreLegacyWordImpl,
  restoreMailImpl,
  restoreRecycleImpl,
} from "./internal/RestorationTransformations.ts";
import type * as Digest from "effect/crypto/Digest";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import type * as FileSystem from "effect/FileSystem";
import type * as Path from "effect/Path";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import type { CorpusCommandError } from "./CorpusRestore.errors.ts";
import type {
  RestorationAcceptanceRecord,
  RestorationLegacyWordOptions,
  RestorationMailOptions,
  RestorationPreserveOptions,
  RestorationRecycleOptions,
  RestorationRunSummary,
  RestorationVerifyOptions,
} from "./CorpusRestore.schemas.ts";

const $I = $CorpusRestoreId.create("CorpusRestore.service");

type CorpusRestoreServiceRequirements =
  | Digest.Digest
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner;

/**
 * Service contract for corpus restore operations.
 *
 * **Example** (List service method keys)
 *
 * ```ts
 * import type { CorpusRestoreServiceShape } from "@beep/corpus-restore"
 *
 * const methodNames: ReadonlyArray<keyof CorpusRestoreServiceShape> = ["restoreMail", "restoreRecycle"]
 * console.log(methodNames.length) // 2
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export interface CorpusRestoreServiceShape {
  /**
   * Preserve the ratified corpus state through the resumable archive boundary.
   *
   * @since 0.0.0
   */
  readonly preserveRestorationArchive: (
    options: RestorationPreserveOptions
  ) => Effect.Effect<RestorationRunSummary, CorpusCommandError>;

  /**
   * Reconcile preservation and all transformation families into separate immutable acceptance records.
   *
   * @since 0.0.0
   */
  readonly reconcileRestorationAcceptance: (
    options: RestorationVerifyOptions
  ) => Effect.Effect<ReadonlyArray<RestorationAcceptanceRecord>, CorpusCommandError>;

  /**
   * Convert every distinct legacy-Word digest through the pinned sandboxed fidelity pipeline.
   *
   * @since 0.0.0
   */
  readonly restoreLegacyWord: (
    options: RestorationLegacyWordOptions
  ) => Effect.Effect<RestorationRunSummary, CorpusCommandError>;

  /**
   * Restore the selected mail slice or full mail estate after preservation passes.
   *
   * @since 0.0.0
   */
  readonly restoreMail: (options: RestorationMailOptions) => Effect.Effect<RestorationRunSummary, CorpusCommandError>;

  /**
   * Restore all recycle surfaces through the four-class occurrence join.
   *
   * @since 0.0.0
   */
  readonly restoreRecycle: (
    options: RestorationRecycleOptions
  ) => Effect.Effect<RestorationRunSummary, CorpusCommandError>;

  /**
   * Independently reparse and verify a sealed restoration archive.
   *
   * @since 0.0.0
   */
  readonly verifyRestorationArchive: (
    options: RestorationVerifyOptions
  ) => Effect.Effect<RestorationRunSummary, CorpusCommandError>;
}

/**
 * Service tag for corpus restore operations.
 *
 * **Example** (Verify an archive through the service tag)
 *
 * ```ts
 * import { CorpusRestoreService, RestorationVerifyOptions } from "@beep/corpus-restore"
 * import * as Effect from "effect/Effect"
 *
 * const program = Effect.flatMap(CorpusRestoreService, (service) =>
 *   service.verifyRestorationArchive(
 *     RestorationVerifyOptions.make({ corpusRoot: "/archive/corpus", runLabel: "restoration-1" })
 *   )
 * )
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class CorpusRestoreService extends Context.Service<CorpusRestoreService, CorpusRestoreServiceShape>()(
  $I`CorpusRestoreService`
) {}

const makeCorpusRestoreService = Effect.fn("CorpusRestoreService.make")(function* () {
  const runtimeContext = yield* Effect.context<CorpusRestoreServiceRequirements>();

  return CorpusRestoreService.of({
    preserveRestorationArchive: Effect.fn("CorpusRestoreService.preserveRestorationArchive")((options) =>
      preserveRestorationArchiveImpl(options).pipe(Effect.provide(runtimeContext))
    ),
    reconcileRestorationAcceptance: Effect.fn("CorpusRestoreService.reconcileRestorationAcceptance")((options) =>
      reconcileRestorationAcceptanceImpl(options.corpusRoot, options.runLabel).pipe(Effect.provide(runtimeContext))
    ),
    restoreMail: Effect.fn("CorpusRestoreService.restoreMail")((options) =>
      restoreMailImpl(options).pipe(Effect.provide(runtimeContext))
    ),
    restoreLegacyWord: Effect.fn("CorpusRestoreService.restoreLegacyWord")((options) =>
      restoreLegacyWordImpl(options).pipe(Effect.provide(runtimeContext))
    ),
    restoreRecycle: Effect.fn("CorpusRestoreService.restoreRecycle")((options) =>
      restoreRecycleImpl(options).pipe(Effect.provide(runtimeContext))
    ),
    verifyRestorationArchive: Effect.fn("CorpusRestoreService.verifyRestorationArchive")((options) =>
      verifyRestorationArchiveImpl(options).pipe(Effect.provide(runtimeContext))
    ),
  });
});

/**
 * Live service layer for corpus restore operations.
 *
 * **Example** (Reference the live restore layer)
 *
 * ```ts
 * import { CorpusRestoreServiceLive } from "@beep/corpus-restore"
 *
 * const layers = { restore: CorpusRestoreServiceLive }
 * console.log(Object.keys(layers)) // ["restore"]
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const CorpusRestoreServiceLive: Layer.Layer<CorpusRestoreService, never, CorpusRestoreServiceRequirements> =
  Layer.effect(CorpusRestoreService, makeCorpusRestoreService());

/**
 * Preserve a ratified corpus snapshot through a resumable, durably synced archive boundary.
 *
 * **Example** (Build a preservation program)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { preserveRestorationArchive, RestorationPreserveOptions } from "@beep/corpus-restore"
 * import * as Effect from "effect/Effect";
 * const PosInt = S.Int.check(S.isGreaterThan(0))
 *
 * const program = preserveRestorationArchive(RestorationPreserveOptions.make({
 *   absentRecycleTreePath: "/archive/absent",
 *   capacityCeilingBytes: PosInt.make(8),
 *   corpusRoot: "/archive/corpus",
 *   expectedCollectorRowCount: S.Natural.make(1),
 *   expectedMissingRecyclePayloadCount: S.Natural.make(0),
 *   expectedMutatedDestinationCount: S.Natural.make(0),
 *   expectedRootArchiveBytes: S.Natural.make(4),
 *   expectedSourceDirectoryCount: S.Natural.make(1),
 *   expectedSourceFileCount: S.Natural.make(1),
 *   expectedSourceTreeBytes: S.Natural.make(4),
 *   minimumFreeAfterBytes: S.Natural.make(0),
 *   rootArchivePath: "/source/archive.zip",
 *   sourceManifestPath: "/source/manifest.jsonl",
 *   sourceRoot: "/source/tree"
 * }))
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @param options - Explicit source paths, opening denominators, and approved byte ceilings.
 * @returns Aggregate object, byte, elapsed-time, and unapproved-terminal counts.
 * @effects Delegates to `CorpusRestoreService`; the live service reconciles opening evidence, streams bytes into atomic destinations, fsyncs payload and ledger boundaries, and appends provenance.
 * @category use-cases
 * @since 0.0.0
 */
export const preserveRestorationArchive = Effect.fn("CorpusRestore.preserveRestorationArchive")(function* (
  options: RestorationPreserveOptions
): Effect.fn.Return<RestorationRunSummary, CorpusCommandError, CorpusRestoreService> {
  const restore = yield* CorpusRestoreService;
  return yield* restore.preserveRestorationArchive(options);
});

/**
 * Reconcile the four restoration families into separate immutable acceptance records.
 *
 * **Example** (Build final acceptance reconciliation)
 *
 * ```ts
 * import { reconcileRestorationAcceptance, RestorationVerifyOptions } from "@beep/corpus-restore"
 * import * as Effect from "effect/Effect";
 * const program = reconcileRestorationAcceptance(
 *   RestorationVerifyOptions.make({ corpusRoot: "/archive/corpus", runLabel: "restoration-1" })
 * )
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @param options - Corpus root and immutable preservation run label shared by the transformation wave.
 * @returns Four separately persisted aggregate-only PASS records.
 * @effects Delegates to `CorpusRestoreService`; the live service re-verifies P0, decodes and reconciles every transformation family, and atomically writes acceptance JSON outside the repo.
 * @category use-cases
 * @since 0.0.0
 */
export const reconcileRestorationAcceptance = Effect.fn("CorpusRestore.reconcileRestorationAcceptance")(function* (
  options: RestorationVerifyOptions
): Effect.fn.Return<ReadonlyArray<RestorationAcceptanceRecord>, CorpusCommandError, CorpusRestoreService> {
  const restore = yield* CorpusRestoreService;
  return yield* restore.reconcileRestorationAcceptance(options);
});

/**
 * Restore the selected mail slice or full estate through the public source-path libpff runner.
 *
 * **Example** (Build a full mail restoration program)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { restoreMail, RestorationMailOptions } from "@beep/corpus-restore"
 * import * as Effect from "effect/Effect";
 * const PosInt = S.Int.check(S.isGreaterThan(0))
 *
 * const program = restoreMail(RestorationMailOptions.make({
 *   corpusRoot: "/archive/corpus",
 *   expectedStoreCount: S.Natural.make(1),
 *   maxAmplificationRatio: 4,
 *   maxElapsedMillis: PosInt.make(60_000),
 *   maxTotalElapsedMillis: PosInt.make(60_000),
 *   maxTotalOutputBytes: PosInt.make(1_073_741_824),
 *   pffexportPath: "/usr/bin/pffexport",
 *   runLabel: "restoration-1",
 *   scope: "full",
 *   tikaJarPath: "/opt/tika/tika-app.jar"
 * }))
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @param options - Frozen engine paths, scope, denominator, and resource ceilings.
 * @returns Aggregate mail-store, child-byte, exception, and unapproved-terminal counts.
 * @effects Delegates to `CorpusRestoreService`; the live service verifies P0, invokes libpff serially, preserves raw attempts, repairs attachment types non-destructively, and writes terminal ledgers.
 * @category use-cases
 * @since 0.0.0
 */
export const restoreMail = Effect.fn("CorpusRestore.restoreMail")(function* (
  options: RestorationMailOptions
): Effect.fn.Return<RestorationRunSummary, CorpusCommandError, CorpusRestoreService> {
  const restore = yield* CorpusRestoreService;
  return yield* restore.restoreMail(options);
});

/**
 * Convert all distinct legacy-Word digests through a pinned sandboxed fidelity pipeline.
 *
 * **Example** (Build legacy-Word restoration)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { restoreLegacyWord, RestorationLegacyWordOptions } from "@beep/corpus-restore"
 * import * as Effect from "effect/Effect";
 * const PosInt = S.Int.check(S.isGreaterThan(0))
 *
 * const program = restoreLegacyWord(RestorationLegacyWordOptions.make({
 *   converterPath: "/usr/bin/soffice",
 *   corpusRoot: "/archive/corpus",
 *   expectedConverterVersion: "LibreOffice 26.2.5.2",
 *   expectedOccurrenceCount: S.Natural.make(1),
 *   maxElapsedMillis: PosInt.make(60_000),
 *   maxTotalElapsedMillis: PosInt.make(60_000),
 *   maxTotalOutputBytes: PosInt.make(1_073_741_824),
 *   maxVisualRmse: 0.15,
 *   runLabel: "restoration-1",
 *   tikaJarPath: "/opt/tika/tika-app.jar"
 * }))
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @param options - Pinned converter identity, source denominator, sandbox tools, and fidelity ceilings.
 * @returns Aggregate occurrence, terminal, byte, and unapproved counts.
 * @effects Delegates to `CorpusRestoreService`; the live service verifies P0, converts distinct CFB digests inside bubblewrap, compares normalized text and rendered pages, and writes terminal ledgers.
 * @category use-cases
 * @since 0.0.0
 */
export const restoreLegacyWord = Effect.fn("CorpusRestore.restoreLegacyWord")(function* (
  options: RestorationLegacyWordOptions
): Effect.fn.Return<RestorationRunSummary, CorpusCommandError, CorpusRestoreService> {
  const restore = yield* CorpusRestoreService;
  return yield* restore.restoreLegacyWord(options);
});

/**
 * Restore every preserved recycle surface through an occurrence-preserving join.
 *
 * **Example** (Build recycle restoration)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { restoreRecycle, RestorationRecycleOptions } from "@beep/corpus-restore"
 * import * as Effect from "effect/Effect";
 * const PosInt = S.Int.check(S.isGreaterThan(0))
 *
 * const program = restoreRecycle(RestorationRecycleOptions.make({
 *   corpusRoot: "/archive/corpus",
 *   expectedMissingContentCount: S.Natural.make(0),
 *   expectedSurfaceCount: S.Natural.make(1),
 *   maxTotalElapsedMillis: PosInt.make(60_000),
 *   maxTotalOutputBytes: PosInt.make(1_073_741_824),
 *   runLabel: "restoration-1"
 * }))
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @param options - Frozen preservation label and approved surface and missing-content denominators.
 * @returns Aggregate occurrence, mapping, exception, and byte counts.
 * @effects Delegates to `CorpusRestoreService`; the live service verifies P0, performs the four-class join, applies a sanitized collision-aware path policy, and writes durable mapping evidence.
 * @category use-cases
 * @since 0.0.0
 */
export const restoreRecycle = Effect.fn("CorpusRestore.restoreRecycle")(function* (
  options: RestorationRecycleOptions
): Effect.fn.Return<RestorationRunSummary, CorpusCommandError, CorpusRestoreService> {
  const restore = yield* CorpusRestoreService;
  return yield* restore.restoreRecycle(options);
});

/**
 * Independently reparse a sealed restoration ledger and verify every terminal destination.
 *
 * **Example** (Build an independent verification program)
 *
 * ```ts
 * import { verifyRestorationArchive, RestorationVerifyOptions } from "@beep/corpus-restore"
 * import * as Effect from "effect/Effect";
 * const program = verifyRestorationArchive(
 *   RestorationVerifyOptions.make({ corpusRoot: "/archive/corpus", runLabel: "restoration-1" })
 * )
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @param options - Corpus root and immutable restoration run label.
 * @returns Aggregate terminal counts and verified byte measurements.
 * @effects Delegates to `CorpusRestoreService`; the live service reads and schema-decodes the sealed ledger and streams destination bytes without modifying payloads.
 * @category use-cases
 * @since 0.0.0
 */
export const verifyRestorationArchive = Effect.fn("CorpusRestore.verifyRestorationArchive")(function* (
  options: RestorationVerifyOptions
): Effect.fn.Return<RestorationRunSummary, CorpusCommandError, CorpusRestoreService> {
  const restore = yield* CorpusRestoreService;
  return yield* restore.verifyRestorationArchive(options);
});
