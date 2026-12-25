/**
 * Service implementation for corpus curation commands.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { printLines } from "@beep/repo-cli-kit/cli/Printer";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { archiveMoveImpl } from "./internal/ArchiveMove.ts";
import { catalogCorpusImpl } from "./internal/Catalog.ts";
import { enrichCorpusImpl } from "./internal/Enrich.ts";
import { extractCorpusImpl } from "./internal/Extract.ts";
import { organizeCorpusImpl } from "./internal/Organize.ts";
import {
  approveT7PreservationImpl,
  preflightT7PreservationImpl,
  runT7PreservationImpl,
  verifyT7PreservationImpl,
} from "./internal/Preservation.ts";
import { salvageCorpusImpl, verifySalvageImpl } from "./internal/Salvage.ts";
import type { CorpusCommandError } from "@beep/corpus-restore/CorpusRestore.errors";
import type { CorpusSalvageOptions, CorpusSalvageSummary } from "@beep/corpus-restore/CorpusRestore.schemas";
import type * as Digest from "effect/crypto/Digest";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import type * as FileSystem from "effect/FileSystem";
import type * as Path from "effect/Path";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import type { CorpusArchiveMoveError, PreservationCommandError } from "./Corpus.errors.ts";
import type {
  CapacityPreflight,
  CorpusArchiveMoveOptions,
  CorpusArchiveMoveSummary,
  CorpusCatalogOptions,
  CorpusCatalogSummary,
  CorpusEnrichOptions,
  CorpusEnrichSummary,
  CorpusExtractOptions,
  CorpusExtractSummary,
  CorpusOrganizeOptions,
  CorpusOrganizeSummary,
  PreservationRunSummary,
  PreservationVerificationReport,
  T7PreservationOptions,
} from "./Corpus.schemas.ts";

/**
 * Re-export the public corpus docket parser from its internal parser module.
 *
 * **Example** (Extract docket from filename)
 *
 * ```ts
 * import { extractCorpusDocket } from "@beep/repo-cli/commands/Corpus"
 * import * as O from "effect/Option"
 *
 * const docket = extractCorpusDocket("10109WO02-US1 response.docx")
 * console.log(O.isSome(docket)) // true
 * ```
 *
 * @category parsers
 * @since 0.0.0
 */
export { extractCorpusDocket } from "./internal/Docket.ts";

import {
  AttachmentMagicSnifferLive,
  AttachmentRepairJournalLive,
  FileMetadataCensusReaderLive,
  indexMailExportTrees as indexMailExportTreesImpl,
  MailExportTreeIndexerLive,
  repairAttachmentExtensions as repairAttachmentExtensionsImpl,
  runMetadataCensus as runMetadataCensusImpl,
} from "./internal/ProvenanceIndex.ts";
import type {
  AttachmentRepairOptions,
  AttachmentRepairSummary,
  MailMessageIndexSummary,
  MetadataCensusOptions,
  MetadataCensusSummary,
  ProvenanceMessagesOptions,
} from "./internal/ProvenanceIndex.schemas.ts";

const $I = $RepoCliId.create("commands/Corpus/Corpus.service");

type CorpusCommandServiceRequirements =
  | Digest.Digest
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner;

