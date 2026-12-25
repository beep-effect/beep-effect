/**
 * Command definitions for corpus curation.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { CorpusCommandError } from "@beep/corpus-restore/CorpusRestore.errors";
import { CorpusSalvageOptions, CorpusSalvageSourceSpec } from "@beep/corpus-restore/CorpusRestore.schemas";
import { optionalProp } from "@beep/repo-cli-kit/cli/OptionRecord";
import * as O from "@beep/utils/Option";
import * as A from "effect/Array";
import * as Config from "effect/Config";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import {
  CorpusArchiveMoveOptions,
  CorpusCatalogOptions,
  CorpusEnrichOptions,
  CorpusExtractOptions,
  CorpusOrganizeOptions,
  T7PreservationOptions,
} from "./Corpus.schemas.ts";
import {
  approveT7Preservation,
  archiveMoveCorpus,
  CorpusCommandServiceLive,
  catalogCorpus,
  enrichCorpus,
  extractCorpus,
  indexMailExportTrees,
  organizeCorpus,
  preflightT7Preservation,
  printCorpusIndex,
  repairAttachmentExtensions,
  runMetadataCensus,
  runT7Preservation,
  salvageCorpus,
  verifySalvage,
  verifyT7Preservation,
} from "./Corpus.service.ts";
import {
  AttachmentRepairMode,
  AttachmentRepairOptions,
  MetadataCensusOptions,
  ProvenanceMessagesOptions,
} from "./internal/ProvenanceIndex.schemas.ts";

/** @since 0.0.0 */
const corpusRootFlag = Flag.Directory("corpus-root", { mustExist: true }).pipe(
  Flag.withFallbackConfig(Config.String("BEEP_OPPOLD_CORPUS_ROOT")),
  Flag.withDescription(
    "Salvaged corpus root containing raw/provenance.jsonl; outputs land under <corpus-root>/catalog and <corpus-root>/staging"
  )
);
/** @since 0.0.0 */
const tikaJarFlag = Flag.File("tika-jar", { mustExist: true }).pipe(
  Flag.withDescription("Apache tika-app jar used for text and metadata extraction")
);
/** @since 0.0.0 */
const pffexportFlag = Flag.String("pffexport").pipe(
  Flag.withDescription("pffexport binary used for PST archive export"),
  Flag.optional
);
/** @since 0.0.0 */
const javaFlag = Flag.String("java").pipe(
  Flag.withDescription("java binary used to run the tika-app jar"),
  Flag.optional
);
/** @since 0.0.0 */
const exportChildrenFlag = Flag.Boolean("export-children").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Export per-message child artifacts and attachments from PST archives")
);
/** @since 0.0.0 */
const includeDuplicatesFlag = Flag.Boolean("include-duplicates").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Process every manifest record instead of one representative per content digest")
);
/** @since 0.0.0 */
const sourceLabelFlag = Flag.String("source").pipe(
  Flag.withDescription("Restrict extraction to one salvage source label"),
  Flag.optional
);
/** @since 0.0.0 */
const extractOutLabelFlag = Flag.String("out-label").pipe(
  Flag.withDescription(
    "Write extraction output under staging/<out-label> instead of staging/extract; must be one directory name"
  ),
  Flag.optional
);
/** @since 0.0.0 */
const extractConcurrencyFlag = Flag.Int("concurrency").pipe(
  Flag.withDefault(4),
  Flag.withDescription("Bounded number of concurrent extraction subprocesses")
);
/** @since 0.0.0 */
const maxFilesFlag = Flag.Int("max-files").pipe(
  Flag.withDescription("Process at most this many sources (smoke runs)"),
  Flag.optional
);
/** @since 0.0.0 */
const tikaTimeoutMillisFlag = Flag.Int("tika-timeout-millis").pipe(
  Flag.withDescription("Per-source Tika extraction timeout in milliseconds (driver default when omitted)"),
  Flag.optional
);
/** @since 0.0.0 */
const extractOcrFlag = Flag.Boolean("ocr").pipe(
  Flag.withDefault(false),
  Flag.withDescription(
    "Read PDFs and images whose text is missing, failed or too thin page by page with Tesseract, recording per-page confidence under ocr/"
  )
);
/** @since 0.0.0 */
const ocrPageTimeoutMillisFlag = Flag.Int("ocr-page-timeout-millis").pipe(
  Flag.withDescription("Per-page Tesseract timeout in milliseconds (driver default when omitted)"),
  Flag.optional
);
/** @since 0.0.0 */
const tesseractFlag = Flag.String("tesseract").pipe(
  Flag.withDescription("tesseract executable used by --ocr (defaults to tesseract on PATH)"),
  Flag.optional
);
/** @since 0.0.0 */
const pdftoppmFlag = Flag.String("pdftoppm").pipe(
  Flag.withDescription("pdftoppm executable used by --ocr to render PDF pages (defaults to pdftoppm on PATH)"),
  Flag.optional
);
/** @since 0.0.0 */
const pdfinfoFlag = Flag.String("pdfinfo").pipe(
  Flag.withDescription("pdfinfo executable used by --ocr to count PDF pages (defaults to pdfinfo on PATH)"),
  Flag.optional
);
/** @since 0.0.0 */
const extractOverwriteFlag = Flag.Boolean("overwrite").pipe(
  Flag.withDefault(false),
  Flag.withDescription(
    "Discard an existing output tree and redo every source; without it a run resumes and extracts only unfinished sources"
  )
);
/** @since 0.0.0 */
const sampleStrideFlag = Flag.Int("sample-stride").pipe(
  Flag.withDescription("Verify every Nth provenance record instead of all records"),
  Flag.optional
);
/** @since 0.0.0 */
const salvageRunLabelFlag = Flag.String("run-label").pipe(
  Flag.withDescription("Write copied files and provenance under raw/<run-label>/"),
  Flag.optional
);
/** @since 0.0.0 */
const salvageDedupeFlag = Flag.Boolean("dedupe").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Hash each origin before copy and write provenance-only rows for already-known digests")
);
/** @since 0.0.0 */
const salvageSourceFlag = Flag.String("source").pipe(
  Flag.withDescription("Generic salvage source mapping in source-a=/path form; repeat for source-b, source-c, ..."),
  Flag.atMost(Number.MAX_SAFE_INTEGER)
);
/** @since 0.0.0 */
const archiveMoveSourceFlag = Flag.Path("source", { mustExist: true, pathType: "either" }).pipe(
  Flag.withDescription("Source directory or file to archive after provenance verification; repeat for each source"),
  Flag.atLeast(1)
);
/** @since 0.0.0 */
const archiveRootFlag = Flag.Directory("archive-root").pipe(
  Flag.withDescription("Archive root that will receive <source-basename> destinations")
);
/** @since 0.0.0 */
const archiveMoveProvenanceFlag = Flag.File("provenance", { mustExist: true }).pipe(
  Flag.withDescription("Run provenance.jsonl used to prove every source file before moving; repeat if needed"),
  Flag.atLeast(1)
);
/** @since 0.0.0 */
const t7RootFlag = Flag.Directory("t7-root", { mustExist: true }).pipe(
  Flag.withFallbackConfig(Config.String("BEEP_T7_ROOT")),
  Flag.withDescription("Mounted T7 root containing the salvage tree and the separate root archive object")
);
/** @since 0.0.0 */
const preservationCeilingFlag = Flag.Int("ceiling-bytes").pipe(
  Flag.withDescription("Operator-approved maximum bytes for the measured preservation scope")
);
/** @since 0.0.0 */
const preservationApproverFlag = Flag.String("approved-by").pipe(
  Flag.withDescription("Non-secret operator label approving the measured byte ceiling")
);

