import { Git } from "@beep/git/Git";
import {
  CodexSecurityError,
  runSecurityCli,
  SECURITY_PACKAGE_VERSION,
  SECURITY_PLUGIN_VERSION,
  SecuritySourceReceipt,
  securityCommand,
  securityRuntime,
  verifySecurityBundleContract,
} from "@beep/repo-cli/test/Codex";
import { expect, it } from "@effect/vitest";
import { assertFailure, assertSome, assertSuccess } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Clock from "effect/Clock";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Command from "effect/cli/Command";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";
import * as TestConsole from "effect/testing/TestConsole";
import { NodeTestLayer } from "./support/CommandTest.ts";
import { commandArgs } from "./support/commandArgs.ts";

const runCommand = Command.runWith(securityCommand, { version: "test", renderErrors: false });
const encodeJson = S.encodeEffect(S.fromJsonString(S.Unknown));
const decodeReceipt = S.decodeEffect(S.fromJsonString(SecuritySourceReceipt));
const revision = Str.repeat(40)("a");
const handle = (output: string, exitCode = Effect.succeed(ChildProcessSpawner.ExitCode(0)), stderr = "") =>
  ChildProcessSpawner.makeHandle({
    pid: ChildProcessSpawner.ProcessId(1),
    exitCode,
    exitStatus: Effect.map(exitCode, (code): ChildProcessSpawner.ExitStatus => ({ _tag: "Exited", code })),
    isRunning: Effect.succeed(false),
    kill: () => Effect.void,
    stdin: Sink.drain,
    stdout: Stream.make(new TextEncoder().encode(output)),
    stderr: Stream.make(new TextEncoder().encode(stderr)),
    all: Stream.empty,
    getInputFd: () => Sink.drain,
    getOutputFd: () => Stream.empty,
    unref: Effect.succeed(Effect.void),
  });

// git's answer for a checkout without an `origin` remote, which the kit reads as `Option.none`.
const missingOriginHandle = handle(
  "",
  Effect.succeed(ChildProcessSpawner.ExitCode(2)),
  "error: No such remote 'origin'\n"
);

