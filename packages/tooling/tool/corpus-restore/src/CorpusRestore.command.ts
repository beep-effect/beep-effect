/**
 * Command definitions of the corpus restore CLI.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as O from "@beep/utils/Option";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";
import { CorpusCommandError } from "./CorpusRestore.errors.ts";
import { corpusRootFlag, javaFlag, pffexportFlag, tikaJarFlag } from "./CorpusRestore.flags.ts";
import { corpusRestoreLaunchCommand } from "./CorpusRestore.launcher.ts";
import {
  RestorationLegacyWordOptions,
  RestorationMailOptions,
  RestorationPreserveOptions,
  RestorationRecycleOptions,
  RestorationVerifyOptions,
} from "./CorpusRestore.schemas.ts";
import {
  CorpusRestoreServiceLive,
  preserveRestorationArchive,
  reconcileRestorationAcceptance,
  restoreLegacyWord,
  restoreMail,
  restoreRecycle,
  verifyRestorationArchive,
} from "./CorpusRestore.service.ts";

const decodeRestorationLegacyWordOptions = S.decodeEffect(RestorationLegacyWordOptions);
const decodeRestorationMailOptions = S.decodeEffect(RestorationMailOptions);
const decodeRestorationPreserveOptions = S.decodeEffect(RestorationPreserveOptions);
const decodeRestorationRecycleOptions = S.decodeEffect(RestorationRecycleOptions);
const decodeRestorationVerifyOptions = S.decodeEffect(RestorationVerifyOptions);

const restorationSourceRootFlag = Flag.Directory("source-root", { mustExist: true }).pipe(
  Flag.withDescription("Current source tree to preserve without transformation")
);
const restorationRootArchiveFlag = Flag.File("root-archive", { mustExist: true }).pipe(
  Flag.withDescription("Separately addressable verbatim root archive object")
);
const restorationCollectorManifestFlag = Flag.File("collector-manifest", { mustExist: true }).pipe(
  Flag.withDescription("Inherited collector JSONL ledger reconciled row by row before preservation")
);
const restorationAbsentTreeFlag = Flag.String("absent-recycle-tree").pipe(
  Flag.withDescription("Recorded absent recycle-tree path that must remain absent during opening reconciliation")
);
const restorationCapacityCeilingFlag = Flag.Int("capacity-ceiling-bytes").pipe(
  Flag.withDescription("Operator-approved maximum preserved payload bytes; required and checked before payload writes")
);
const restorationMinimumFreeFlag = Flag.Int("minimum-free-after-bytes").pipe(
  Flag.withDescription("Operator-approved free-space floor retained after the full required payload")
);
const restorationCollectorRowsFlag = Flag.Int("expected-collector-rows").pipe(
  Flag.withDefault(28_508),
  Flag.withDescription("Frozen inherited collector row denominator")
);
const restorationCollectorPresentRowsFlag = Flag.Int("expected-collector-present-rows").pipe(
  Flag.withDefault(21_489),
  Flag.withDescription(
    "Frozen inherited collector successful-row count whose destination is still present on the source"
  )
);
const restorationOperatorDeletedFlag = Flag.Int("expected-operator-deleted-destinations").pipe(
  Flag.withDefault(0),
  Flag.withDescription(
    "Collector destinations the operator deliberately removed from the source after the approved preflight (optional fifth inherited-loss class)"
  )
);
const restorationMissingRecycleFlag = Flag.Int("expected-missing-recycle-payloads").pipe(
  Flag.withDefault(13),
  Flag.withDescription("Ratified missing recycle-payload opening balance")
);
const restorationMutatedDestinationFlag = Flag.Int("expected-mutated-destinations").pipe(
  Flag.withDefault(1_021),
  Flag.withDescription("Ratified post-staging destination-mutation denominator")
);
const restorationRootArchiveBytesFlag = Flag.Int("expected-root-archive-bytes").pipe(
  Flag.withDefault(147_731_138_560),
  Flag.withDescription("Frozen byte denominator for the separately preserved root archive")
);
const restorationSourceDirectoriesFlag = Flag.Int("expected-source-directories").pipe(
  Flag.withDefault(755),
  Flag.withDescription("Frozen current-source directory denominator")
);
const restorationSourceFilesFlag = Flag.Int("expected-source-files").pipe(
  Flag.withDefault(12_156),
  Flag.withDescription("Frozen current-source file denominator")
);
const restorationSourceTreeBytesFlag = Flag.Int("expected-source-tree-bytes").pipe(
  Flag.withDefault(207_772_579_526),
  Flag.withDescription("Frozen current-source file-byte denominator")
);
const restorationChunkSizeFlag = Flag.Int("chunk-size-bytes").pipe(
  Flag.withDefault(8 * 1024 * 1024),
  Flag.withDescription("Bounded streaming copy and hashing chunk size")
);
const restorationRunLabelFlag = Flag.String("run-label").pipe(
  Flag.withDefault("t7-salvage-2026-08-10"),
  Flag.withDescription("Immutable destination label under corpus raw storage")
);
const restorationPreservationLabelFlag = Flag.String("preservation-label").pipe(
  Flag.optional,
  Flag.withDescription("Sealed preservation archive label; defaults to --run-label")
);
const restorationOccurrenceFlag = Flag.String("occurrence").pipe(
  Flag.optional,
  Flag.withDescription("One member objectId from --membership-file, not its content sha256; slice scope only")
);
const restorationMembershipFileFlag = Flag.String("membership-file").pipe(
  Flag.optional,
  Flag.withDescription("Committed bounded-wave membership JSON required with --occurrence")
);
const restorationCrashPointFlag = Flag.ChoiceWithValue("crash-point", [
  ["none", "none"],
  ["after-payload-sync", "after-payload-sync"],
  ["after-rename", "after-rename"],
  ["before-pass", "before-pass"],
]).pipe(Flag.withDefault("none"), Flag.withDescription("Synthetic interruption boundary for recovery proofs"));
const restorationMailScopeFlag = Flag.ChoiceWithValue("scope", [
  ["slice", "slice"],
  ["full", "full"],
]).pipe(Flag.withDefault("slice"), Flag.withDescription("One metadata-selected PST or the complete mail estate"));
const restorationExpectedStoresFlag = Flag.Int("expected-stores").pipe(
  Flag.withDescription("Frozen terminal mail-store denominator for the selected scope")
);
const restorationMaxAmplificationFlag = Flag.Finite("max-amplification-ratio").pipe(
  Flag.withDescription("Approved maximum output-bytes to input-bytes ratio for each PST attempt")
);
const restorationMaxElapsedFlag = Flag.Int("max-elapsed-millis").pipe(
  Flag.withDescription("Approved maximum elapsed milliseconds for each individual transformation attempt")
);
const restorationMaxTotalOutputFlag = Flag.Int("max-total-output-bytes").pipe(
  Flag.withDescription("Approved cumulative retained-output byte ceiling for the selected restoration family")
);
const restorationMaxTotalElapsedFlag = Flag.Int("max-total-elapsed-millis").pipe(
  Flag.withDescription("Approved cumulative elapsed-time ceiling for the selected restoration family")
);
const restorationExpectedRecycleSurfacesFlag = Flag.Int("expected-surfaces").pipe(
  Flag.withDefault(3),
  Flag.withDescription("Frozen recycle-surface denominator")
);
const restorationConverterFlag = Flag.String("converter").pipe(
  Flag.withDescription("Absolute pinned LibreOffice converter path")
);
const restorationExpectedConverterVersionFlag = Flag.String("expected-converter-version").pipe(
  Flag.withDescription("Exact approved output of the pinned converter --version probe")
);
const restorationExpectedLegacyWordOccurrencesFlag = Flag.Int("expected-occurrences").pipe(
  Flag.withDefault(564),
  Flag.withDescription("Frozen legacy .doc occurrence denominator before distinct-digest grouping")
);
const restorationMaxVisualRmseFlag = Flag.Finite("max-visual-rmse").pipe(
  Flag.withDescription("Approved maximum normalized rendered-page RMSE")
);
const restorationBwrapFlag = Flag.String("bwrap").pipe(
  Flag.withDefault("bwrap"),
  Flag.withDescription("bubblewrap binary used to isolate transformation subprocesses")
);
const restorationCompareFlag = Flag.String("compare").pipe(
  Flag.withDefault("compare"),
  Flag.withDescription("ImageMagick compare binary used for rendered-page fidelity measurements")
);
const restorationPdfinfoFlag = Flag.String("pdfinfo").pipe(
  Flag.withDefault("pdfinfo"),
  Flag.withDescription("Poppler pdfinfo binary used to count converted PDF pages")
);
const restorationPdftoppmFlag = Flag.String("pdftoppm").pipe(
  Flag.withDefault("pdftoppm"),
  Flag.withDescription("Poppler pdftoppm binary used to render fidelity-check pages")
);

const restorePreserveCommand = Command.make(
  "restore-preserve",
  {
    absentRecycleTree: restorationAbsentTreeFlag,
    capacityCeilingBytes: restorationCapacityCeilingFlag,
    chunkSizeBytes: restorationChunkSizeFlag,
    collectorManifest: restorationCollectorManifestFlag,
    corpusRoot: corpusRootFlag,
    crashPoint: restorationCrashPointFlag,
    expectedCollectorPresentRows: restorationCollectorPresentRowsFlag,
    expectedCollectorRows: restorationCollectorRowsFlag,
    expectedMissingRecyclePayloads: restorationMissingRecycleFlag,
    expectedMutatedDestinations: restorationMutatedDestinationFlag,
    expectedOperatorDeletedDestinations: restorationOperatorDeletedFlag,
    expectedRootArchiveBytes: restorationRootArchiveBytesFlag,
    expectedSourceDirectories: restorationSourceDirectoriesFlag,
    expectedSourceFiles: restorationSourceFilesFlag,
    expectedSourceTreeBytes: restorationSourceTreeBytesFlag,
    minimumFreeAfterBytes: restorationMinimumFreeFlag,
    rootArchive: restorationRootArchiveFlag,
    runLabel: restorationRunLabelFlag,
    sourceRoot: restorationSourceRootFlag,
  },
  Effect.fn(function* ({
    absentRecycleTree,
    capacityCeilingBytes,
    chunkSizeBytes,
    collectorManifest,
    corpusRoot,
    crashPoint,
    expectedCollectorPresentRows,
    expectedCollectorRows,
    expectedMissingRecyclePayloads,
    expectedMutatedDestinations,
    expectedOperatorDeletedDestinations,
    expectedRootArchiveBytes,
    expectedSourceDirectories,
    expectedSourceFiles,
    expectedSourceTreeBytes,
    minimumFreeAfterBytes,
    rootArchive,
    runLabel,
    sourceRoot,
  }) {
    const options = yield* decodeRestorationPreserveOptions({
      absentRecycleTreePath: absentRecycleTree,
      capacityCeilingBytes,
      chunkSizeBytes,
      corpusRoot,
      crashPoint,
      expectedCollectorPresentSuccessfulRowCount: expectedCollectorPresentRows,
      expectedCollectorRowCount: expectedCollectorRows,
      expectedMissingRecyclePayloadCount: expectedMissingRecyclePayloads,
      expectedMutatedDestinationCount: expectedMutatedDestinations,
      expectedOperatorDeletedDestinationCount: expectedOperatorDeletedDestinations,
      expectedRootArchiveBytes,
      expectedSourceDirectoryCount: expectedSourceDirectories,
      expectedSourceFileCount: expectedSourceFiles,
      expectedSourceTreeBytes,
      minimumFreeAfterBytes,
      rootArchivePath: rootArchive,
      runLabel,
      sourceManifestPath: collectorManifest,
      sourceRoot,
    }).pipe(CorpusCommandError.mapError("Invalid restoration preservation options."));
    yield* preserveRestorationArchive(options).pipe(Effect.asVoid);
  })
).pipe(
  Command.withDescription("Preserve the ratified corpus state through the bounded bar-v2 archive boundary"),
  Command.provide(CorpusRestoreServiceLive)
);

const restoreVerifyCommand = Command.make(
  "restore-verify",
  {
    corpusRoot: corpusRootFlag,
    runLabel: restorationRunLabelFlag,
  },
  Effect.fn(function* ({ corpusRoot, runLabel }) {
    const options = yield* decodeRestorationVerifyOptions({ corpusRoot, runLabel }).pipe(
      CorpusCommandError.mapError("Invalid restoration verification options.")
    );
    yield* verifyRestorationArchive(options).pipe(Effect.asVoid);
  })
).pipe(
  Command.withDescription("Fresh-process verification of every terminal restoration archive object"),
  Command.provide(CorpusRestoreServiceLive)
);

const restoreAcceptCommand = Command.make(
  "restore-accept",
  {
    corpusRoot: corpusRootFlag,
    runLabel: restorationRunLabelFlag,
  },
  Effect.fn(function* ({ corpusRoot, runLabel }) {
    const options = yield* decodeRestorationVerifyOptions({ corpusRoot, runLabel }).pipe(
      CorpusCommandError.mapError("Invalid restoration acceptance options.")
    );
    yield* reconcileRestorationAcceptance(options).pipe(Effect.asVoid);
  })
).pipe(
  Command.withDescription("Reconcile four separate aggregate-only restoration acceptance records"),
  Command.provide(CorpusRestoreServiceLive)
);

const restoreMailCommand = Command.make(
  "restore-mail",
  {
    bwrap: restorationBwrapFlag,
    corpusRoot: corpusRootFlag,
    expectedStores: restorationExpectedStoresFlag,
    java: javaFlag,
    maxAmplificationRatio: restorationMaxAmplificationFlag,
    maxElapsedMillis: restorationMaxElapsedFlag,
    maxTotalElapsedMillis: restorationMaxTotalElapsedFlag,
    maxTotalOutputBytes: restorationMaxTotalOutputFlag,
    occurrence: restorationOccurrenceFlag,
    membershipFile: restorationMembershipFileFlag,
    pffexport: pffexportFlag,
    preservationLabel: restorationPreservationLabelFlag,
    runLabel: restorationRunLabelFlag.pipe(Flag.withDescription("Immutable transformation output and ledger label")),
    scope: restorationMailScopeFlag,
    tikaJar: tikaJarFlag,
  },
  Effect.fn(function* ({
    bwrap,
    corpusRoot,
    expectedStores,
    java,
    maxAmplificationRatio,
    maxElapsedMillis,
    maxTotalElapsedMillis,
    maxTotalOutputBytes,
    occurrence,
    membershipFile,
    pffexport,
    preservationLabel,
    runLabel,
    scope,
    tikaJar,
  }) {
    const options = yield* decodeRestorationMailOptions({
      bwrapPath: bwrap,
      corpusRoot,
      expectedStoreCount: expectedStores,
      javaPath: O.getOrElse(java, () => "java"),
      maxAmplificationRatio,
      maxElapsedMillis,
      maxTotalElapsedMillis,
      maxTotalOutputBytes,
      ...O.getSomesStruct({ occurrence, membershipFile }),
      pffexportPath: O.getOrElse(pffexport, () => "pffexport"),
      preservationLabel: O.getOrElse(preservationLabel, () => runLabel),
      runLabel,
      scope,
      tikaJarPath: tikaJar,
    }).pipe(CorpusCommandError.mapError("Invalid restoration mail options."));
    yield* restoreMail(options).pipe(Effect.asVoid);
  })
).pipe(
  Command.withDescription("Restore one metadata-selected PST or the complete mail estate at concurrency one"),
  Command.provide(CorpusRestoreServiceLive)
);

const restoreRecycleCommand = Command.make(
  "restore-recycle",
  {
    corpusRoot: corpusRootFlag,
    expectedMissingContent: restorationMissingRecycleFlag,
    expectedSurfaces: restorationExpectedRecycleSurfacesFlag,
    maxTotalElapsedMillis: restorationMaxTotalElapsedFlag,
    maxTotalOutputBytes: restorationMaxTotalOutputFlag,
    runLabel: restorationRunLabelFlag,
  },
  Effect.fn(function* ({
    corpusRoot,
    expectedMissingContent,
    expectedSurfaces,
    maxTotalElapsedMillis,
    maxTotalOutputBytes,
    runLabel,
  }) {
    const options = yield* decodeRestorationRecycleOptions({
      corpusRoot,
      expectedMissingContentCount: expectedMissingContent,
      expectedSurfaceCount: expectedSurfaces,
      maxTotalElapsedMillis,
      maxTotalOutputBytes,
      runLabel,
    }).pipe(CorpusCommandError.mapError("Invalid restoration recycle options."));
    yield* restoreRecycle(options).pipe(Effect.asVoid);
  })
).pipe(
  Command.withDescription("Restore all recycle surfaces through a four-class occurrence join"),
  Command.provide(CorpusRestoreServiceLive)
);

const restoreLegacyWordCommand = Command.make(
  "restore-legacy-word",
  {
    bwrap: restorationBwrapFlag,
    compare: restorationCompareFlag,
    converter: restorationConverterFlag,
    corpusRoot: corpusRootFlag,
    expectedConverterVersion: restorationExpectedConverterVersionFlag,
    expectedOccurrences: restorationExpectedLegacyWordOccurrencesFlag,
    java: javaFlag,
    maxElapsedMillis: restorationMaxElapsedFlag,
    maxTotalElapsedMillis: restorationMaxTotalElapsedFlag,
    maxTotalOutputBytes: restorationMaxTotalOutputFlag,
    maxVisualRmse: restorationMaxVisualRmseFlag,
    pdfinfo: restorationPdfinfoFlag,
    pdftoppm: restorationPdftoppmFlag,
    runLabel: restorationRunLabelFlag,
    tikaJar: tikaJarFlag,
  },
  Effect.fn(function* ({
    bwrap,
    compare,
    converter,
    corpusRoot,
    expectedConverterVersion,
    expectedOccurrences,
    java,
    maxElapsedMillis,
    maxTotalElapsedMillis,
    maxTotalOutputBytes,
    maxVisualRmse,
    pdfinfo,
    pdftoppm,
    runLabel,
    tikaJar,
  }) {
    const options = yield* decodeRestorationLegacyWordOptions({
      bwrapPath: bwrap,
      comparePath: compare,
      converterPath: converter,
      corpusRoot,
      expectedConverterVersion,
      expectedOccurrenceCount: expectedOccurrences,
      javaPath: O.getOrElse(java, () => "java"),
      maxElapsedMillis,
      maxTotalElapsedMillis,
      maxTotalOutputBytes,
      maxVisualRmse,
      pdfinfoPath: pdfinfo,
      pdftoppmPath: pdftoppm,
      runLabel,
      tikaJarPath: tikaJar,
    }).pipe(CorpusCommandError.mapError("Invalid restoration legacy-Word options."));
    yield* restoreLegacyWord(options).pipe(Effect.asVoid);
  })
).pipe(
  Command.withDescription("Convert every distinct legacy .doc digest inside a pinned fidelity sandbox"),
  Command.provide(CorpusRestoreServiceLive)
);

/**
 * Root command of the corpus restore CLI.
 *
 * **Example** (List the restore subcommands)
 *
 * ```ts
 * import { corpusRestoreCommand } from "@beep/corpus-restore"
 *
 * const names = corpusRestoreCommand.subcommands.flatMap(({ commands }) => commands.map(({ name }) => name))
 * console.log(names.length) // 7
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const corpusRestoreCommand = Command.make("corpus-restore").pipe(
  Command.withDescription("Preserve, verify and restore a salvaged corpus from its sealed ledgers"),
  Command.withSubcommands([
    restorePreserveCommand,
    restoreAcceptCommand,
    corpusRestoreLaunchCommand,
    restoreLegacyWordCommand,
    restoreMailCommand,
    restoreRecycleCommand,
    restoreVerifyCommand,
  ])
);
