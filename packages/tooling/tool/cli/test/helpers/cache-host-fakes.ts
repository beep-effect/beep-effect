/**
 * In-memory child processes and file facts for cache host tests that must not
 * reach systemd, Turbo, `/proc` or the network.
 *
 * @packageDocumentation
 */
import * as ByteSize from "effect/ByteSize";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import type * as FileSystem from "effect/FileSystem";
import type * as PlatformError from "effect/PlatformError";

interface FakeChild {
  readonly exitCode?: number;
  readonly stdout?: string;
}

const bytes = (text: string) => (Str.isEmpty(text) ? Stream.empty : Stream.make(new TextEncoder().encode(text)));

const fakeChildHandle = ({ stdout = "", exitCode = 0 }: FakeChild) =>
  ChildProcessSpawner.makeHandle({
    all: bytes(stdout),
    stdout: bytes(stdout),
    stderr: Stream.empty,
    stdin: Sink.drain,
    exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(exitCode)),
    exitStatus: Effect.succeed<ChildProcessSpawner.ExitStatus>({
      _tag: "Exited",
      code: ChildProcessSpawner.ExitCode(exitCode),
    }),
    getInputFd: () => Sink.drain,
    getOutputFd: () => Stream.empty,
    isRunning: Effect.succeed(false),
    kill: () => Effect.void,
    pid: ChildProcessSpawner.ProcessId(4242),
    unref: Effect.succeed(Effect.void),
  });

type FakeScript = (command: ChildProcess.StandardCommand) => Effect.Effect<FakeChild, PlatformError.PlatformError>;

/**
 * Run filesystem effects while simulating Turbo writing its summaries.
 */
export const fakeSpawnerLayer = (script: FakeScript) =>
  Layer.succeed(
    ChildProcessSpawner.ChildProcessSpawner,
    // biome-ignore lint/plugin/no-unrecorded-spawner-double: Own double (D-14), reason above
    ChildProcessSpawner.make((command) =>
      ChildProcess.isStandardCommand(command)
        ? Effect.map(script(command), fakeChildHandle)
        : Effect.die("Unexpected piped command")
    )
  );

/**
 * Stat facts of an empty regular file with the given mode, modified one second after the epoch.
 */
export const fakeFileInfo = (mode: number): FileSystem.File.Info => ({
  type: "File",
  mtime: O.some(DateTime.makeUnsafe(1_000).pipe(DateTime.toDateUtc)),
  atime: O.none(),
  birthtime: O.none(),
  dev: BigInt(0),
  ino: O.none(),
  mode,
  nlink: O.none(),
  uid: O.none(),
  gid: O.none(),
  rdev: O.none(),
  size: ByteSize.bytes(0),
  blksize: O.none(),
  blocks: O.none(),
});
