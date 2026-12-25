/**
 * Launcher of a frozen mail recovery run.
 *
 * **Details**
 *
 * A launch manifest freezes one run: its source commit, this launcher, its
 * membership file, its engines and its limits. The launcher refuses to start
 * `restore-mail` unless all of them still match. The manifest holds the
 * SHA-256 of this file, so every rule of the launch is in this file.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $CorpusRestoreId } from "@beep/identity/packages";
import { failWithPrintedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import { JsonStringCodec } from "@beep/repo-cli-kit/schema/JsonCodec";
import { LiteralKit, Sha256Hex } from "@beep/schema";
import * as O from "@beep/utils/Option";
import * as A from "effect/Array";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { constant, constFalse, pipe } from "effect/Function";
import * as N from "effect/Number";
import * as Path from "effect/Path";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Result from "effect/Result";
import * as Runtime from "effect/Runtime";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import { CorpusCommandError } from "./CorpusRestore.errors.ts";
import { MailOccurrenceMembership } from "./internal/Restoration.schemas.ts";
import { hashRestorationFileStreaming } from "./internal/Restoration.ts";
import type { CliReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";

const $I = $CorpusRestoreId.create("CorpusRestore.launcher");

const LAUNCHER_FILE_NAME = "CorpusRestore.launcher.ts";
const FROZEN_SOURCE_PATHS = ["packages/tooling/tool/corpus-restore", "packages/drivers/libpff"];
const RESTORE_ENTRY_PATH = "packages/tooling/tool/corpus-restore/src/bin.ts";
const ATTEMPT_FILE_PREFIX = "p2-recovery-2026-10-14";
const HASH_CHUNK_BYTES = 8 * 1024 * 1024;

const RecoveryOrdinal = LiteralKit(["7", "8", "9"]).pipe(
  $I.annoteSchema("RecoveryOrdinal", {
    description: "Position in the membership file of an occurrence that may still get its one recovery attempt.",
  })
);
const isRecoveryOrdinal = S.is(RecoveryOrdinal);

const CommitSha = S.String.check(
  S.isPattern(
    /^[0-9a-f]{40}$/u,
    $I.annote("LaunchCommitShaCheck", {
      title: "Launch Commit Sha",
      description: "A frozen commit is named by its full lowercase hash, never by a branch or an option.",
      message: "Expected a full 40-character lowercase commit SHA.",
    })
  )
).pipe(
  $I.annoteSchema("LaunchCommitSha", {
    description: "Full lowercase hash of a commit named by a launch manifest.",
  })
);

const LaunchCeilings = S.Struct({
  maxAmplificationRatio: S.tag(4),
  maxElapsedMillis: S.tag(22_320_000),
  maxTotalElapsedMillis: S.tag(43_200_000),
  maxTotalOutputBytes: S.tag(2_147_483_648),
}).pipe(
  $I.annoteSchema("LaunchCeilings", {
    description: "The approved output and time limits of one recovery run. No other value is accepted.",
  })
);

const EnginePath = S.String.check(
  S.isStartingWith(
    "/",
    $I.annote("LaunchEnginePathCheck", {
      title: "Launch Engine Path",
      description: "The probes and restore-mail start in different folders, so an engine path never depends on one.",
      message: "Expected an absolute path.",
    })
  )
).pipe(
  $I.annoteSchema("LaunchEnginePath", {
    description: "Absolute path of an engine that a launch manifest names.",
  })
);

const LaunchEngines = S.Struct({
  pffexportPath: EnginePath,
  pffexportVersion: S.NonEmptyString,
  bwrapPath: EnginePath,
  bwrapVersion: S.NonEmptyString,
  javaPath: EnginePath,
  javaRealPath: EnginePath,
  javaVersion: S.NonEmptyString,
  tikaJar: S.NonEmptyString,
  tikaJarSha256: Sha256Hex,
}).pipe(
  $I.annoteSchema("LaunchEngines", {
    description: "Paths, version lines and digests of the engines measured when the run was frozen.",
  })
);

/**
 * **Example** (Refuse an empty manifest)
 *
 * ```ts
 * import { MailRecoveryRunManifest } from "@beep/corpus-restore"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(MailRecoveryRunManifest)({})) // false
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class MailRecoveryRunManifest extends S.Opaque<MailRecoveryRunManifest, { readonly brand: unique symbol }>()(
  S.Struct({
    schema: S.tag("p2-mail-recovery-family-run-manifest/v1"),
    createdAt: S.NonEmptyString,
    waveOrdinal: S.Int,
    runLabel: MailOccurrenceMembership.fields.preservationLabel,
    preservationLabel: MailOccurrenceMembership.fields.preservationLabel,
    scope: S.tag("slice"),
    expectedStores: S.tag(1),
    objectId: Sha256Hex,
    sourceSha256: Sha256Hex,
    inputBytes: S.Natural,
    codeHead: CommitSha,
    launchScriptSha256: Sha256Hex,
    membershipSha256: Sha256Hex,
    ceilings: LaunchCeilings,
    freeSpaceFloorBytes: S.tag(100_000_000_000),
    engines: LaunchEngines,
    policySha256: S.NullOr(Sha256Hex),
    recoveryAttemptLimit: S.tag(1),
    mergedEngineCommit: CommitSha,
  }).pipe(
    $I.annoteSchema("MailRecoveryRunManifest", {
      description: "Freeze record of one mail recovery run, committed before the run starts.",
    })
  )
) {}

const manifestJson = JsonStringCodec(MailRecoveryRunManifest);
const membershipJson = JsonStringCodec(MailOccurrenceMembership);

/**
 * **Example** (Test a refusal reason)
 *
 * ```ts
 * import { CorpusRestoreLaunchRefusalReason } from "@beep/corpus-restore"
 *
 * console.log(CorpusRestoreLaunchRefusalReason.is.source("source")) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const CorpusRestoreLaunchRefusalReason = LiteralKit([
  "ordinal",
  "manifest",
  "already-started",
  "run-folder",
  "free-space",
  "source",
  "launcher",
  "membership",
  "pffexport-version",
  "bwrap-version",
  "java-version",
  "java-path",
  "tika-jar",
  "occurrence",
]).pipe(
  $I.annoteSchema("CorpusRestoreLaunchRefusalReason", {
    description: "The launch check that failed, in the order the checks run.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type CorpusRestoreLaunchRefusalReason = typeof CorpusRestoreLaunchRefusalReason.Type;

const refusals: Readonly<
  Record<CorpusRestoreLaunchRefusalReason, { readonly exitCode: number; readonly message: string }>
> = {
  ordinal: { exitCode: 64, message: "The ordinal must be 7, 8 or 9." },
  manifest: { exitCode: 64, message: "The launch manifest is unreadable, malformed or names another ordinal." },
  "already-started": {
    exitCode: 65,
    message: "This ordinal already has a started, result or log file. It gets one attempt.",
  },
  "run-folder": { exitCode: 66, message: "The corpus already has a run folder for this run label." },
  "free-space": { exitCode: 70, message: "The corpus disk has less free space than the manifest's floor." },
  source: { exitCode: 71, message: "The restore code of this checkout differs from the manifest's codeHead." },
  launcher: { exitCode: 72, message: "The launcher differs from the manifest's launchScriptSha256." },
  membership: { exitCode: 73, message: "The membership file differs from the manifest's membershipSha256." },
  "pffexport-version": { exitCode: 74, message: "The pffexport version differs from the manifest." },
  "bwrap-version": { exitCode: 74, message: "The bwrap version differs from the manifest." },
  "java-version": { exitCode: 74, message: "The Java version differs from the manifest." },
  "java-path": { exitCode: 74, message: "The real path of Java differs from the manifest." },
  "tika-jar": { exitCode: 74, message: "The Tika jar differs from the manifest's tikaJarSha256." },
  occurrence: {
    exitCode: 75,
    message: "The manifest's objectId is not this ordinal's member of the membership file.",
  },
};

/**
 * **Example** (Read the exit code of a refusal)
 *
 * ```ts
 * import { CorpusRestoreLaunchRefusal } from "@beep/corpus-restore"
 * import * as Runtime from "effect/Runtime"
 *
 * const refusal = CorpusRestoreLaunchRefusal.make({ reason: "source", exitCode: 71, message: "Changed code." })
 * console.log(Runtime.getErrorExitCode(refusal)) // 71
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class CorpusRestoreLaunchRefusal extends S.TaggedError<
  CorpusRestoreLaunchRefusal,
  { readonly brand: unique symbol }
>($I`CorpusRestoreLaunchRefusal`)(
  "CorpusRestoreLaunchRefusal",
  {
    reason: CorpusRestoreLaunchRefusalReason,
    exitCode: S.Int,
    message: S.String,
  },
  $I.annoteError<CorpusRestoreLaunchRefusal>("CorpusRestoreLaunchRefusal", {
    description: "A launch check failed, so no restore run was started.",
  })
) {
  /** Exit code of the process when this refusal ends it. */
  override readonly [Runtime.errorExitCode] = this.exitCode;
}

