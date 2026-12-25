import {
  CorpusCommandError,
  CorpusRestoreLaunchOptions,
  CorpusRestoreLaunchRefusal,
  corpusRestoreCommand,
  launchCorpusRestore,
} from "@beep/corpus-restore";
import { corpusRestoreMain } from "@beep/corpus-restore/CorpusRestore.main";
import { CliReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import * as A from "effect/Array";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { constant, pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as R from "effect/Record";
import * as Redacted from "effect/Redacted";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import * as Runtime from "effect/Runtime";
import * as S from "effect/Schema";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

const platform = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer);
const runCorpusRestore = Command.runWith(corpusRestoreCommand, { version: "0.0.0" });
const encodeJson = S.encodeEffect(S.fromJsonString(S.Unknown));
const isLaunchRefusal = S.is(CorpusRestoreLaunchRefusal);
const isCorpusCommandError = S.is(CorpusCommandError);
const isReportedExit = S.is(CliReportedExit);

const FROZEN_HEAD = Str.repeat(40)("a");
const OTHER_HEAD = Str.repeat(40)("b");
const OTHER_DIGEST = Str.repeat(64)("f");
const FROZEN_CHECKOUT = "/synthetic/checkout";

const hashText = (text: string): string => bytesToHex(sha256(utf8ToBytes(text)));
const occurrenceId = (ordinal: number): string => hashText(`synthetic occurrence ${ordinal}`);

type FakeProgram = (
  args: ReadonlyArray<string>
) => Effect.Effect<ChildProcessSpawner.ChildProcessHandle, PlatformError.PlatformError>;
type FakeHost = Readonly<Record<string, FakeProgram>>;
type FakeCall = {
  readonly args: ReadonlyArray<string>;
  readonly command: string;
  readonly cwd: string | undefined;
};
type Fixture = Effect.Success<ReturnType<typeof makeFixture>>;
type Spoil = (fixture: Fixture) => Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem>;
type RefusalCase = {
  readonly exitCode: number;
  readonly host?: FakeHost;
  readonly manifest?: Readonly<Record<string, unknown>>;
  readonly name: string;
  readonly ordinal?: string;
  readonly reason: CorpusRestoreLaunchRefusal["reason"];
  readonly spoil?: Spoil;
};

const makeTextStream = (text: string) => Stream.succeed(utf8ToBytes(text));

const prints =
  (stdout: string, stderr = "", exitCode = 0): FakeProgram =>
  () =>
    Effect.succeed(
      ChildProcessSpawner.makeHandle({
        all: makeTextStream(`${stdout}${stderr}`),
        exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(exitCode)),
        exitStatus: Effect.succeed<ChildProcessSpawner.ExitStatus>({
          _tag: "Exited",
          code: ChildProcessSpawner.ExitCode(exitCode),
        }),
        getInputFd: () => Sink.drain,
        getOutputFd: () => Stream.empty,
        isRunning: Effect.succeed(false),
        kill: () => Effect.void,
        pid: ChildProcessSpawner.ProcessId(1),
        stderr: makeTextStream(stderr),
        stdin: Sink.drain,
        stdout: makeTextStream(stdout),
        unref: Effect.succeed(Effect.void),
      })
    );

const cannotStart: FakeProgram = () =>
  Effect.fail(PlatformError.systemError({ _tag: "NotFound", module: "ChildProcess", method: "spawn" }));

const frozenHost: FakeHost = {
  df: prints("       Avail\n100000000000\n"),
  "git rev-parse": prints(`${FROZEN_CHECKOUT}\n`),
  "git diff": (args) => prints("", "", A.contains(args, FROZEN_HEAD) ? 0 : 1)(args),
  pffexport: prints("pffexport 20260101\nsynthetic build\n"),
  bwrap: prints("bubblewrap 1.2.3\n"),
  java: prints("", 'openjdk version "1.2.3"\nsynthetic runtime\n'),
  bun: prints("synthetic restore\n"),
};