/**
 * Service contract for corpus curation operations.
 *
 * **Example** (List service method keys)
 *
 * ```ts
 * import type { CorpusCommandServiceShape } from "@beep/repo-cli/commands/Corpus"
 *
 * const methodNames: ReadonlyArray<keyof CorpusCommandServiceShape> = ["catalogCorpus", "salvageCorpus"]
 * console.log(methodNames.length) // 2
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export interface CorpusCommandServiceShape {
  /** Approve a persisted preservation capacity measurement. @since 0.0.0 */
  readonly approveT7Preservation: (
    corpusRoot: string,
    ceilingBytes: number,
    approvedBy: string
  ) => Effect.Effect<CapacityPreflight, PreservationCommandError>;
  /**
   * Move provenance-covered source files into an archive root after validating
   * every raw digest referenced by the supplied run manifests.
   *
   * @since 0.0.0
   */
  readonly archiveMove: (
    options: CorpusArchiveMoveOptions
  ) => Effect.Effect<CorpusArchiveMoveSummary, CorpusArchiveMoveError>;

  /**
   * Build the corpus DuckDB catalog, duplicate-set report, and recycle-bin
   * name-restoration manifest from a salvaged corpus root.
   *
   * @since 0.0.0
   */
  readonly catalogCorpus: (options: CorpusCatalogOptions) => Effect.Effect<CorpusCatalogSummary, CorpusCommandError>;

  /**
   * Resolve corpus-derived patent and application numbers against USPTO.
   *
   * @since 0.0.0
   */
  readonly enrichCorpus: (options: CorpusEnrichOptions) => Effect.Effect<CorpusEnrichSummary, CorpusCommandError>;

  /**
   * Run libpff and Tika extraction over salvaged raw/ files into staging/.
   *
   * @since 0.0.0
   */
  readonly extractCorpus: (options: CorpusExtractOptions) => Effect.Effect<CorpusExtractSummary, CorpusCommandError>;
  /** Index mail export trees. @since 0.0.0 */
  readonly indexMailExportTrees: (
    options: ProvenanceMessagesOptions
  ) => Effect.Effect<ReadonlyArray<MailMessageIndexSummary>, CorpusCommandError>;

  /**
   * Build the organized/ client, docket, and email-archive taxonomy.
   *
   * @since 0.0.0
   */
  readonly organizeCorpus: (options: CorpusOrganizeOptions) => Effect.Effect<CorpusOrganizeSummary, CorpusCommandError>;

  /** Measure and persist the proposed T7 preservation scope. @since 0.0.0 */
  readonly preflightT7Preservation: (
    options: T7PreservationOptions
  ) => Effect.Effect<CapacityPreflight, PreservationCommandError>;

  /** Repair clipped attachment names. @since 0.0.0 */
  readonly repairAttachmentExtensions: (
    options: AttachmentRepairOptions
  ) => Effect.Effect<AttachmentRepairSummary, CorpusCommandError>;

  /** Census document metadata. @since 0.0.0 */
  readonly runMetadataCensus: (
    options: MetadataCensusOptions
  ) => Effect.Effect<MetadataCensusSummary, CorpusCommandError>;

  /** Run the approved T7 preservation archive operation. @since 0.0.0 */
  readonly runT7Preservation: (
    options: T7PreservationOptions
  ) => Effect.Effect<PreservationRunSummary, PreservationCommandError>;

  /**
   * Copy labeled source files into corpus raw storage and write provenance.
   *
   * @since 0.0.0
   */
  readonly salvageCorpus: (options: CorpusSalvageOptions) => Effect.Effect<CorpusSalvageSummary, CorpusCommandError>;

  /**
   * Re-hash salvaged raw/ files against the provenance manifest.
   *
   * @since 0.0.0
   */
  readonly verifySalvage: (options: CorpusSalvageOptions) => Effect.Effect<CorpusSalvageSummary, CorpusCommandError>;

  /** Reparse and independently verify the T7 destination manifest. @since 0.0.0 */
  readonly verifyT7Preservation: (
    corpusRoot: string
  ) => Effect.Effect<PreservationVerificationReport, PreservationCommandError>;
}