const parseSalvageSourceSpec = Effect.fn("CorpusCommand.parseSalvageSourceSpec")(function* (
  value: string
): Effect.fn.Return<CorpusSalvageSourceSpec, CorpusCommandError> {
  const separator = Str.indexOf("=")(value);
  if (O.isNone(separator)) {
    return yield* CorpusCommandError.make({
      message: `Salvage --source must use source-label=/path form; received "${value}".`,
    });
  }
  const sourceLabel = Str.slice(0, separator.value)(value);
  const sourcePath = Str.slice(separator.value + 1)(value);
  if (Str.isEmpty(sourceLabel) || Str.isEmpty(sourcePath)) {
    return yield* CorpusCommandError.make({
      message: `Salvage --source must include both source label and path; received "${value}".`,
    });
  }
  return CorpusSalvageSourceSpec.make({ sourceLabel, sourcePath });
});

const corpusCatalogCommand = Command.make(
  "catalog",
  {
    corpusRoot: corpusRootFlag,
  },
  Effect.fn(function* ({ corpusRoot }) {
    yield* catalogCorpus(CorpusCatalogOptions.make({ corpusRoot })).pipe(Effect.asVoid);
  })
).pipe(
  Command.withDescription(
    "Build the corpus DuckDB catalog, exact-duplicate report, and recycle-bin name-restoration manifest"
  ),
  Command.provide(CorpusCommandServiceLive)
);