const makeSpawner = (host: FakeHost, calls: Ref.Ref<ReadonlyArray<FakeCall>>) =>
  ChildProcessSpawner.make(
    Effect.fn("CorpusRestoreLauncherTest.spawn")(function* (command: ChildProcess.Command) {
      if (!ChildProcess.isStandardCommand(command)) return yield* cannotStart([]);
      const args = A.map(command.args, (word) => (Redacted.isRedacted(word) ? Redacted.value(word) : word));
      const program = pipe(command.command, Str.split("/"), A.lastNonEmpty);
      const key = program === "git" ? `git ${A.join(A.take(args, 1), "")}` : program;
      yield* Ref.update(calls, A.append({ args, command: command.command, cwd: command.options.cwd }));
      return yield* pipe(
        R.get(host, key),
        O.getOrElse(() => cannotStart)
      )(args);
    })
  );

const makeFixture = Effect.fn("CorpusRestoreLauncherTest.makeFixture")(function* (
  ordinal: string,
  manifestChanges: Readonly<Record<string, unknown>> = {}
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const temporaryRoot = yield* fs.makeTempDirectoryScoped({ prefix: "corpus-restore-launcher-test-" });
  const root = yield* fs.realPath(temporaryRoot);
  const corpusRoot = path.join(root, "corpus");
  const stateDirectory = path.join(root, "state");
  const manifestPath = path.join(root, "manifest.json");
  const membershipPath = path.join(root, "membership.json");
  const tikaJarPath = path.join(root, "tika.jar");
  const javaPath = path.join(root, "java");
  const javaRealPath = path.join(root, "java-1.2.3");
  const waveOrdinal = Number(ordinal);
  const membership = yield* encodeJson({
    schema: "mail-occurrence-membership/v1",
    preservationLabel: "synthetic-preservation",
    maxInputBytes: 536_870_912,
    members: A.makeBy(9, (index) => ({
      objectId: occurrenceId(index + 1),
      sha256: hashText(`synthetic store ${index + 1}`),
      sizeBytes: 1_048_576,
    })),
  });
  const launcher = yield* fs.readFile(path.join(import.meta.dirname, "..", "src", "CorpusRestore.launcher.ts"));
  const manifest = yield* encodeJson({
    schema: "p2-mail-recovery-family-run-manifest/v1",
    createdAt: "2026-01-01T00:00:00.000Z",
    waveOrdinal,
    runLabel: `synthetic-recovery-0${ordinal}`,
    preservationLabel: "synthetic-preservation",
    scope: "slice",
    expectedStores: 1,
    objectId: occurrenceId(waveOrdinal),
    sourceSha256: hashText(`synthetic store ${ordinal}`),
    inputBytes: 1_048_576,
    codeHead: FROZEN_HEAD,
    launchScriptSha256: bytesToHex(sha256(launcher)),
    membershipSha256: hashText(membership),
    ceilings: {
      maxAmplificationRatio: 4,
      maxElapsedMillis: 22_320_000,
      maxTotalElapsedMillis: 43_200_000,
      maxTotalOutputBytes: 2_147_483_648,
    },
    freeSpaceFloorBytes: 100_000_000_000,
    engines: {
      pffexportPath: "/synthetic/pffexport",
      pffexportVersion: "pffexport 20260101",
      bwrapPath: "/synthetic/bwrap",
      bwrapVersion: "bubblewrap 1.2.3",
      javaPath,
      javaRealPath,
      javaVersion: 'openjdk version "1.2.3"',
      tikaJar: "/synthetic/tika.jar",
      tikaJarSha256: hashText("synthetic tika"),
    },
    policySha256: null,
    recoveryAttemptLimit: 1,
    mergedEngineCommit: FROZEN_HEAD,
    ...manifestChanges,
  });
  yield* fs.makeDirectory(corpusRoot);
  yield* fs.writeFileString(manifestPath, manifest);
  yield* fs.writeFileString(membershipPath, membership);
  yield* fs.writeFileString(tikaJarPath, "synthetic tika");
  yield* fs.writeFileString(javaRealPath, "synthetic java");
  yield* fs.symlink(javaRealPath, javaPath);
  return {
    calls: yield* Ref.make<ReadonlyArray<FakeCall>>([]),
    javaPath,
    logDirectory: path.join(corpusRoot, "logs"),
    logPath: path.join(corpusRoot, "logs", "corpus-restore", `p2-recovery-2026-10-14-${ordinal}.log`),
    options: CorpusRestoreLaunchOptions.make({
      ordinal,
      corpusRoot,
      manifestPath,
      membershipPath,
      stateDirectory,
      tikaJarPath,
    }),
    resultPath: path.join(stateDirectory, `p2-recovery-2026-10-14-${ordinal}.result`),
    runFolder: path.join(corpusRoot, "staging", "restoration", "runs", `synthetic-recovery-0${ordinal}`),
    startedPath: path.join(stateDirectory, `p2-recovery-2026-10-14-${ordinal}.started`),
  };
});