/**
 * Service tag for corpus curation operations.
 *
 * **Example** (Map catalog via service tag)
 *
 * ```ts
 * import { CorpusCommandService, CorpusCatalogOptions } from "@beep/repo-cli/commands/Corpus"
 * import * as Effect from "effect/Effect";
 * const program = Effect.map(CorpusCommandService, (service) =>
 *   service.catalogCorpus(CorpusCatalogOptions.make({ corpusRoot: "/data/corpus" }))
 * )
 * console.log(program.pipe !== undefined) // true
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class CorpusCommandService extends Context.Service<CorpusCommandService, CorpusCommandServiceShape>()(
  $I`CorpusCommandService`
) {}

const makeCorpusCommandService = Effect.fn("CorpusCommandService.make")(function* () {
  const runtimeContext = yield* Effect.context<CorpusCommandServiceRequirements>();

  return CorpusCommandService.of({
    indexMailExportTrees: Effect.fn("CorpusCommandService.indexMailExportTrees")(function* (options) {
      return yield* Effect.scoped(
        Effect.gen(function* () {
          const services = yield* Layer.build(MailExportTreeIndexerLive);
          return yield* indexMailExportTreesImpl(options).pipe(Effect.provide(services));
        })
      ).pipe(Effect.provide(runtimeContext));
    }),
    repairAttachmentExtensions: Effect.fn("CorpusCommandService.repairAttachmentExtensions")(function* (options) {
      return yield* Effect.scoped(
        Effect.gen(function* () {
          const services = yield* Layer.build(
            Layer.mergeAll(AttachmentMagicSnifferLive(options.fileCommand), AttachmentRepairJournalLive)
          );
          return yield* repairAttachmentExtensionsImpl(options).pipe(Effect.provide(services));
        })
      ).pipe(Effect.provide(runtimeContext));
    }),
    runMetadataCensus: Effect.fn("CorpusCommandService.runMetadataCensus")(function* (options) {
      return yield* Effect.scoped(
        Effect.gen(function* () {
          const services = yield* Layer.build(FileMetadataCensusReaderLive(options.exiftoolCommand));
          return yield* runMetadataCensusImpl(options).pipe(Effect.provide(services));
        })
      ).pipe(Effect.provide(runtimeContext));
    }),
    approveT7Preservation: Effect.fn("CorpusCommandService.approveT7Preservation")(
      (corpusRoot, ceilingBytes, approvedBy) =>
        approveT7PreservationImpl(corpusRoot, ceilingBytes, approvedBy).pipe(Effect.provide(runtimeContext))
    ),
    archiveMove: Effect.fn("CorpusCommandService.archiveMove")((options) =>
      archiveMoveImpl(options).pipe(Effect.provide(runtimeContext))
    ),
    catalogCorpus: Effect.fn("CorpusCommandService.catalogCorpus")((options) =>
      catalogCorpusImpl(options).pipe(Effect.provide(runtimeContext))
    ),
    enrichCorpus: Effect.fn("CorpusCommandService.enrichCorpus")((options) =>
      enrichCorpusImpl(options).pipe(Effect.provide(runtimeContext))
    ),
    extractCorpus: Effect.fn("CorpusCommandService.extractCorpus")((options) =>
      extractCorpusImpl(options).pipe(Effect.provide(runtimeContext))
    ),
    organizeCorpus: Effect.fn("CorpusCommandService.organizeCorpus")((options) =>
      organizeCorpusImpl(options).pipe(Effect.provide(runtimeContext))
    ),
    preflightT7Preservation: Effect.fn("CorpusCommandService.preflightT7Preservation")((options) =>
      preflightT7PreservationImpl(options).pipe(Effect.provide(runtimeContext))
    ),
    runT7Preservation: Effect.fn("CorpusCommandService.runT7Preservation")((options) =>
      runT7PreservationImpl(options).pipe(Effect.provide(runtimeContext))
    ),
    salvageCorpus: Effect.fn("CorpusCommandService.salvageCorpus")((options) =>
      salvageCorpusImpl(options).pipe(Effect.provide(runtimeContext))
    ),
    verifySalvage: Effect.fn("CorpusCommandService.verifySalvage")((options) =>
      verifySalvageImpl(options).pipe(Effect.provide(runtimeContext))
    ),
    verifyT7Preservation: Effect.fn("CorpusCommandService.verifyT7Preservation")((corpusRoot) =>
      verifyT7PreservationImpl(corpusRoot).pipe(Effect.provide(runtimeContext))
    ),
  });
});

/**
 * Live service layer for corpus curation operations.
 *
 * **Example** (Reference live corpus layer)
 *
 * ```ts
 * import { CorpusCommandServiceLive } from "@beep/repo-cli/commands/Corpus"
 *
 * const layers = { corpus: CorpusCommandServiceLive }
 * console.log(Object.keys(layers)) // ["corpus"]
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const CorpusCommandServiceLive: Layer.Layer<CorpusCommandService, never, CorpusCommandServiceRequirements> =
  Layer.effect(CorpusCommandService, makeCorpusCommandService());

/**
 * Move provenance-covered source files into an archive root.
 *
 * **Example** (Archive move with provenance)
 *
 * ```ts
 * import { archiveMoveCorpus, CorpusArchiveMoveOptions } from "@beep/repo-cli/commands/Corpus"
 * import * as Effect from "effect/Effect";
 * const options = CorpusArchiveMoveOptions.make({
 *   archiveRoot: "/tmp/archive",
 *   provenancePaths: ["/tmp/corpus/raw/run-a/provenance.jsonl"],
 *   sourcePaths: ["/tmp/source-a"]
 * })
 * const moved = archiveMoveCorpus(options).pipe(Effect.map((summary) => summary.sourcesMoved))
 * console.log(moved.pipe !== undefined) // true
 * ```
 *
 * @param options - Archive move options naming sources, archive root, and run provenance manifests.
 * @returns Summary counts for the archive move.
 * @effects Delegates to `CorpusCommandService`; the live service validates provenance coverage and raw digests before moving any selected source.
 * @category use-cases
 * @since 0.0.0
 */