/**
 * **Example** (Name the inputs of a launch)
 *
 * ```ts
 * import { CorpusRestoreLaunchOptions } from "@beep/corpus-restore"
 *
 * const options = CorpusRestoreLaunchOptions.make({
 *   ordinal: "7",
 *   corpusRoot: "/data/corpus",
 *   manifestPath: "/repo/manifest.json",
 *   membershipPath: "/repo/membership.json",
 *   stateDirectory: "/var/lib/corpus-restore",
 *   tikaJarPath: "/opt/tika/tika-app.jar"
 * })
 * console.log(options.ordinal) // 7
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export class CorpusRestoreLaunchOptions extends S.Opaque<
  CorpusRestoreLaunchOptions,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    ordinal: S.String,
    corpusRoot: S.NonEmptyString,
    manifestPath: S.NonEmptyString,
    membershipPath: S.NonEmptyString,
    stateDirectory: S.NonEmptyString,
    tikaJarPath: S.NonEmptyString,
  }).pipe(
    $I.annoteSchema("CorpusRestoreLaunchOptions", {
      description: "Ordinal, corpus root and file locations of one launch.",
    })
  )
) {}

class FrozenLaunch extends S.Opaque<FrozenLaunch, { readonly brand: unique symbol }>()(
  S.Struct({
    manifest: MailRecoveryRunManifest,
    options: CorpusRestoreLaunchOptions,
    logPath: S.NonEmptyString,
    resultPath: S.NonEmptyString,
    startedPath: S.NonEmptyString,
  }).pipe(
    $I.annoteSchema("FrozenLaunch", {
      description: "A launch whose ordinal and manifest agree, with the files that record its one attempt.",
    })
  )
) {}

const refusal = (reason: CorpusRestoreLaunchRefusalReason): CorpusRestoreLaunchRefusal =>
  CorpusRestoreLaunchRefusal.make({ reason, ...refusals[reason] });

const refuseUnless = <E, R>(
  reason: CorpusRestoreLaunchRefusalReason,
  holds: Effect.Effect<boolean, E, R>
): Effect.Effect<void, CorpusRestoreLaunchRefusal, R> =>
  holds.pipe(
    Effect.orElseSucceed(constFalse),
    Effect.flatMap((held) => (held ? Effect.void : Effect.fail(refusal(reason))))
  );

const fileHasDigest = (filePath: string, expected: string) =>
  hashRestorationFileStreaming(filePath, HASH_CHUNK_BYTES).pipe(Effect.map(({ sha256 }) => sha256 === expected));

const firstLine = (output: string): string => pipe(output, Str.split("\n"), A.headNonEmpty);

const readManifest = Effect.fn("CorpusRestoreLauncher.readManifest")(
  function* (manifestPath: string) {
    const fs = yield* FileSystem.FileSystem;
    const text = yield* fs.readFileString(manifestPath);
    return yield* manifestJson.decode(text);
  },
  Effect.mapError(() => refusal("manifest"))
);

const resolveLocations = Effect.fn("CorpusRestoreLauncher.resolveLocations")(function* (
  options: CorpusRestoreLaunchOptions
) {
  const path = yield* Path.Path;
  return CorpusRestoreLaunchOptions.make({
    ordinal: options.ordinal,
    corpusRoot: path.resolve(options.corpusRoot),
    manifestPath: path.resolve(options.manifestPath),
    membershipPath: path.resolve(options.membershipPath),
    stateDirectory: path.resolve(options.stateDirectory),
    tikaJarPath: path.resolve(options.tikaJarPath),
  });
});

const claimAttemptFile = Effect.fn("CorpusRestoreLauncher.claimAttemptFile")(function* (
  filePath: string,
  content: string,
  failure: string
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fs.makeDirectory(path.dirname(filePath), { recursive: true }).pipe(CorpusCommandError.mapError(failure));
  yield* fs
    .writeFileString(filePath, content, { flag: "wx" })
    .pipe(
      Effect.mapError((error) =>
        error.reason._tag === "AlreadyExists" ? refusal("already-started") : CorpusCommandError.new(error, failure)
      )
    );
});

const openLaunch = Effect.fn("CorpusRestoreLauncher.openLaunch")(function* (given: CorpusRestoreLaunchOptions) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const isAbsent = (filePath: string) => fs.exists(filePath).pipe(Effect.map((exists) => !exists));
  const options = yield* resolveLocations(given);
  if (!isRecoveryOrdinal(options.ordinal)) return yield* refusal("ordinal");
  const manifest = yield* readManifest(options.manifestPath);
  if (`${manifest.waveOrdinal}` !== options.ordinal) return yield* refusal("manifest");
  const attemptName = `${ATTEMPT_FILE_PREFIX}-${options.ordinal}`;
  const launch = FrozenLaunch.make({
    manifest,
    options,
    logPath: path.join(options.corpusRoot, "logs", "corpus-restore", `${attemptName}.log`),
    resultPath: path.join(options.stateDirectory, `${attemptName}.result`),
    startedPath: path.join(options.stateDirectory, `${attemptName}.started`),
  });
  yield* refuseUnless("already-started", isAbsent(launch.resultPath));
  yield* refuseUnless("already-started", isAbsent(launch.startedPath));
  yield* refuseUnless("already-started", isAbsent(launch.logPath));
  yield* refuseUnless(
    "run-folder",
    isAbsent(path.join(options.corpusRoot, "staging", "restoration", "runs", manifest.runLabel))
  );
  return launch;
});

const hasFreeSpace = Effect.fn("CorpusRestoreLauncher.hasFreeSpace")(function* ({ manifest, options }: FrozenLaunch) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const output = yield* spawner.string(ChildProcess.make("df", ["-B1", "--output=avail", options.corpusRoot]));
  return pipe(
    output,
    Str.replace(/\D/gu, ""),
    N.parse,
    O.exists(N.isGreaterThanOrEqualTo(manifest.freeSpaceFloorBytes))
  );
});

const resolveFrozenCheckout = Effect.fn("CorpusRestoreLauncher.resolveFrozenCheckout")(
  function* ({ manifest }: FrozenLaunch) {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const topLevel = yield* spawner.string(ChildProcess.make("git", ["rev-parse", "--show-toplevel"]));
    const checkout = Str.trimEnd(topLevel);
    const difference = yield* spawner.exitCode(
      ChildProcess.make("git", ["diff", "--quiet", manifest.codeHead, "--", ...FROZEN_SOURCE_PATHS], { cwd: checkout })
    );
    if (difference !== 0) return yield* refusal("source");
    return checkout;
  },
  Effect.mapError(() => refusal("source"))
);

const checkEngines = Effect.fn("CorpusRestoreLauncher.checkEngines")(function* ({ manifest, options }: FrozenLaunch) {
  const fs = yield* FileSystem.FileSystem;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const engines = manifest.engines;
  yield* refuseUnless(
    "pffexport-version",
    spawner
      .string(ChildProcess.make(engines.pffexportPath, ["-V"]))
      .pipe(Effect.map((output) => firstLine(output) === engines.pffexportVersion))
  );
  yield* refuseUnless(
    "bwrap-version",
    spawner
      .string(ChildProcess.make(engines.bwrapPath, ["--version"]))
      .pipe(Effect.map((output) => Str.trimEnd(output) === engines.bwrapVersion))
  );
  yield* refuseUnless(
    "java-version",
    spawner
      .string(ChildProcess.make(engines.javaPath, ["-version"]), { includeStderr: true })
      .pipe(Effect.map((output) => firstLine(output) === engines.javaVersion))
  );
  yield* refuseUnless(
    "java-path",
    fs.realPath(engines.javaPath).pipe(Effect.map((realPath) => realPath === engines.javaRealPath))
  );
  yield* refuseUnless("tika-jar", fileHasDigest(options.tikaJarPath, engines.tikaJarSha256));
});

const membershipSelectsOccurrence = Effect.fn("CorpusRestoreLauncher.membershipSelectsOccurrence")(function* ({
  manifest,
  options,
}: FrozenLaunch) {
  const fs = yield* FileSystem.FileSystem;
  const text = yield* fs.readFileString(options.membershipPath);
  const membership = yield* membershipJson.decode(text);
  return pipe(
    A.get(membership.members, manifest.waveOrdinal - 1),
    O.exists((member) => member.objectId === manifest.objectId)
  );
});

const checkFrozenInputs = Effect.fn("CorpusRestoreLauncher.checkFrozenInputs")(function* (launch: FrozenLaunch) {
  const path = yield* Path.Path;
  const { manifest, options } = launch;
  yield* refuseUnless("free-space", hasFreeSpace(launch));
  const checkout = yield* resolveFrozenCheckout(launch);
  yield* refuseUnless(
    "launcher",
    fileHasDigest(path.join(import.meta.dirname, LAUNCHER_FILE_NAME), manifest.launchScriptSha256)
  );
  yield* refuseUnless("membership", fileHasDigest(options.membershipPath, manifest.membershipSha256));
  yield* checkEngines(launch);
  yield* refuseUnless("occurrence", membershipSelectsOccurrence(launch));
  return checkout;
});

const restoreMailArguments = ({ manifest, options }: FrozenLaunch): ReadonlyArray<string> => [
  "--scope",
  manifest.scope,
  "--corpus-root",
  options.corpusRoot,
  "--run-label",
  manifest.runLabel,
  "--preservation-label",
  manifest.preservationLabel,
  "--occurrence",
  manifest.objectId,
  "--membership-file",
  options.membershipPath,
  "--expected-stores",
  `${manifest.expectedStores}`,
  "--max-amplification-ratio",
  `${manifest.ceilings.maxAmplificationRatio}`,
  "--max-elapsed-millis",
  `${manifest.ceilings.maxElapsedMillis}`,
  "--max-total-elapsed-millis",
  `${manifest.ceilings.maxTotalElapsedMillis}`,
  "--max-total-output-bytes",
  `${manifest.ceilings.maxTotalOutputBytes}`,
  "--pffexport",
  manifest.engines.pffexportPath,
  "--bwrap",
  manifest.engines.bwrapPath,
  "--java",
  manifest.engines.javaPath,
  "--tika-jar",
  options.tikaJarPath,
];

const runRestoreMail = Effect.fn("CorpusRestoreLauncher.runRestoreMail")(
  function* (launch: FrozenLaunch, checkout: string) {
    const fs = yield* FileSystem.FileSystem;
    const child = yield* ChildProcess.make(
      "bun",
      ["run", RESTORE_ENTRY_PATH, "restore-mail", ...restoreMailArguments(launch)],
      { cwd: checkout, stdin: "ignore" }
    );
    yield* Stream.run(child.all, fs.sink(launch.logPath));
    return yield* child.exitCode;
  },
  Effect.scoped,
  CorpusCommandError.mapError("Failed running restore-mail for a frozen launch.")
);

const runAttempt = Effect.fn("CorpusRestoreLauncher.runAttempt")(function* (launch: FrozenLaunch) {
  const fs = yield* FileSystem.FileSystem;
  yield* claimAttemptFile(launch.logPath, "", "Failed creating the log of a frozen launch.");
  const checkout = yield* checkFrozenInputs(launch).pipe(
    Effect.tapError(({ message }) => fs.writeFileString(launch.logPath, `${message}\n`).pipe(Effect.ignore))
  );
  const exitCode = yield* runRestoreMail(launch, checkout);
  if (exitCode !== 0) {
    return yield* failWithPrintedExit(`restore-mail exited with code ${exitCode}. See ${launch.logPath}`, exitCode);
  }
});

/**
 * Start `restore-mail` for one recovery ordinal, or refuse.
 *
 * **Details**
 *
 * The checks run in the order of {@link CorpusRestoreLaunchRefusalReason}. A
 * wrong ordinal or manifest, an earlier attempt and an existing run folder are
 * refused before anything is written. After that the started file is written,
 * and every later refusal or failure uses up the ordinal's one attempt. The
 * exit code goes into the result file, and the output into the log under the
 * corpus root. The started file and the log are created exclusively, so of
 * launches that start at the same moment one runs and the others are refused
 * as already started.
 *
 * **Gotchas**
 *
 * The restore code is read from the checkout the process is started in, and a
 * relative location is read from the folder it is started in. The launcher
 * file is the one that is running.
 *
 * **Example** (Build a launch without running it)
 *
 * ```ts
 * import { CorpusRestoreLaunchOptions, launchCorpusRestore } from "@beep/corpus-restore"
 * import * as Effect from "effect/Effect"
 *
 * const launch = launchCorpusRestore(CorpusRestoreLaunchOptions.make({
 *   ordinal: "7",
 *   corpusRoot: "/data/corpus",
 *   manifestPath: "/repo/manifest.json",
 *   membershipPath: "/repo/membership.json",
 *   stateDirectory: "/var/lib/corpus-restore",
 *   tikaJarPath: "/opt/tika/tika-app.jar"
 * }))
 * console.log(Effect.isEffect(launch)) // true
 * ```
 *
 * @param options - The ordinal, the corpus root and the files of the launch.
 * @returns An effect that succeeds when `restore-mail` exits with code 0.
 * @effects Reads the frozen files, starts the probes and `restore-mail`, and writes the started, result and log files.
 * @category use-cases
 * @since 0.0.0
 */