const fixture = Effect.fn("SecurityDispatchTest.fixture")(function* (
  options: {
    readonly dirty?: boolean;
    readonly exitCode?: number;
    readonly swapOutput?: boolean;
    readonly remote?: string | undefined;
    readonly missingRemote?: boolean;
  } = {}
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const repo = yield* fs.realPath(process.cwd());
  yield* fs.writeFileString(path.join(repo, "bun.lock"), "fixture");
  yield* fs.makeDirectory(path.join(repo, "src"), { recursive: true });
  const madeTempDirectoryScoped = yield* fs.makeTempDirectoryScoped();
  const home = yield* fs.realPath(madeTempDirectoryScoped);
  const output = path.join(home, "scan");
  const packageRoot = path.join(
    home,
    `.cache/beep/codex-security/${SECURITY_PACKAGE_VERSION}/node_modules/@openai/codex-security`
  );
  const cli = path.join(packageRoot, "bin/codex-security.mjs");
  yield* fs.makeDirectory(path.join(packageRoot, "bin"), { recursive: true });
  yield* fs.makeDirectory(path.join(packageRoot, "_bundled_plugin/.codex-plugin"), { recursive: true });
  yield* fs.writeFileString(cli, "fixture only; never executed");
  const argument = path.join(packageRoot, "package.json");
  const encodedJson = yield* encodeJson({ name: "@openai/codex-security", version: SECURITY_PACKAGE_VERSION });
  yield* fs.writeFileString(argument, encodedJson);
  const argument1 = path.join(packageRoot, "_bundled_plugin/.codex-plugin/plugin.json");
  const encodedJson1 = yield* encodeJson({ name: "codex-security", version: SECURITY_PLUGIN_VERSION });
  yield* fs.writeFileString(argument1, encodedJson1);
  const calls = yield* Ref.make<ReadonlyArray<ChildProcess.StandardCommand>>([]);
  // Own double: the scan spawn swaps the output directory on disk; ScriptedSpawner scripts are synchronous.
  // biome-ignore lint/plugin/no-unrecorded-spawner-double: Own double, reason above
  const spawner = ChildProcessSpawner.make(
    Effect.fnUntraced(function* (command: ChildProcess.Command) {
      if (!ChildProcess.isStandardCommand(command)) {
        return yield* Effect.die("Unexpected pipeline");
      }
      yield* Ref.update(calls, A.append(command));
      if (command.command === "git") {
        const key = A.join(commandArgs(command), " ");
        return yield* Match.value(key).pipe(
          Match.when("remote get-url origin", () =>
            Effect.succeed(
              options.missingRemote === true
                ? missingOriginHandle
                : handle(options.remote ?? "git@github.com:example/project.git\n")
            )
          ),
          Match.when("rev-parse --verify HEAD", () => Effect.succeed(handle(`${revision}\n`))),
          Match.when("status --porcelain -z", () =>
            Effect.succeed(handle(options.dirty === true ? " M src/example.ts\0" : ""))
          ),
          Match.orElse(() => Effect.die(`Unexpected git request: ${key}`))
        );
      }
      expect(command.command).toBe("node");
      expect(commandArgs(command)[0]).toBe(cli);
      if (options.swapOutput === true) {
        yield* fs.remove(output, { recursive: true });
        yield* fs.symlink(path.join(repo, "src"), output);
      }
      return handle("", Effect.succeed(ChildProcessSpawner.ExitCode(options.exitCode ?? 0)));
    })
  );
  const provide = <A2, E, R>(effect: Effect.Effect<A2, E, R>) =>
    effect.pipe(
      Effect.provideService(
        ConfigProvider.ConfigProvider,
        ConfigProvider.fromUnknown({ HOME: home, PATH: "/fixture/bin" })
      ),
      // `Git` is built over the stub spawner, so the kit's reads reach the scripted answers (W2).
      Effect.provideServiceEffect(Git, Git.make),
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner)
    );
  return { fs, path, repo, home, output, cli, packageRoot, calls, provide };
});

// The serial suite owns cwd until every test and its scoped fixture have finished.
const WorkingDirectory = Layer.effectDiscard(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const original = process.cwd();
    const directory = yield* fs.makeTempDirectoryScoped();
    yield* Effect.acquireRelease(
      Effect.sync(() => process.chdir(directory)),
      () => Effect.sync(() => process.chdir(original))
    );
  })
).pipe(Layer.provideMerge(NodeTestLayer));