export const archiveMoveCorpus = Effect.fn("Corpus.archiveMoveCorpus")(function* (
  options: CorpusArchiveMoveOptions
): Effect.fn.Return<CorpusArchiveMoveSummary, CorpusArchiveMoveError, CorpusCommandService> {
  const corpus = yield* CorpusCommandService;
  return yield* corpus.archiveMove(options);
});

/**
 * Build the corpus catalog, duplicate-set report, and restoration manifest.
 *
 * **Example** (Catalog corpus source files)
 *
 * ```ts
 * import { catalogCorpus, CorpusCatalogOptions } from "@beep/repo-cli/commands/Corpus"
 * import * as Effect from "effect/Effect";
 * const options = CorpusCatalogOptions.make({ corpusRoot: "/data/corpus" })
 * const sourceFileCount = catalogCorpus(options).pipe(Effect.map((summary) => summary.sourceFiles))
 * console.log(sourceFileCount.pipe !== undefined) // true
 * ```
 *
 * @param options - Catalog options naming the salvaged corpus root.
 * @returns Summary counts for the catalog run.
 * @effects Delegates to `CorpusCommandService`; the live service reads provenance JSONL, scans recycle-bin metadata, writes DuckDB/report artifacts, and logs a summary.
 * @category use-cases
 * @since 0.0.0
 */
export const catalogCorpus = Effect.fn("Corpus.catalogCorpus")(function* (
  options: CorpusCatalogOptions
): Effect.fn.Return<CorpusCatalogSummary, CorpusCommandError, CorpusCommandService> {
  const corpus = yield* CorpusCommandService;
  return yield* corpus.catalogCorpus(options);
});

/**
 * Run libpff and Tika extraction over salvaged raw/ files into staging/.
 *
 * **Example** (Extract corpus with Tika)
 *
 * ```ts
 * import { extractCorpus, CorpusExtractOptions } from "@beep/repo-cli/commands/Corpus"
 * import * as Effect from "effect/Effect";
 * const options = CorpusExtractOptions.make({
 *   corpusRoot: "/data/corpus",
 *   exportChildren: true,
 *   includeDuplicates: false,
 *   overwrite: false,
 *   tikaJarPath: "/opt/tika/tika-app.jar"
 * })
 * const sourceCount = extractCorpus(options).pipe(Effect.map((summary) => summary.sourceCount))
 * console.log(sourceCount.pipe !== undefined) // true
 * ```
 *
 * @param options - Extraction options naming the corpus root and Tika jar.
 * @returns Summary counts for the extraction run.
 * @effects Delegates to `CorpusCommandService`; the live service reads manifests, invokes libpff/Tika processing engines, writes staging artifacts, and logs extraction counts.
 * @category use-cases
 * @since 0.0.0
 */
export const extractCorpus = Effect.fn("Corpus.extractCorpus")(function* (
  options: CorpusExtractOptions
): Effect.fn.Return<CorpusExtractSummary, CorpusCommandError, CorpusCommandService> {
  const corpus = yield* CorpusCommandService;
  return yield* corpus.extractCorpus(options);
});