const launchOn = (fixture: Fixture, host: FakeHost = frozenHost) =>
  launchCorpusRestore(fixture.options).pipe(
    Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, makeSpawner(host, fixture.calls))
  );

const launchWhenWriting = Effect.fn("CorpusRestoreLauncherTest.launchWhenWriting")(function* (
  fixture: Fixture,
  target: string,
  beforeTheWrite: Effect.Effect<void, PlatformError.PlatformError>
) {
  const fs = yield* FileSystem.FileSystem;
  return yield* launchOn(fixture).pipe(
    Effect.provideService(FileSystem.FileSystem, {
      ...fs,
      writeFileString: (filePath, data, options) =>
        (filePath === target ? beforeTheWrite : Effect.void).pipe(
          Effect.andThen(fs.writeFileString(filePath, data, options))
        ),
    })
  );
});

const writeIsDenied = Effect.fail(
  PlatformError.systemError({ _tag: "PermissionDenied", module: "FileSystem", method: "writeFileString" })
);

const launchArguments = ({ options }: Fixture): ReadonlyArray<string> => [
  "restore-launch",
  "--ordinal",
  options.ordinal,
  "--corpus-root",
  options.corpusRoot,
  "--manifest",
  options.manifestPath,
  "--membership-file",
  options.membershipPath,
  "--state-dir",
  options.stateDirectory,
  "--tika-jar",
  options.tikaJarPath,
];

const overwrite =
  (select: (fixture: Fixture) => string): Spoil =>
  (fixture) =>
    Effect.flatMap(FileSystem.FileSystem, (fs) => fs.writeFileString(select(fixture), "changed after the freeze"));

const makeEnginePathRelative =
  (field: string): Spoil =>
  ({ options }) =>
    Effect.flatMap(FileSystem.FileSystem, (fs) =>
      fs.readFileString(options.manifestPath).pipe(
        Effect.map(Str.replace(`"${field}":"/`, `"${field}":"`)),
        Effect.flatMap((manifest) => fs.writeFileString(options.manifestPath, manifest))
      )
    );

const writeStateFile =
  (select: (fixture: Fixture) => string): Spoil =>
  (fixture) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      yield* fs.makeDirectory(fixture.options.stateDirectory);
      yield* fs.writeFileString(select(fixture), "earlier attempt\n");
    });

const refusalsBeforeTheAttempt: ReadonlyArray<RefusalCase> = [
  { name: "ordinal 5, which has no attempt left", ordinal: "5", reason: "ordinal", exitCode: 64 },
  { name: "an ordinal outside the wave", ordinal: "10", reason: "ordinal", exitCode: 64 },
  {
    name: "a missing manifest",
    reason: "manifest",
    exitCode: 64,
    spoil: ({ options }) => Effect.flatMap(FileSystem.FileSystem, (fs) => fs.remove(options.manifestPath)),
  },
  {
    name: "a manifest that is not JSON",
    reason: "manifest",
    exitCode: 64,
    spoil: overwrite(({ options }) => options.manifestPath),
  },
  { name: "a manifest of another ordinal", manifest: { waveOrdinal: 8 }, reason: "manifest", exitCode: 64 },
  { name: "a codeHead that is not a full hash", manifest: { codeHead: "HEAD" }, reason: "manifest", exitCode: 64 },
  { name: "a lower free-space floor", manifest: { freeSpaceFloorBytes: 1 }, reason: "manifest", exitCode: 64 },
  { name: "a second attempt", manifest: { recoveryAttemptLimit: 2 }, reason: "manifest", exitCode: 64 },
  ...A.map(
    ["pffexportPath", "bwrapPath", "javaPath", "javaRealPath"],
    (field): RefusalCase => ({
      name: `a relative ${field}`,
      reason: "manifest",
      exitCode: 64,
      spoil: makeEnginePathRelative(field),
    })
  ),
  {
    name: "an ordinal with a result file",
    reason: "already-started",
    exitCode: 65,
    spoil: writeStateFile(({ resultPath }) => resultPath),
  },
  {
    name: "an ordinal with a started file",
    reason: "already-started",
    exitCode: 65,
    spoil: writeStateFile(({ startedPath }) => startedPath),
  },
  {
    name: "a run label that already has a run folder",
    reason: "run-folder",
    exitCode: 66,
    spoil: ({ runFolder }) =>
      Effect.flatMap(FileSystem.FileSystem, (fs) => fs.makeDirectory(runFolder, { recursive: true })),
  },
];

