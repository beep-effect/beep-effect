import { ActionEnvironment } from "@beep/github-actions/ActionEnvironment";
import { ToolInstaller, ToolInstallerError } from "@beep/github-actions/ToolInstaller";
import { MemoryFileSystem } from "@beep/memfs";
import { UnstubbedMemberError } from "@beep/utils/TestDouble";
import { assert, describe, it } from "@effect/vitest";
import { assertExitFailure, assertFailure, assertNone } from "@effect/vitest/utils";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { dual } from "effect/Function";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientError from "effect/http/HttpClientError";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Result from "effect/Result";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";
import { settle } from "./support/results.ts";

const refused = PlatformError.badArgument({ module: "FileSystem", method: "test", description: "refused" });
const successHttp = HttpClient.make((request) =>
  Effect.succeed(HttpClientResponse.fromWeb(request, new Response("payload")))
);
const spawner = ChildProcessSpawner.make(() =>
  Effect.succeed(
    ChildProcessSpawner.makeHandle({
      pid: ChildProcessSpawner.ProcessId(42),
      exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(0)),
      exitStatus: Effect.succeed<ChildProcessSpawner.ExitStatus>({
        _tag: "Exited",
        code: ChildProcessSpawner.ExitCode(0),
      }),
      isRunning: Effect.succeed(false),
      kill: () => Effect.void,
      stdin: Sink.drain,
      stdout: Stream.empty,
      stderr: Stream.empty,
      all: Stream.empty,
      getInputFd: () => Sink.drain,
      getOutputFd: () => Stream.empty,
      unref: Effect.succeed(Effect.void),
    })
  )
);
const runtime = (
  mutate: (fs: FileSystem.FileSystem) => FileSystem.FileSystem,
  http = successHttp,
  processes = spawner
) => {
  const fsLayer = Layer.effect(FileSystem.FileSystem, Effect.map(FileSystem.FileSystem, mutate)).pipe(
    Layer.provide(MemoryFileSystem.layer)
  );
  const dependencies = Layer.mergeAll(
    fsLayer,
    Path.layer,
    ActionEnvironment.layerTest({ RUNNER_TOOL_CACHE: "/cache" }),
    Layer.succeed(HttpClient.HttpClient, http),
    Layer.succeed(ChildProcessSpawner.ChildProcessSpawner, processes)
  );
  return Layer.merge(fsLayer, ToolInstaller.layer.pipe(Layer.provide(dependencies)));
};
const unchanged = (fs: FileSystem.FileSystem) => fs;
const expectError = Effect.fn("expectError")(function* (
  operation: Effect.Effect<unknown, ToolInstallerError>,
  reason: ToolInstallerError["reason"],
  subject: string
) {
  const result = yield* Effect.result(operation);
  const error = Result.match(result, {
    onFailure: (error) => error,
    onSuccess: () => assert.fail("expected an installer failure"),
  });
  assert.strictEqual(error.reason, reason);
  assert.strictEqual(error.subject, subject);
  assertFailure(result, error);
});
describe("ToolInstaller failure boundaries", () => {
  for (const [name, mutate] of [
    [
      "temporary extraction directory",
      (fs: FileSystem.FileSystem) => ({ ...fs, makeTempDirectory: () => Effect.fail(refused) }),
    ],
    [
      "requested extraction directory",
      (fs: FileSystem.FileSystem) => ({ ...fs, makeDirectory: () => Effect.fail(refused) }),
    ],
  ] as const) {
    it.layer(runtime(mutate), { timeout: "30 seconds" })((it) => {
      it.effect(name, () =>
        Effect.gen(function* () {
          const tool = yield* ToolInstaller;
          const requested = name === "requested extraction directory";
          yield* expectError(
            tool.extractTar("/archive", requested ? { destination: "/extract" } : {}),
            "extractFailed",
            requested ? "/extract" : "a temporary extraction directory"
          );
        })
      );
    });
  }
  it.layer(
    runtime(
      unchanged,
      successHttp,
      ChildProcessSpawner.make(() => Effect.fail(refused))
    ),
    { timeout: "30 seconds" }
  )((it) => {
    it.effect("spawn failure carries its cause and archive", () =>
      Effect.gen(function* () {
        const tool = yield* ToolInstaller;
        yield* expectError(tool.extractZip("/archive", { destination: "/extract" }), "extractFailed", "/archive");
      })
    );
  });
  for (const [name, mutate] of [
    ["staging creation", (fs: FileSystem.FileSystem) => ({ ...fs, makeTempDirectory: () => Effect.fail(refused) })],
    [
      "cache parent creation",
      (fs: FileSystem.FileSystem) => ({
        ...fs,
        makeDirectory: (path: string, options?: Parameters<FileSystem.FileSystem["makeDirectory"]>[1]) =>
          path === "/cache" ? fs.makeDirectory(path, options) : Effect.fail(refused),
      }),
    ],
    ["cache rename", (fs: FileSystem.FileSystem) => ({ ...fs, rename: () => Effect.fail(refused) })],
    ["file copy", (fs: FileSystem.FileSystem) => ({ ...fs, copyFile: () => Effect.fail(refused) })],
  ] as const) {
    it.layer(runtime(mutate), { timeout: "30 seconds" })((it) => {
      it.effect(name, () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          yield* fs.writeFileString("/source", "payload");
          const tool = yield* ToolInstaller;
          yield* expectError(tool.cacheFile("/source", "bin", "tool", "1"), "cacheFailed", "tool");
          const found = yield* tool.find("tool", "1");
          assertNone(found);
          const readFileString1 = yield* fs.readFileString("/source");
          assert.strictEqual(readFileString1, "payload");
        })
      );
    });
  }
  for (const [name, mutate] of [
    [
      "download temp creation",
      (fs: FileSystem.FileSystem) => ({ ...fs, makeTempDirectory: () => Effect.fail(refused) }),
    ],
    ["download sink", (fs: FileSystem.FileSystem) => ({ ...fs, sink: () => Sink.fail(refused) })],
  ] as const) {
    it.layer(runtime(mutate), { timeout: "30 seconds" })((it) => {
      it.effect(name, () =>
        Effect.gen(function* () {
          const tool = yield* ToolInstaller;
          const freshRetryClock = yield* TestClock.make();
          const exit = yield* settle(
            Effect.result(tool.download("https://example/tool")).pipe(
              Effect.provideService(Clock.Clock, freshRetryClock)
            ),
            freshRetryClock.adjust("10 seconds")
          );
          const result = yield* exit;
          assertFailure(
            result,
            ToolInstallerError.make({ reason: "downloadFailed", subject: "https://example/tool", cause: refused })
          );
        })
      );
    });
  }
  let transportAttempts = 0;
  const brokenHttp = HttpClient.make((request) => {
    transportAttempts += 1;
    return Effect.fail(
      new HttpClientError.HttpClientError({
        reason: new HttpClientError.TransportError({ request, cause: "offline" }),
      })
    );
  });
  it.layer(runtime(unchanged, brokenHttp), { timeout: "30 seconds" })((it) => {
    it.effect("transport errors are typed and retried to the configured limit", () =>
      Effect.gen(function* () {
        const tool = yield* ToolInstaller;
        const clock = yield* TestClock.make();
        const exit = yield* settle(
          Effect.result(tool.download("https://example/tool")).pipe(Effect.provideService(Clock.Clock, clock)),
          clock.adjust("10 seconds")
        );
        const completed = yield* exit;
        const error = Result.match(completed, {
          onFailure: (error) => error,
          onSuccess: () => assert.fail("expected a transport failure"),
        });
        assert.strictEqual(error.reason, "downloadFailed");
        assert.strictEqual(error.subject, "https://example/tool");
        assert.strictEqual(error.retryable, true);
        assert.strictEqual(transportAttempts, 3);
      })
    );
  });
});
it.effect("every unstubbed installer member dies with its member-specific diagnostic", () =>
  Effect.gen(function* () {
    const tool = ToolInstaller.makeTest();
    const operations: ReadonlyArray<readonly [string, Effect.Effect<unknown, ToolInstallerError>]> = [
      ["find", tool.find("tool", "1")],
      ["download", tool.download("url")],
      ["extractTar", tool.extractTar("archive")],
      ["extractZip", tool.extractZip("archive")],
      ["cacheDir", tool.cacheDir("source", "tool", "1")],
      ["cacheFile", tool.cacheFile("source", "bin", "tool", "1")],
      ["provisionFile", tool.provisionFile({ tool: "tool", version: "1", url: "url", binary: "bin" })],
    ];
    for (const [name, operation] of operations) {
      const exit1 = yield* Effect.exit(operation);
      assertExitFailure(
        exit1,
        Cause.die(
          UnstubbedMemberError.make({
            message: `ToolInstaller.makeTest: ${name}() was called but not stubbed — pass a \`${name}\` override.`,
          })
        )
      );
    }
  })
);
it.layer(ToolInstaller.layerTest({ find: dual(2, (_tool: string, _version: string) => Effect.succeedNone) }), {
  timeout: "30 seconds",
})((it) => {
  it.effect("layerTest provides the requested override", () =>
    Effect.gen(function* () {
      const found2 = yield* (yield* ToolInstaller).find("tool", "1");
      assertNone(found2);
    })
  );
});

for (const mode of ["root-fault", "destination-fault", "dangling-link"] as const) {
  it.layer(
    runtime((fs) => ({
      ...fs,
      realPath: Effect.fnUntraced(function* (file) {
        if (mode === "root-fault" || (mode === "destination-fault" && Str.endsWith("/bin")(file))) {
          return yield* refused;
        }
        return yield* fs.realPath(mode === "dangling-link" && Str.endsWith("/bin")(file) ? "/missing-binary" : file);
      }),
      readLink: Effect.fnUntraced(function* (file) {
        return mode === "dangling-link" && Str.endsWith("/bin")(file) ? "/missing-binary" : yield* fs.readLink(file);
      }),
    })),
    { timeout: "5 seconds" }
  )((it) => {
    it.effect(`cacheFile refuses ${mode} through the typed channel`, () =>
      Effect.gen(function* () {
        yield* expectError((yield* ToolInstaller).cacheFile("/source", "bin", "tool", "1"), "cacheFailed", "tool");
      })
    );
  });
}