/**
 * Resolve corpus-derived patent and application numbers against USPTO.
 *
 * **Example** (Enrich corpus USPTO lookups)
 *
 * ```ts
 * import { enrichCorpus, CorpusEnrichOptions } from "@beep/repo-cli/commands/Corpus"
 * import * as Effect from "effect/Effect";
 * const options = CorpusEnrichOptions.make({ corpusRoot: "/data/corpus", maxLookups: 25 })
 * const resolvedCount = enrichCorpus(options).pipe(Effect.map((summary) => summary.resolved))
 * console.log(resolvedCount.pipe !== undefined) // true
 * ```
 *
 * @param options - Enrichment options naming the corpus root.
 * @returns Summary counts for the enrichment run.
 * @effects Delegates to `CorpusCommandService`; the live service reads organized/extracted text artifacts, calls USPTO APIs, writes enrichment manifests and DuckDB tables, and logs lookup counts.
 * @category use-cases
 * @since 0.0.0
 */
export const enrichCorpus = Effect.fn("Corpus.enrichCorpus")(function* (
  options: CorpusEnrichOptions
): Effect.fn.Return<CorpusEnrichSummary, CorpusCommandError, CorpusCommandService> {
  const corpus = yield* CorpusCommandService;
  return yield* corpus.enrichCorpus(options);
});

/**
 * Build the organized/ client, docket, and email-archive taxonomy.
 *
 * **Example** (Organize corpus docket taxonomy)
 *
 * ```ts
 * import { organizeCorpus, CorpusOrganizeOptions } from "@beep/repo-cli/commands/Corpus"
 * import * as Effect from "effect/Effect";
 * const options = CorpusOrganizeOptions.make({ corpusRoot: "/data/corpus", overwrite: false })
 * const docketFiles = organizeCorpus(options).pipe(Effect.map((summary) => summary.docketFiles))
 * console.log(docketFiles.pipe !== undefined) // true
 * ```
 *
 * @param options - Organize options naming the corpus root.
 * @returns Summary counts for the organize run.
 * @effects Delegates to `CorpusCommandService`; the live service reads catalog manifests, creates or clears organized output directories, copies or symlinks artifacts, writes manifests/tables, and logs taxonomy counts.
 * @category use-cases
 * @since 0.0.0
 */
export const organizeCorpus = Effect.fn("Corpus.organizeCorpus")(function* (
  options: CorpusOrganizeOptions
): Effect.fn.Return<CorpusOrganizeSummary, CorpusCommandError, CorpusCommandService> {
  const corpus = yield* CorpusCommandService;
  return yield* corpus.organizeCorpus(options);
});

/**
 * Copy labeled source files into corpus raw storage and write provenance.
 *
 * **Example** (Salvage labeled source files)
 *
 * ```ts
 * import { CorpusSalvageOptions, CorpusSalvageSourceSpec } from "@beep/corpus-restore"
 * import { salvageCorpus } from "@beep/repo-cli/commands/Corpus"
 * import * as Effect from "effect/Effect";
 * const options = CorpusSalvageOptions.make({
 *   corpusRoot: "/tmp/corpus",
 *   sources: [CorpusSalvageSourceSpec.make({ sourceLabel: "source-a", sourcePath: "/tmp/source-a" })]
 * })
 * const records = salvageCorpus(options).pipe(Effect.map((summary) => summary.recordsChecked))
 * console.log(records.pipe !== undefined) // true
 * ```
 *
 * @param options - Salvage options naming corpus root, optional run label, dedupe mode, and generic source labels.
 * @returns Summary counts for the salvage copy run.
 * @effects Delegates to `CorpusCommandService`; the live service hashes sources, optionally dedupes by catalog/manifests, copies bytes, and writes JSONL provenance.
 * @category use-cases
 * @since 0.0.0
 */
export const salvageCorpus = Effect.fn("Corpus.salvageCorpus")(function* (
  options: CorpusSalvageOptions
): Effect.fn.Return<CorpusSalvageSummary, CorpusCommandError, CorpusCommandService> {
  const corpus = yield* CorpusCommandService;
  return yield* corpus.salvageCorpus(options);
});

/**
 * Re-hash salvaged raw/ files against the provenance manifest.
 *
 * **Example** (Verify salvage file hashes)
 *
 * ```ts
 * import { CorpusSalvageOptions } from "@beep/corpus-restore"
 * import { verifySalvage } from "@beep/repo-cli/commands/Corpus"
 * import * as Effect from "effect/Effect";
 * const options = CorpusSalvageOptions.make({ corpusRoot: "/data/corpus", sampleStride: 10 })
 * const matchedCount = verifySalvage(options).pipe(Effect.map((summary) => summary.matched))
 * console.log(matchedCount.pipe !== undefined) // true
 * ```
 *
 * @param options - Verification options naming the corpus root.
 * @returns Summary counts for the verification run.
 * @effects Delegates to `CorpusCommandService`; the live service reads provenance records, hashes raw files, writes verification reports, and logs mismatch/missing counts.
 * @category use-cases
 * @since 0.0.0
 */