const corpusExtractCommand = Command.make(
  "extract",
  {
    concurrency: extractConcurrencyFlag,
    corpusRoot: corpusRootFlag,
    exportChildren: exportChildrenFlag,
    includeDuplicates: includeDuplicatesFlag,
    java: javaFlag,
    maxFiles: maxFilesFlag,
    ocr: extractOcrFlag,
    ocrPageTimeoutMillis: ocrPageTimeoutMillisFlag,
    outLabel: extractOutLabelFlag,
    overwrite: extractOverwriteFlag,
    pdfinfo: pdfinfoFlag,
    pdftoppm: pdftoppmFlag,
    pffexport: pffexportFlag,
    source: sourceLabelFlag,
    tesseract: tesseractFlag,
    tikaJar: tikaJarFlag,
    tikaTimeoutMillis: tikaTimeoutMillisFlag,
  },
  Effect.fn(function* ({
    concurrency,
    corpusRoot,
    exportChildren,
    includeDuplicates,
    java,
    maxFiles,
    ocr,
    ocrPageTimeoutMillis,
    outLabel,
    overwrite,
    pdfinfo,
    pdftoppm,
    pffexport,
    source,
    tesseract,
    tikaJar,
    tikaTimeoutMillis,
  }) {
    yield* extractCorpus(
      CorpusExtractOptions.make({
        concurrency,
        corpusRoot,
        exportChildren,
        includeDuplicates,
        ocr,
        overwrite,
        tikaJarPath: tikaJar,
        ...optionalProp("javaPath", java),
        ...optionalProp("maxFiles", maxFiles),
        ...optionalProp("outLabel", outLabel),
        ...optionalProp("pffexportPath", pffexport),
        ...optionalProp("sourceLabel", source),
        ...optionalProp("tikaTimeoutMillis", tikaTimeoutMillis),
        ...optionalProp("ocrPageTimeoutMillis", ocrPageTimeoutMillis),
        ...optionalProp("pdfinfoPath", pdfinfo),
        ...optionalProp("pdftoppmPath", pdftoppm),
        ...optionalProp("tesseractPath", tesseract),
      })
    ).pipe(Effect.asVoid);
  })
).pipe(
  Command.withDescription(
    "Run libpff and Tika extraction over salvaged raw/ files into staging/extract, resuming an interrupted run"
  ),
  Command.provide(CorpusCommandServiceLive)
);

const clientMapFlag = Flag.File("client-map", { mustExist: true }).pipe(
  Flag.withDescription("JSON file mapping salvage source labels to client slugs"),
  Flag.optional
);
const organizeOverwriteFlag = Flag.Boolean("overwrite").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Rebuild a non-empty organized/ tree")
);

const corpusOrganizeCommand = Command.make(
  "organize",
  {
    clientMap: clientMapFlag,
    corpusRoot: corpusRootFlag,
    overwrite: organizeOverwriteFlag,
  },
  Effect.fn(function* ({ clientMap, corpusRoot, overwrite }) {
    yield* organizeCorpus(
      CorpusOrganizeOptions.make({
        corpusRoot,
        overwrite,
        ...(O.isNone(clientMap) ? {} : { clientMapPath: clientMap.value }),
      })
    ).pipe(Effect.asVoid);
  })
).pipe(
  Command.withDescription("Build the organized/ client, docket, and email-archive taxonomy from the catalog"),
  Command.provide(CorpusCommandServiceLive)
);

const maxLookupsFlag = Flag.Int("max-lookups").pipe(
  Flag.withDescription("Resolve at most this many identifier candidates against USPTO"),
  Flag.optional
);
const lookupDelayFlag = Flag.Int("lookup-delay-millis").pipe(
  Flag.withDefault(400),
  Flag.withDescription("Delay between USPTO lookups to respect rate limits")
);

const corpusEnrichCommand = Command.make(
  "enrich",
  {
    corpusRoot: corpusRootFlag,
    lookupDelayMillis: lookupDelayFlag,
    maxLookups: maxLookupsFlag,
  },
  Effect.fn(function* ({ corpusRoot, lookupDelayMillis, maxLookups }) {
    yield* enrichCorpus(
      CorpusEnrichOptions.make({
        corpusRoot,
        lookupDelayMillis,
        ...(O.isNone(maxLookups) ? {} : { maxLookups: maxLookups.value }),
      })
    ).pipe(Effect.asVoid);
  })
).pipe(
  Command.withDescription("Resolve corpus-derived patent and application numbers against the USPTO open data portal"),
  Command.provide(CorpusCommandServiceLive)
);