it.layer(Layer.mergeAll(WorkingDirectory, TestConsole.layer), { timeout: "30 seconds" })(
  "security command dispatch",
  (it) => {
    it.effect(
      "renders the command index without runtime discovery",
      Effect.fnUntraced(function* () {
        yield* runCommand([]);
        const logLines1 = yield* TestConsole.logLines;
        expect(A.join(A.filter(logLines1, P.isString), "\n")).toContain("beep codex security scan --output-dir");
      })
    );

    it.effect("preflights a dirty target without creating scan output", () =>
      Effect.gen(function* () {
        const f = yield* fixture({ dirty: true });
        yield* f.provide(runCommand(["preflight", "--output-dir", f.output, "--max-cost", "5", "--path", "src"]));
        const exists2 = yield* f.fs.exists(f.output);
        expect(exists2).toBe(false);
        const calls = yield* Ref.get(f.calls);
        expect(A.map(calls, (call) => call.command)).toEqual(["git", "git", "git", "node"]);
        assertSome(
          O.map(A.last(calls), (call) => call.args),
          [
            f.cli,
            "scan",
            f.repo,
            "--auth",
            "chatgpt",
            "--mode",
            "standard",
            "--model",
            "gpt-6.3-astra",
            "--effort",
            "medium",
            "--output-dir",
            f.output,
            "--knowledge-base",
            f.path.join(f.repo, "docs/security/threat-model.md"),
            "--max-cost",
            "5",
            "--headless",
            "--format",
            "json",
            "--path",
            "src",
            "--dry-run",
          ]
        );
        const logLines3 = yield* TestConsole.logLines;
        expect(A.join(A.filter(logLines3, P.isString), "\n")).toContain("uncommitted changes");
      })
    );

    for (const exitCode of [0, 7]) {
      it.effect(`records source provenance and preserves scanner exit ${exitCode}`, () =>
        Effect.gen(function* () {
          const f = yield* fixture({ exitCode });
          const result = yield* f
            .provide(runCommand(["scan", "--output-dir", f.output, "--max-cost", "12", "--timeout-minutes", "2"]))
            .pipe(Effect.result);
          if (exitCode === 0) assertSuccess(result, undefined);
          else
            assertFailure(
              result,
              CodexSecurityError.make({
                message:
                  "Security CLI exited 7. Findings or incomplete coverage require review; this is not a passing scan.",
                exitCode: 7,
              })
            );
          const readFileString4 = yield* f.fs.readFileString(f.path.join(f.output, "beep-source.json"));
          const receipt = yield* decodeReceipt(readFileString4);
          expect(receipt.repository).toBe("example/project");
          expect(receipt.revision).toBe(revision);
          expect((yield* f.fs.stat(f.output)).mode & 0o777).toBe(0o700);
          expect((yield* f.fs.stat(f.path.join(f.output, "beep-source.json"))).mode & 0o777).toBe(0o600);
          const calls = yield* Ref.get(f.calls);
          const node = A.findFirst(calls, (call) => call.command === "node");
          assertSome(
            O.map(node, (call) => call.options),
            {
              cwd: f.repo,
              extendEnv: false,
              stdin: "ignore",
              stdout: "inherit",
              stderr: "inherit",
              killSignal: "SIGTERM",
              forceKillAfter: Duration.seconds(5),
              env: {
                HOME: f.home,
                PATH: "/fixture/bin",
                CODEX_SECURITY_STATE_DIR: f.path.join(f.home, ".cache/beep/codex-security/state"),
              },
            }
          );
          expect(A.some(calls, (call) => A.contains(call.args, "--dry-run"))).toBe(false);
        })
      );
    }

    for (const scenario of [
      "dirty",
      "inside",
      "existing",
      "missing-parent",
      "bad-remote",
      "missing-remote",
      "missing-runtime",
      "bad-metadata",
      "swapped",
    ]) {
      it.effect(`fails closed for ${scenario}`, () =>
        Effect.gen(function* () {
          const f = yield* fixture({
            dirty: scenario === "dirty",
            swapOutput: scenario === "swapped",
            remote: scenario === "bad-remote" ? "https://example.com/private/repo" : undefined,
            missingRemote: scenario === "missing-remote",
          });
          yield* Match.value(scenario).pipe(
            Match.when("missing-runtime", () => f.fs.remove(f.cli)),
            Match.when("bad-metadata", () => f.fs.writeFileString(f.path.join(f.packageRoot, "package.json"), "{}")),
            Match.when("existing", () => f.fs.makeDirectory(f.output)),
            Match.orElse(() => Effect.void)
          );
          const output = Match.value(scenario).pipe(
            Match.when("inside", () => f.path.join(f.repo, "output")),
            Match.when("missing-parent", () => f.path.join(f.home, "absent", "output")),
            Match.orElse(() => f.output)
          );
          const error = yield* f
            .provide(runCommand(["scan", "--output-dir", output, "--max-cost", "5"]))
            .pipe(Effect.flip);
          const messages: Record<string, string> = {
            dirty: "Commit or stash",
            inside: "outside the repository",
            existing: "new output directory",
            "missing-parent": "Security setup failed",
            "bad-remote": "credential-free GitHub slug",
            "missing-remote": "credential-free GitHub slug",
            "missing-runtime": "Install the pinned runtime",
            "bad-metadata": "metadata failed validation",
            swapped: "replaced or linked",
          };
          expect(error.message).toContain(messages[scenario]);
          const calls = yield* Ref.get(f.calls);
          expect(A.filter(calls, (call) => call.command === "node")).toHaveLength(scenario === "swapped" ? 1 : 0);
          const exists5 = yield* f.fs.exists(f.path.join(f.repo, "src/beep-source.json"));
          expect(exists5).toBe(false);
          if (scenario === "missing-runtime" || scenario === "bad-metadata") expect(calls).toHaveLength(0);
        })
      );
    }

    it.effect("times out a stalled child and releases its scoped handle", () =>
      Effect.gen(function* () {
        const f = yield* fixture();
        // This deadline owns a fresh clock; it never advances the suite clock.
        const clock = yield* TestClock.withLive(TestClock.make());
        const started = yield* Deferred.make<void>();
        const released = yield* Ref.make(false);
        // Own double: the spawn registers a release finalizer and completes the `started` Deferred.
        // biome-ignore lint/plugin/no-unrecorded-spawner-double: Own double, reason above
        const stalled = ChildProcessSpawner.make(() =>
          Effect.gen(function* () {
            yield* Effect.addFinalizer(() => Ref.set(released, true));
            yield* Deferred.succeed(started, undefined);
            return handle("", Effect.never);
          })
        );
        const execution = f.provide(
          runSecurityCli({
            args: ["scan"],
            stdout: "ignore",
            stderr: "ignore",
            timeout: Duration.seconds(1),
            timeoutMessage: "Fixture deadline exceeded.",
          }).pipe(
            Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, stalled),
            Effect.provideService(Clock.Clock, clock)
          )
        );
        const fiber = yield* execution.pipe(Effect.result, Effect.forkChild);
        yield* Deferred.await(started);
        yield* clock.adjust("1 second");
        const join6 = yield* Fiber.join(fiber);
        assertFailure(join6, CodexSecurityError.make({ message: "Fixture deadline exceeded." }));
        const got = yield* Ref.get(released);
        expect(got).toBe(true);
      })
    );

    for (const exitCode of [0, 2]) {
      it.effect(`validates a sealed export with fake upstream exit ${exitCode}`, () =>
        Effect.gen(function* () {
          const f = yield* fixture({ exitCode });
          const result = yield* f.provide(verifySecurityBundleContract(f.output)).pipe(Effect.result);
          if (exitCode === 0) assertSuccess(result, undefined);
          else
            assertFailure(
              result,
              CodexSecurityError.make({
                message: "The pinned upstream exporter rejected the sealed bundle contract. No packet was written.",
              })
            );
          const calls = yield* Ref.get(f.calls);
          expect(calls).toHaveLength(1);
          assertSome(
            O.map(A.head(calls), (call) => call.args),
            [f.cli, "export", f.output, "--export-format", "json", "--output", "-"]
          );
          assertSome(
            O.map(A.head(calls), (call) => call.options.stdout),
            "ignore"
          );
          assertSome(
            O.map(A.head(calls), (call) => call.options.stderr),
            "inherit"
          );
          const exists7 = yield* f.fs.exists(f.output);
          expect(exists7).toBe(false);
        })
      );
    }

    it.effect("rejects a missing pinned runtime without spawning", () =>
      Effect.gen(function* () {
        const f = yield* fixture();
        yield* f.fs.remove(f.cli);
        expect((yield* f.provide(securityRuntime).pipe(Effect.flip)).message).toContain(
          `@openai/codex-security@${SECURITY_PACKAGE_VERSION}`
        );
        const got8 = yield* Ref.get(f.calls);
        expect(got8).toEqual([]);
      })
    );
  }
);