export const verifySalvage = Effect.fn("Corpus.verifySalvage")(function* (
  options: CorpusSalvageOptions
): Effect.fn.Return<CorpusSalvageSummary, CorpusCommandError, CorpusCommandService> {
  const corpus = yield* CorpusCommandService;
  return yield* corpus.verifySalvage(options);
});

/**
 * Persist a proposed T7 capacity preflight.
 *
 * **Example** (Build the preflight effect)
 *
 * ```ts
 * import { preflightT7Preservation, T7PreservationOptions } from "@beep/repo-cli/commands/Corpus"
 *
 * const effect = preflightT7Preservation(T7PreservationOptions.make({ corpusRoot: "/tmp/archive", t7Root: "/tmp/t7" }))
 * console.log(effect.pipe !== undefined) // true
 * ```
 *
 * @category use-cases
 * @since 0.0.0
 */
export const preflightT7Preservation = Effect.fn("Corpus.preflightT7Preservation")(function* (
  options: T7PreservationOptions
): Effect.fn.Return<CapacityPreflight, PreservationCommandError, CorpusCommandService> {
  return yield* (yield* CorpusCommandService).preflightT7Preservation(options);
});

/**
 * Approve a persisted T7 capacity preflight.
 *
 * **Example** (Build the approval effect)
 *
 * ```ts
 * import { approveT7Preservation } from "@beep/repo-cli/commands/Corpus"
 *
 * const effect = approveT7Preservation("/tmp/archive", 1024, "operator")
 * console.log(effect.pipe !== undefined) // true
 * ```
 *
 * @category use-cases
 * @since 0.0.0
 */
export const approveT7Preservation = Effect.fn("Corpus.approveT7Preservation")(function* (
  corpusRoot: string,
  ceilingBytes: number,
  approvedBy: string
): Effect.fn.Return<CapacityPreflight, PreservationCommandError, CorpusCommandService> {
  return yield* (yield* CorpusCommandService).approveT7Preservation(corpusRoot, ceilingBytes, approvedBy);
});

/**
 * Run the approved T7 preservation archive operation.
 *
 * **Example** (Build the archive-run effect)
 *
 * ```ts
 * import { runT7Preservation, T7PreservationOptions } from "@beep/repo-cli/commands/Corpus"
 *
 * const effect = runT7Preservation(T7PreservationOptions.make({ corpusRoot: "/tmp/archive", t7Root: "/tmp/t7" }))
 * console.log(effect.pipe !== undefined) // true
 * ```
 *
 * @category use-cases
 * @since 0.0.0
 */
export const runT7Preservation = Effect.fn("Corpus.runT7Preservation")(function* (
  options: T7PreservationOptions
): Effect.fn.Return<PreservationRunSummary, PreservationCommandError, CorpusCommandService> {
  return yield* (yield* CorpusCommandService).runT7Preservation(options);
});

/**
 * Independently reparse and verify the T7 destination manifest.
 *
 * **Example** (Build the verification effect)
 *
 * ```ts
 * import { verifyT7Preservation } from "@beep/repo-cli/commands/Corpus"
 *
 * const effect = verifyT7Preservation("/tmp/archive")
 * console.log(effect.pipe !== undefined) // true
 * ```
 *
 * @category use-cases
 * @since 0.0.0
 */
export const verifyT7Preservation = Effect.fn("Corpus.verifyT7Preservation")(function* (
  corpusRoot: string
): Effect.fn.Return<PreservationVerificationReport, PreservationCommandError, CorpusCommandService> {
  return yield* (yield* CorpusCommandService).verifyT7Preservation(corpusRoot);
});

/**
 * Print the corpus command index.
 *
 * **Example** (Print corpus command index)
 *
 * ```ts
 * import { printCorpusIndex } from "@beep/repo-cli/commands/Corpus"
 *
 * console.log(printCorpusIndex.pipe !== undefined) // true
 * ```
 *
 * @effects Writes the corpus command index to the configured console when the returned Effect is executed.
 * @category cli-commands
 * @since 0.0.0
 */