const refusalsOfTheAttempt: ReadonlyArray<RefusalCase> = [
  {
    name: "a disk one byte below the floor",
    host: { df: prints("Avail\n99999999999\n") },
    reason: "free-space",
    exitCode: 70,
  },
  { name: "a free-space probe without a number", host: { df: prints("") }, reason: "free-space", exitCode: 70 },
  { name: "a free-space probe that does not start", host: { df: cannotStart }, reason: "free-space", exitCode: 70 },
  { name: "another codeHead", manifest: { codeHead: OTHER_HEAD }, reason: "source", exitCode: 71 },
  { name: "a folder outside a checkout", host: { "git rev-parse": cannotStart }, reason: "source", exitCode: 71 },
  {
    name: "a launcher changed after the freeze",
    manifest: { launchScriptSha256: OTHER_DIGEST },
    reason: "launcher",
    exitCode: 72,
  },
  {
    name: "a membership file changed after the freeze",
    reason: "membership",
    exitCode: 73,
    spoil: overwrite(({ options }) => options.membershipPath),
  },
  {
    name: "another pffexport version",
    host: { pffexport: prints("pffexport 20260102\n") },
    reason: "pffexport-version",
    exitCode: 74,
  },
  {
    name: "another bwrap version",
    host: { bwrap: prints("bubblewrap 1.2.4\n") },
    reason: "bwrap-version",
    exitCode: 74,
  },
  {
    name: "another Java version",
    host: { java: prints("", 'openjdk version "1.2.4"\n') },
    reason: "java-version",
    exitCode: 74,
  },
  {
    name: "Java at another real path",
    reason: "java-path",
    exitCode: 74,
    spoil: Effect.fnUntraced(function* ({ javaPath, options }) {
      const fs = yield* FileSystem.FileSystem;
      yield* fs.remove(javaPath);
      yield* fs.symlink(options.tikaJarPath, javaPath);
    }),
  },
  {
    name: "a changed Tika jar",
    reason: "tika-jar",
    exitCode: 74,
    spoil: overwrite(({ options }) => options.tikaJarPath),
  },
  {
    name: "the occurrence of another ordinal",
    manifest: { objectId: occurrenceId(8) },
    reason: "occurrence",
    exitCode: 75,
  },
  {
    name: "a changed source before a changed launcher and membership",
    manifest: { codeHead: OTHER_HEAD, launchScriptSha256: OTHER_DIGEST, membershipSha256: OTHER_DIGEST },
    reason: "source",
    exitCode: 71,
  },
];

const refuse = Effect.fn("CorpusRestoreLauncherTest.refuse")(function* ({
  exitCode,
  host = {},
  manifest = {},
  ordinal = "7",
  reason,
  spoil = () => Effect.void,
}: RefusalCase) {
  const fixture = yield* makeFixture(ordinal, manifest);
  yield* spoil(fixture);
  const error = yield* launchOn(fixture, { ...frozenHost, ...host }).pipe(Effect.flip);
  expect(isLaunchRefusal(error)).toBe(true);
  expect(error).toMatchObject({ reason, exitCode });
  expect(Runtime.getErrorExitCode(error)).toBe(exitCode);
  return { error, fixture };
});