const corpusSalvageCommand = Command.make(
  "salvage",
  {
    corpusRoot: corpusRootFlag,
    dedupe: salvageDedupeFlag,
    runLabel: salvageRunLabelFlag,
    sampleStride: sampleStrideFlag,
    source: salvageSourceFlag,
  },
  Effect.fn(function* ({ corpusRoot, dedupe, runLabel, sampleStride, source }) {
    const sources = yield* Effect.forEach(source, parseSalvageSourceSpec, { concurrency: 1 });
    const options = CorpusSalvageOptions.make({
      corpusRoot,
      dedupe,
      ...(O.isNone(runLabel) ? {} : { runLabel: runLabel.value }),
      ...(O.isNone(sampleStride) ? {} : { sampleStride: sampleStride.value }),
      ...(A.length(sources) === 0 ? {} : { sources }),
    });
    yield* (A.length(sources) === 0 ? verifySalvage(options) : salvageCorpus(options)).pipe(Effect.asVoid);
  })
).pipe(
  Command.withDescription("Copy labeled sources into raw/ with provenance, or verify an existing raw/provenance.jsonl"),
  Command.provide(CorpusCommandServiceLive)
);

/** @since 0.0.0 */
const corpusArchiveMoveCommand = Command.make(
  "archive-move",
  {
    archiveRoot: archiveRootFlag,
    provenance: archiveMoveProvenanceFlag,
    source: archiveMoveSourceFlag,
  },
  Effect.fn(function* ({ archiveRoot, provenance, source }) {
    yield* archiveMoveCorpus(
      CorpusArchiveMoveOptions.make({
        archiveRoot,
        provenancePaths: provenance,
        sourcePaths: source,
      })
    ).pipe(Effect.asVoid);
  })
).pipe(
  Command.withDescription("Move fully provenance-covered source directories or files into an archive root"),
  Command.provide(CorpusCommandServiceLive)
);

const corpusPreservePreflightCommand = Command.make(
  "preflight",
  { corpusRoot: corpusRootFlag, t7Root: t7RootFlag },
  Effect.fn(function* ({ corpusRoot, t7Root }) {
    yield* preflightT7Preservation(T7PreservationOptions.make({ corpusRoot, t7Root })).pipe(Effect.asVoid);
  })
).pipe(
  Command.withDescription("Measure the bounded T7 preservation scope and destination free space"),
  Command.provide(CorpusCommandServiceLive)
);

const corpusPreserveApproveCommand = Command.make(
  "approve",
  {
    approvedBy: preservationApproverFlag,
    ceilingBytes: preservationCeilingFlag,
    corpusRoot: corpusRootFlag,
  },
  Effect.fn(function* ({ approvedBy, ceilingBytes, corpusRoot }) {
    yield* approveT7Preservation(corpusRoot, ceilingBytes, approvedBy).pipe(Effect.asVoid);
  })
).pipe(
  Command.withDescription("Approve the persisted preservation measurement with an explicit byte ceiling"),
  Command.provide(CorpusCommandServiceLive)
);

const corpusPreserveRunCommand = Command.make(
  "run",
  { corpusRoot: corpusRootFlag, t7Root: t7RootFlag },
  Effect.fn(function* ({ corpusRoot, t7Root }) {
    yield* runT7Preservation(T7PreservationOptions.make({ corpusRoot, t7Root })).pipe(Effect.asVoid);
  })
).pipe(
  Command.withDescription("Run the approved one-pass T7 archive operation"),
  Command.provide(CorpusCommandServiceLive)
);

const corpusPreserveVerifyCommand = Command.make(
  "verify",
  { corpusRoot: corpusRootFlag },
  Effect.fn(function* ({ corpusRoot }) {
    yield* verifyT7Preservation(corpusRoot).pipe(Effect.asVoid);
  })
).pipe(
  Command.withDescription("Freshly reparse the preservation manifest and re-hash terminal destinations"),
  Command.provide(CorpusCommandServiceLive)
);

const corpusPreserveCommand = Command.make("preserve", {}, () => printCorpusIndex).pipe(
  Command.withDescription("T7 restoration-bar-v2 preservation commands"),
  Command.withSubcommands([
    corpusPreserveApproveCommand,
    corpusPreservePreflightCommand,
    corpusPreserveRunCommand,
    corpusPreserveVerifyCommand,
  ])
);