export const printCorpusIndex = printLines([
  "Corpus commands:",
  "- bun run beep corpus salvage --corpus-root /path/to/corpus --source source-a=/path/to/source --dedupe",
  "- bun run beep corpus salvage --corpus-root /path/to/corpus",
  "- bun run beep corpus archive-move --source /path/to/source --archive-root /path/to/archive --provenance /path/to/provenance.jsonl",
  "- bun run beep corpus catalog --corpus-root /path/to/corpus",
  "- bun run beep corpus extract --corpus-root /path/to/corpus --tika-jar /path/to/tika-app.jar --export-children",
  "- bun run beep corpus organize --corpus-root /path/to/corpus",
  "- bun run beep corpus enrich --corpus-root /path/to/corpus",
  "- bun run beep corpus preserve preflight --corpus-root /path/to/corpus --t7-root /path/to/t7",
  "- BEEP_OPPOLD_CORPUS_ROOT=/path/to/corpus bun run beep corpus preserve approve --ceiling-bytes 400000000000 --approved-by operator",
  "- BEEP_OPPOLD_CORPUS_ROOT=/path/to/corpus BEEP_T7_ROOT=/path/to/t7 bun run beep corpus preserve run",
  "- BEEP_OPPOLD_CORPUS_ROOT=/path/to/corpus bun run beep corpus preserve verify",
]);

/**
 * Index exported mail trees through the configured corpus service.
 *
 * **Example** (Build a mail index operation)
 *
 * ```ts
 * import { indexMailExportTrees, ProvenanceMessagesOptions } from "@beep/repo-cli/commands/Corpus"
 * import * as Effect from "effect/Effect"
 *
 * const options = ProvenanceMessagesOptions.make({ corpusRoot: "/data/corpus", trees: ["extract"] })
 * console.log(Effect.isEffect(indexMailExportTrees(options))) // true
 * ```
 *
 * @category use-cases
 * @since 0.0.0
 */
export const indexMailExportTrees = Effect.fn("Corpus.indexMailExportTrees")(function* (
  options: ProvenanceMessagesOptions
): Effect.fn.Return<ReadonlyArray<MailMessageIndexSummary>, CorpusCommandError, CorpusCommandService> {
  return yield* (yield* CorpusCommandService).indexMailExportTrees(options);
});

/**
 * Plan or apply attachment extension repairs through the configured corpus service.
 *
 * **Example** (Build a repair plan operation)
 *
 * ```ts
 * import { AttachmentRepairOptions, repairAttachmentExtensions } from "@beep/repo-cli/commands/Corpus"
 * import * as Effect from "effect/Effect"
 *
 * const options = AttachmentRepairOptions.make({ corpusRoot: "/data/corpus", mode: "plan", trees: ["extract"] })
 * console.log(Effect.isEffect(repairAttachmentExtensions(options))) // true
 * ```
 *
 * @category use-cases
 * @since 0.0.0
 */
export const repairAttachmentExtensions = Effect.fn("Corpus.repairAttachmentExtensions")(function* (
  options: AttachmentRepairOptions
): Effect.fn.Return<AttachmentRepairSummary, CorpusCommandError, CorpusCommandService> {
  return yield* (yield* CorpusCommandService).repairAttachmentExtensions(options);
});

/**
 * Census metadata in selected corpus roots through the configured corpus service.
 *
 * **Example** (Build a metadata census operation)
 *
 * ```ts
 * import { MetadataCensusOptions, runMetadataCensus } from "@beep/repo-cli/commands/Corpus"
 * import * as Effect from "effect/Effect"
 *
 * const options = MetadataCensusOptions.make({ corpusRoot: "/data/corpus", roots: ["raw"] })
 * console.log(Effect.isEffect(runMetadataCensus(options))) // true
 * ```
 *
 * @category use-cases
 * @since 0.0.0
 */
export const runMetadataCensus = Effect.fn("Corpus.runMetadataCensus")(function* (
  options: MetadataCensusOptions
): Effect.fn.Return<MetadataCensusSummary, CorpusCommandError, CorpusCommandService> {
  return yield* (yield* CorpusCommandService).runMetadataCensus(options);
});