it.layer(platform)("corpus restore launcher", (it) => {
  it.effect.each(["7", "8", "9"])(
    "starts restore-mail for ordinal %s when everything matches the manifest",
    (ordinal) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const fixture = yield* makeFixture(ordinal);
        yield* launchOn(fixture);
        const calls = yield* Ref.get(fixture.calls);
        const started = yield* fs.readFileString(fixture.startedPath);
        const result = yield* fs.readFileString(fixture.resultPath);
        const log = yield* fs.readFileString(fixture.logPath);

        expect(calls).toStrictEqual([
          { command: "df", args: ["-B1", "--output=avail", fixture.options.corpusRoot], cwd: undefined },
          { command: "git", args: ["rev-parse", "--show-toplevel"], cwd: undefined },
          {
            command: "git",
            args: [
              "diff",
              "--quiet",
              FROZEN_HEAD,
              "--",
              "packages/tooling/tool/corpus-restore",
              "packages/drivers/libpff",
            ],
            cwd: FROZEN_CHECKOUT,
          },
          { command: "/synthetic/pffexport", args: ["-V"], cwd: undefined },
          { command: "/synthetic/bwrap", args: ["--version"], cwd: undefined },
          { command: fixture.javaPath, args: ["-version"], cwd: undefined },
          {
            command: "bun",
            args: [
              "run",
              "packages/tooling/tool/corpus-restore/src/bin.ts",
              "restore-mail",
              "--scope",
              "slice",
              "--corpus-root",
              fixture.options.corpusRoot,
              "--run-label",
              `synthetic-recovery-0${ordinal}`,
              "--preservation-label",
              "synthetic-preservation",
              "--occurrence",
              occurrenceId(Number(ordinal)),
              "--membership-file",
              fixture.options.membershipPath,
              "--expected-stores",
              "1",
              "--max-amplification-ratio",
              "4",
              "--max-elapsed-millis",
              "22320000",
              "--max-total-elapsed-millis",
              "43200000",
              "--max-total-output-bytes",
              "2147483648",
              "--pffexport",
              "/synthetic/pffexport",
              "--bwrap",
              "/synthetic/bwrap",
              "--java",
              fixture.javaPath,
              "--tika-jar",
              fixture.options.tikaJarPath,
            ],
            cwd: FROZEN_CHECKOUT,
          },
        ]);
        expect(started).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\n$/u);
        expect(result).toBe("0\n");
        expect(log).toBe("synthetic restore\n");
      })
  );

  it.effect("reads relative locations from the folder it starts in", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fixture = yield* makeFixture("7");
      const absolute = fixture.options;
      yield* launchOn({
        ...fixture,
        options: CorpusRestoreLaunchOptions.make({
          ordinal: absolute.ordinal,
          corpusRoot: path.relative("", absolute.corpusRoot),
          manifestPath: path.relative("", absolute.manifestPath),
          membershipPath: path.relative("", absolute.membershipPath),
          stateDirectory: path.relative("", absolute.stateDirectory),
          tikaJarPath: path.relative("", absolute.tikaJarPath),
        }),
      });
      const calls = yield* Ref.get(fixture.calls);
      const result = yield* fs.readFileString(fixture.resultPath);
      const restore = A.filter(calls, ({ command }) => command === "bun");

      expect(calls[0]?.args).toStrictEqual(["-B1", "--output=avail", absolute.corpusRoot]);
      expect(restore).toHaveLength(1);
      expect(restore[0]?.args).toEqual(
        expect.arrayContaining([absolute.corpusRoot, absolute.membershipPath, absolute.tikaJarPath])
      );
      expect(result).toBe("0\n");
    })
  );

  it.effect("runs one of two launches that start at the same moment", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const fixture = yield* makeFixture("7");
      const launches = yield* Effect.all([Effect.result(launchOn(fixture)), Effect.result(launchOn(fixture))], {
        concurrency: 2,
      });
      const exitCodes = A.map(launches, Result.match({ onFailure: Runtime.getErrorExitCode, onSuccess: constant(0) }));
      const calls = yield* Ref.get(fixture.calls);
      const result = yield* fs.readFileString(fixture.resultPath);

      expect(A.sort(exitCodes, Order.Number)).toStrictEqual([0, 65]);
      expect(A.filter(calls, ({ command }) => command === "bun")).toHaveLength(1);
      expect(result).toBe("0\n");
    })
  );

  it.effect.each(refusalsBeforeTheAttempt)("refuses $name with exit code $exitCode and starts nothing", (refusalCase) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const { fixture } = yield* refuse(refusalCase);
      const calls = yield* Ref.get(fixture.calls);
      const logDirectoryExists = yield* fs.exists(fixture.logDirectory);
      const stateDirectoryExists = yield* fs.exists(fixture.options.stateDirectory);

      expect(calls).toStrictEqual([]);
      expect(logDirectoryExists).toBe(false);
      expect(stateDirectoryExists).toBe(refusalCase.reason === "already-started");
    })
  );

  it.effect.each(refusalsOfTheAttempt)(
    "refuses $name with exit code $exitCode and records the attempt",
    (refusalCase) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const { error, fixture } = yield* refuse(refusalCase);
        const calls = yield* Ref.get(fixture.calls);
        const startedExists = yield* fs.exists(fixture.startedPath);
        const result = yield* fs.readFileString(fixture.resultPath);
        const log = yield* fs.readFileString(fixture.logPath);

        expect(A.some(calls, ({ command }) => command === "bun")).toBe(false);
        expect(startedExists).toBe(true);
        expect(result).toBe(`${refusalCase.exitCode}\n`);
        expect(log).toBe(`${error.message}\n`);
      })
  );

  it.effect("a refused attempt cannot be started again", () =>
    Effect.gen(function* () {
      const { fixture } = yield* refuse({
        name: "another codeHead",
        manifest: { codeHead: OTHER_HEAD },
        reason: "source",
        exitCode: 71,
      });
      const error = yield* launchOn(fixture).pipe(Effect.flip);

      expect(error).toMatchObject({ reason: "already-started", exitCode: 65 });
    })
  );

  it.effect("a refused attempt cannot be started again with another state directory", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const { error: firstError, fixture } = yield* refuse({
        name: "a disk one byte below the floor",
        host: { df: prints("Avail\n99999999999\n") },
        reason: "free-space",
        exitCode: 70,
      });
      const firstCalls = yield* Ref.get(fixture.calls);
      const stateDirectory = `${fixture.options.stateDirectory}-2`;
      const error = yield* launchOn({
        ...fixture,
        options: CorpusRestoreLaunchOptions.make({ ...fixture.options, stateDirectory }),
      }).pipe(Effect.flip);
      const calls = yield* Ref.get(fixture.calls);
      const log = yield* fs.readFileString(fixture.logPath);
      const stateDirectoryExists = yield* fs.exists(stateDirectory);

      expect(error).toMatchObject({ reason: "already-started", exitCode: 65 });
      expect(calls).toStrictEqual(firstCalls);
      expect(A.some(calls, ({ command }) => command === "bun")).toBe(false);
      expect(log).toBe(`${firstError.message}\n`);
      expect(stateDirectoryExists).toBe(false);
    })
  );

  it.effect("passes on the exit code of restore-mail and keeps its output", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const fixture = yield* makeFixture("7");
      const error = yield* launchOn(fixture, { ...frozenHost, bun: prints("", "store refused\n", 3) }).pipe(
        Effect.flip
      );
      const result = yield* fs.readFileString(fixture.resultPath);
      const log = yield* fs.readFileString(fixture.logPath);

      expect(isReportedExit(error)).toBe(true);
      expect(Runtime.getErrorExitCode(error)).toBe(3);
      expect(result).toBe("3\n");
      expect(log).toBe("store refused\n");
    })
  );

  it.effect("records exit code 1 when restore-mail does not start", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const fixture = yield* makeFixture("7");
      const error = yield* launchOn(fixture, { ...frozenHost, bun: cannotStart }).pipe(Effect.flip);
      const result = yield* fs.readFileString(fixture.resultPath);

      expect(isCorpusCommandError(error)).toBe(true);
      expect(result).toBe("1\n");
    })
  );

  it.effect("a file in the place of the log folder leaves the attempt unused", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const { fixture } = yield* refuse({
        name: "a log path that cannot be checked",
        reason: "already-started",
        exitCode: 65,
        spoil: overwrite(({ logDirectory }) => logDirectory),
      });
      const calls = yield* Ref.get(fixture.calls);
      const stateDirectoryExists = yield* fs.exists(fixture.options.stateDirectory);

      expect(calls).toStrictEqual([]);
      expect(stateDirectoryExists).toBe(false);
    })
  );

  it.effect("refuses a launch when another one has just created the log", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const fixture = yield* makeFixture("7");
      const error = yield* launchWhenWriting(
        fixture,
        fixture.logPath,
        fs.writeFileString(fixture.logPath, "other launch\n")
      ).pipe(Effect.flip);
      const calls = yield* Ref.get(fixture.calls);
      const log = yield* fs.readFileString(fixture.logPath);
      const result = yield* fs.readFileString(fixture.resultPath);

      expect(error).toMatchObject({ reason: "already-started", exitCode: 65 });
      expect(calls).toStrictEqual([]);
      expect(log).toBe("other launch\n");
      expect(result).toBe("65\n");
    })
  );

  it.effect("refuses a launch when another one has just created the started file", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const fixture = yield* makeFixture("7");
      const error = yield* launchWhenWriting(
        fixture,
        fixture.startedPath,
        fs.writeFileString(fixture.startedPath, "other launch\n")
      ).pipe(Effect.flip);
      const calls = yield* Ref.get(fixture.calls);
      const logDirectoryExists = yield* fs.exists(fixture.logDirectory);
      const resultExists = yield* fs.exists(fixture.resultPath);
      const started = yield* fs.readFileString(fixture.startedPath);

      expect(error).toMatchObject({ reason: "already-started", exitCode: 65 });
      expect(calls).toStrictEqual([]);
      expect(logDirectoryExists).toBe(false);
      expect(resultExists).toBe(false);
      expect(started).toBe("other launch\n");
    })
  );

  it.effect("records exit code 1 when the log cannot be created", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const fixture = yield* makeFixture("7");
      const error = yield* launchWhenWriting(fixture, fixture.logPath, writeIsDenied).pipe(Effect.flip);
      const calls = yield* Ref.get(fixture.calls);
      const result = yield* fs.readFileString(fixture.resultPath);

      expect(isCorpusCommandError(error)).toBe(true);
      expect(calls).toStrictEqual([]);
      expect(result).toBe("1\n");
    })
  );

  it.effect("starts nothing when the started file cannot be created", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const fixture = yield* makeFixture("7");
      const error = yield* launchWhenWriting(fixture, fixture.startedPath, writeIsDenied).pipe(Effect.flip);
      const calls = yield* Ref.get(fixture.calls);
      const logDirectoryExists = yield* fs.exists(fixture.logDirectory);
      const resultExists = yield* fs.exists(fixture.resultPath);

      expect(isCorpusCommandError(error)).toBe(true);
      expect(calls).toStrictEqual([]);
      expect(logDirectoryExists).toBe(false);
      expect(resultExists).toBe(false);
    })
  );

  it.effect("fails when the result file cannot be written", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const fixture = yield* makeFixture("7");
      yield* fs.makeDirectory(`${fixture.resultPath}.tmp`, { recursive: true });
      const error = yield* launchOn(fixture).pipe(Effect.flip);
      const log = yield* fs.readFileString(fixture.logPath);
      const resultExists = yield* fs.exists(fixture.resultPath);

      expect(isCorpusCommandError(error)).toBe(true);
      expect(log).toBe("synthetic restore\n");
      expect(resultExists).toBe(false);
    })
  );

  it.effect("restore-launch passes its options to the launcher", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const fixture = yield* makeFixture("9");
      yield* runCorpusRestore(launchArguments(fixture)).pipe(
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, makeSpawner(frozenHost, fixture.calls))
      );
      const result = yield* fs.readFileString(fixture.resultPath);

      expect(result).toBe("0\n");
    })
  );

  it.effect("the main effect ends with the refusal's own exit code", () =>
    Effect.gen(function* () {
      const fixture = yield* makeFixture("7", { codeHead: OTHER_HEAD });
      const spawner = Layer.succeed(ChildProcessSpawner.ChildProcessSpawner, makeSpawner(frozenHost, fixture.calls));
      const error = yield* corpusRestoreMain({
        argv: launchArguments(fixture),
        platform: Layer.merge(platform, spawner),
      }).pipe(Effect.flip);

      expect(Runtime.getErrorExitCode(error)).toBe(71);
    })
  );

  it.effect("a corpus root that is not there leaves the attempt unused", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const fixture = yield* makeFixture("7");
      yield* fs.remove(fixture.options.corpusRoot, { recursive: true });
      const error = yield* corpusRestoreMain({ argv: launchArguments(fixture), platform }).pipe(Effect.flip);
      const stateDirectoryExists = yield* fs.exists(fixture.options.stateDirectory);

      expect(Runtime.getErrorExitCode(error)).toBe(1);
      expect(stateDirectoryExists).toBe(false);
    })
  );
});