export const launchCorpusRestore = Effect.fn("CorpusRestoreLauncher.launch")(function* (
  options: CorpusRestoreLaunchOptions
): Effect.fn.Return<
  void,
  CorpusRestoreLaunchRefusal | CorpusCommandError | CliReportedExit,
  ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path
> {
  const fs = yield* FileSystem.FileSystem;
  const launch = yield* openLaunch(options);
  const now = yield* DateTime.now;
  yield* claimAttemptFile(
    launch.startedPath,
    `${DateTime.formatIso(now)}\n`,
    "Failed writing the started file of a frozen launch."
  );
  const attempt = yield* Effect.result(runAttempt(launch));
  const exitCode = Result.match(attempt, { onFailure: Runtime.getErrorExitCode, onSuccess: constant(0) });
  yield* fs
    .writeFileString(`${launch.resultPath}.tmp`, `${exitCode}\n`)
    .pipe(
      Effect.andThen(fs.rename(`${launch.resultPath}.tmp`, launch.resultPath)),
      CorpusCommandError.mapError("Failed writing the result file of a frozen launch.")
    );
  return yield* Effect.fromResult(attempt);
});

/**
 * The `restore-launch` command.
 *
 * **Details**
 *
 * Every location is a required option. None has a default or an environment
 * fallback.
 *
 * **Example** (Read the command name)
 *
 * ```ts
 * import { corpusRestoreLaunchCommand } from "@beep/corpus-restore"
 *
 * console.log(corpusRestoreLaunchCommand.name) // restore-launch
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const corpusRestoreLaunchCommand = Command.make(
  "restore-launch",
  {
    ordinal: Flag.String("ordinal").pipe(Flag.withDescription("Recovery ordinal: 7, 8 or 9. Each gets one attempt")),
    corpusRoot: Flag.Directory("corpus-root", { mustExist: true }).pipe(
      Flag.withDescription("Salvaged corpus root; the log goes to <corpus-root>/logs/corpus-restore")
    ),
    manifestPath: Flag.File("manifest").pipe(Flag.withDescription("Committed launch manifest of this ordinal")),
    membershipPath: Flag.File("membership-file").pipe(
      Flag.withDescription("Committed bounded-wave membership JSON named by the manifest's digest")
    ),
    stateDirectory: Flag.Directory("state-dir").pipe(
      Flag.withDescription("Folder of the started and result files; use the same folder for every launch")
    ),
    tikaJarPath: Flag.File("tika-jar").pipe(Flag.withDescription("Apache tika-app jar named by the manifest's digest")),
  },
  Effect.fn(function* (flags) {
    yield* launchCorpusRestore(CorpusRestoreLaunchOptions.make(flags));
  })
).pipe(Command.withDescription("Start the frozen mail recovery run of one ordinal, or refuse with its own exit code"));