const provenanceOutputFlag = Flag.String("out-dir").pipe(
  Flag.withDescription("Output directory; defaults to staging/provenance under the corpus root"),
  Flag.optional
);
const provenanceTreesFlag = Flag.String("tree").pipe(
  Flag.withDescription("Staging tree label; repeat to scan multiple trees"),
  Flag.atLeast(0)
);
const provenanceMessagesCommand = Command.make(
  "messages",
  { corpusRoot: corpusRootFlag, trees: provenanceTreesFlag, outputDir: provenanceOutputFlag },
  Effect.fn(function* ({ corpusRoot, trees, outputDir }) {
    yield* indexMailExportTrees(
      ProvenanceMessagesOptions.make({
        corpusRoot,
        trees,
        ...O.getSomesStruct({ outputDir: outputDir }),
      })
    );
  })
).pipe(Command.provide(CorpusCommandServiceLive));
const provenanceAttachmentsCommand = Command.make(
  "attachments",
  {
    corpusRoot: corpusRootFlag,
    trees: provenanceTreesFlag,
    outputDir: provenanceOutputFlag,
    mode: Flag.Literals("mode", AttachmentRepairMode.literals).pipe(
      Flag.withDefault("plan"),
      Flag.withDescription("plan writes proposals only; apply renames and journals; undo reverts a journal")
    ),
    journal: Flag.String("journal").pipe(
      Flag.withDescription(
        "Rename journal to revert (undo) or to append to (apply); defaults under the output directory"
      ),
      Flag.optional
    ),
    fileCommand: Flag.String("file-command").pipe(
      Flag.withDefault("file"),
      Flag.withDescription("file(1) binary used for byte-signature sniffing")
    ),
  },
  Effect.fn(function* ({ corpusRoot, trees, outputDir, mode, journal, fileCommand }) {
    yield* repairAttachmentExtensions(
      AttachmentRepairOptions.make({
        corpusRoot,
        trees,
        mode,
        fileCommand,
        ...O.getSomesStruct({ outputDir: outputDir }),
        ...O.getSomesStruct({ journalPath: journal }),
      })
    );
  })
).pipe(Command.provide(CorpusCommandServiceLive));
const provenanceMetadataCommand = Command.make(
  "metadata",
  {
    corpusRoot: corpusRootFlag,
    roots: Flag.String("root").pipe(
      Flag.withDescription("Corpus-relative root; repeat to scan multiple roots"),
      Flag.atLeast(0)
    ),
    outputDir: provenanceOutputFlag,
    batchSize: Flag.Int("batch-size").pipe(
      Flag.withDefault(500),
      Flag.withDescription("Files per exiftool invocation")
    ),
    concurrency: Flag.Int("concurrency").pipe(Flag.withDefault(4), Flag.withDescription("Concurrent exiftool batches")),
    exiftoolCommand: Flag.String("exiftool-command").pipe(
      Flag.withDefault("exiftool"),
      Flag.withDescription("exiftool binary used for the metadata census")
    ),
  },
  Effect.fn(function* ({ outputDir, ...options }) {
    const decoded = yield* S.decodeEffect(MetadataCensusOptions)({
      ...options,
      ...O.getSomesStruct({ outputDir: outputDir }),
    }).pipe(CorpusCommandError.mapError("Invalid metadata census options."));
    yield* runMetadataCensus(decoded);
  })
).pipe(Command.provide(CorpusCommandServiceLive));
const provenanceCommand = Command.make("provenance", {}, () => printCorpusIndex).pipe(
  Command.withSubcommands([provenanceMessagesCommand, provenanceAttachmentsCommand, provenanceMetadataCommand])
);

/**
 * Corpus curation command group.
 *
 * **Example** (Register corpus command group)
 *
 * ```ts
 * import { corpusCommand } from "@beep/repo-cli/commands/Corpus"
 *
 * const commandGroups = { corpus: corpusCommand }
 * console.log(Object.keys(commandGroups)) // ["corpus"]
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const corpusCommand = Command.make("corpus", {}, () => printCorpusIndex).pipe(
  Command.withDescription("Corpus salvage and curation commands"),
  Command.withSubcommands([
    provenanceCommand,
    corpusArchiveMoveCommand,
    corpusCatalogCommand,
    corpusEnrichCommand,
    corpusExtractCommand,
    corpusOrganizeCommand,
    corpusPreserveCommand,
    corpusSalvageCommand,
  ])
);
