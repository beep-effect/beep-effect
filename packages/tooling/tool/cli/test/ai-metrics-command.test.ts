import { Git } from "@beep/git/Git";
import {
  AiMetricsForwarderRunResult,
  AiMetricsInstallApplyDryRunResult,
  AiMetricsInstallDoctorResult,
  AiMetricsInstallPlan,
  AiMetricsLabelQueueResult,
  AiMetricsMirrorBundleResult,
  AiMetricsOtlpExportResult,
  AiMetricsSourceDiscoveryResult,
  AiMetricsWeeklyReportResult,
} from "@beep/repo-ai-metrics";
import { aiMetricsCommand } from "@beep/repo-cli/commands/AIMetrics";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-utils";
import { A, Str } from "@beep/utils";
import { NodeServices } from "@effect/platform-node";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import { expect } from "@effect/vitest";
import { assertSome, assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as Cause from "effect/Cause";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Console from "effect/Console";
import * as Context from "effect/Context";
import * as Command from "effect/cli/Command";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Base64 from "effect/encoding/Base64";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as HttpServer from "effect/http/HttpServer";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as ChildProcess from "effect/process/ChildProcess";
import * as Result from "effect/Result";
import * as Schedule from "effect/Schedule";
import * as S from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";
import * as TestConsole from "effect/testing/TestConsole";

const temporaryDirectory = FileSystem.FileSystem.use((fs) =>
  Effect.acquireRelease(fs.makeTempDirectory(), (directory) =>
    fs.remove(directory, { recursive: true, force: true }).pipe(Effect.orDie)
  )
);

const runAiMetricsCommand = Command.runWith(aiMetricsCommand, {
  version: "0.0.0",
});
const CommandTestLayer = Layer.provideMerge(Git.layer, NodeServices.layer);
const decodeForwarderResult = S.decodeUnknownEffect(S.fromJsonString(AiMetricsForwarderRunResult));
const decodeInstallApplyDryRun = S.decodeUnknownEffect(S.fromJsonString(AiMetricsInstallApplyDryRunResult));
const decodeInstallDoctor = S.decodeUnknownEffect(S.fromJsonString(AiMetricsInstallDoctorResult));
const decodeInstallPlan = S.decodeUnknownEffect(S.fromJsonString(AiMetricsInstallPlan));
const decodeLabelQueue = S.decodeUnknownEffect(S.fromJsonString(AiMetricsLabelQueueResult));
const decodeMirrorBundle = S.decodeUnknownEffect(S.fromJsonString(AiMetricsMirrorBundleResult));
const decodeOtlpExportResult = S.decodeUnknownEffect(S.fromJsonString(AiMetricsOtlpExportResult));
const decodeSourceDiscovery = S.decodeUnknownEffect(S.fromJsonString(AiMetricsSourceDiscoveryResult));
const decodeWeeklyReport = S.decodeUnknownEffect(S.fromJsonString(AiMetricsWeeklyReportResult));
const decodeForwarderResultResult = S.decodeResult(S.fromJsonString(AiMetricsForwarderRunResult));
const decodeLabelQueueResult = S.decodeResult(S.fromJsonString(AiMetricsLabelQueueResult));
const decodeMirrorBundleResult = S.decodeResult(S.fromJsonString(AiMetricsMirrorBundleResult));
const decodeOtlpExportResultResult = S.decodeResult(S.fromJsonString(AiMetricsOtlpExportResult));
const decodeWeeklyReportResult = S.decodeResult(S.fromJsonString(AiMetricsWeeklyReportResult));
const encodeForwarderResultResult = S.encodeUnknownResult(S.fromJsonString(AiMetricsForwarderRunResult));
const encodeLabelQueueResult = S.encodeUnknownResult(S.fromJsonString(AiMetricsLabelQueueResult));
const encodeMirrorBundleResult = S.encodeUnknownResult(S.fromJsonString(AiMetricsMirrorBundleResult));
const encodeOtlpExportResultResult = S.encodeUnknownResult(S.fromJsonString(AiMetricsOtlpExportResult));
const encodeWeeklyReportResult = S.encodeUnknownResult(S.fromJsonString(AiMetricsWeeklyReportResult));
const ForwarderResultArbitrary = AiMetricsForwarderRunResult.pipe(S.toType, Arbitrary.schema);
const LabelQueueArbitrary = Arbitrary.schema(AiMetricsLabelQueueResult);
const MirrorBundleArbitrary = Arbitrary.schema(AiMetricsMirrorBundleResult);
const OtlpExportResultArbitrary = Arbitrary.schema(AiMetricsOtlpExportResult);
const WeeklyReportArbitrary = Arbitrary.schema(AiMetricsWeeklyReportResult);
const decodeUnknownJson = S.decodeUnknownEffect(S.fromJsonString(S.Unknown));
const isString = (value: unknown): value is string => typeof value === "string";
const farFutureUntilEpochMs = 4_102_444_800_000;
const isCoverageRatchetRun = Bun.env.VITEST_COVERAGE_RATCHET === "1";

const expectAiMetricsCommandFailure = Effect.fn("AIMetricsCommandTest.expectAiMetricsCommandFailure")(function* (
  args: ReadonlyArray<string>
) {
  const exit = yield* Effect.exit(runAiMetricsCommand(args));
  exit.pipe(Exit.isFailure, assertTrue);

  if (Exit.isFailure(exit)) {
    const error = Cause.squash(exit.cause);
    if (P.hasProperty(error, "message") && P.isString(error.message)) {
      return error.message;
    }

    return Cause.pretty(exit.cause);
  }

  return "";
});

type CapturedOtlpRequest = {
  readonly bodyByteLength: number;
  readonly bodyText: string;
  readonly contentType: string;
  readonly path: string;
};
const writeText = Effect.fn("AIMetricsCommandTest.writeText")(function* (filePath: string, content: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fs.makeDirectory(path.dirname(filePath), { recursive: true });
  yield* fs.writeFileString(filePath, content);
});

// `runAiMetricsForwarder` upserts the identity registry, which derives clone,
// repository, and revision identity from the filesystem and refuses a root that
// is not a git root. Every fixture repository a forwarder run touches therefore
// needs a real `.git` layout.
const seedGitRoot = Effect.fn("AIMetricsCommandTest.seedGitRoot")(function* (repoRoot: string) {
  const path = yield* Path.Path;
  yield* writeText(path.join(repoRoot, "AGENTS.md"), "# fixture\n");
  for (const args of [
    ["init", "-q"],
    ["add", "--", "AGENTS.md"],
  ]) {
    const git = yield* ChildProcess.make("git", args, { cwd: repoRoot, stdout: "ignore", stderr: "ignore" });
    const exitCode1 = yield* git.exitCode;
    expect(exitCode1).toBe(0);
  }
  yield* writeText(path.join(repoRoot, ".git/HEAD"), "ref: refs/heads/main\n");
  yield* writeText(path.join(repoRoot, ".git/refs/heads/main"), `${pipe("a", Str.repeat(40))}\n`);
  yield* writeText(
    path.join(repoRoot, ".git/config"),
    '[remote "origin"]\n\turl = git@github.com:beep-effect/beep-effect.git\n'
  );
});

const loggedText = Effect.fn("AIMetricsCommandTest.loggedText")(function* () {
  const logLines2 = yield* TestConsole.logLines;
  return pipe(logLines2, A.filter(isString), A.join("\n"));
});

const lastLoggedLine = Effect.fn("AIMetricsCommandTest.lastLoggedLine")(function* () {
  const logLines3 = yield* TestConsole.logLines;
  const last = pipe(logLines3, A.last);
  if (O.isSome(last)) {
    return last.value;
  }

  return "";
});

const withRawArchiveKeyEnv = <A, E, R>(rawArchiveKey: string, use: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
  Effect.provideService(
    ConfigProvider.ConfigProvider,
    ConfigProvider.fromUnknown({
      BEEP_AI_METRICS_RAW_ARCHIVE_KEY: rawArchiveKey,
    })
  )(use);

// Replaces the ambient provider outright, so a variable omitted here reads as
// absent no matter what the developer's shell exports.
const withProcessEnv = <A, E, R>(
  env: { readonly [key: string]: string },
  use: Effect.Effect<A, E, R>
): Effect.Effect<A, E, R> => Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown(env))(use);

const seedAiMetricsData = Effect.fn("AIMetricsCommandTest.seedAiMetricsData")(function* (tmpDir: string) {
  const path = yield* Path.Path;
  const dataRoot = path.join(tmpDir, "metrics");
  const homeDir = path.join(tmpDir, "home");
  const repoRoot = path.join(tmpDir, "repo");
  const codexRoot = path.join(homeDir, ".codex/sessions");

  yield* writeText(
    path.join(codexRoot, "codex.jsonl"),
    A.join(
      [
        '{"type":"session_meta","timestamp":"2026-05-05T10:00:00Z","payload":{"id":"s1"}}',
        '{"type":"event_msg","timestamp":"2026-05-05T10:01:00Z","payload":{"message":"SECRET_TOKEN=secret-value"}}',
      ],
      "\n"
    )
  );
  yield* writeText(path.join(repoRoot, "AGENTS.md"), "# Test agent guide\n");
  yield* seedGitRoot(repoRoot);
  yield* runAiMetricsCommand([
    "forwarder",
    "run",
    "--target",
    "local",
    "--data-root",
    dataRoot,
    "--home-dir",
    homeDir,
    "--repo-root",
    repoRoot,
    "--all",
    "--hash-salt",
    "test-salt",
    "--json",
  ]);
  const lastLoggedLine4 = yield* lastLoggedLine();
  const forwarderResult = yield* decodeForwarderResult(lastLoggedLine4);

  return { dataRoot, forwarderResult, homeDir, repoRoot };
});

const withPrependedPath = <A, E, R>(binDir: string, use: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
  Effect.acquireUseRelease(
    Effect.sync(() => {
      const previousPath = Bun.env.PATH;
      Bun.env.PATH = previousPath === undefined ? binDir : `${binDir}:${previousPath}`;
      return previousPath;
    }),
    () => use,
    (previousPath) =>
      Effect.sync(() => {
        if (previousPath === undefined) {
          delete Bun.env.PATH;
        } else {
          Bun.env.PATH = previousPath;
        }
      })
  );

const writeCommandShim = Effect.fn("AIMetricsCommandTest.writeCommandShim")(function* (
  commandName: string,
  binDir: string,
  logPath: string
) {
  const path = yield* Path.Path;
  const fs = yield* FileSystem.FileSystem;
  const shimPath = path.join(binDir, commandName);
  yield* writeText(shimPath, `#!/usr/bin/env bash\nprintf '%s\\n' '${commandName} '"$*" >> '${logPath}'\nexit 0\n`);
  yield* fs.chmod(shimPath, 0o755);
});

const withOtlpSink = <A, E, R>(
  use: (baseUrl: string, requests: ReadonlyArray<CapturedOtlpRequest>) => Effect.Effect<A, E, R>,
  responseStatus = 200
) =>
  Effect.scoped(
    Effect.gen(function* () {
      const requests: Array<CapturedOtlpRequest> = [];
      const serverContext = yield* Layer.build(NodeHttpServer.layerTest);
      const server = Context.get(serverContext, HttpServer.HttpServer);
      const baseUrl = HttpServer.formatAddress(server.address);
      yield* server.serve(
        Effect.gen(function* () {
          const request = yield* HttpServerRequest.HttpServerRequest;
          const body = yield* request.arrayBuffer;
          A.appendInPlace(requests, {
            bodyByteLength: body.byteLength,
            bodyText: new TextDecoder().decode(body),
            contentType: request.headers["content-type"] ?? "",
            path: new URL(request.url, baseUrl).pathname,
          });
          return HttpServerResponse.empty({ status: responseStatus });
        })
      );
      return yield* use(baseUrl, requests);
    })
  );

const findCapturedOtlpTraceRequest = Effect.fn("AIMetricsCommandTest.findCapturedOtlpTraceRequest")(function* (
  requests: ReadonlyArray<CapturedOtlpRequest>
) {
  const traceRequest = pipe(
    requests,
    A.findFirst((request) => request.path === "/v1/traces")
  );

  if (O.isSome(traceRequest)) {
    return traceRequest.value;
  }

  return yield* Effect.fail("OTLP trace request was not captured yet.");
});

const waitForCapturedOtlpTraceRequest = (
  requests: ReadonlyArray<CapturedOtlpRequest>
): Effect.Effect<CapturedOtlpRequest, string> =>
  findCapturedOtlpTraceRequest(requests).pipe(
    // Schedule.max continues while ANY sub-schedule continues, so pairing an infinite
    // `spaced` with `recurs` never terminates; the delay must ride on `recurs` itself.
    Effect.retry(Schedule.recurs(200).pipe(Schedule.addDelay(() => Effect.succeed(Duration.millis(25))))),
    // Requests arrive through the native HTTP server rather than the virtual test clock.
    TestClock.withLive
  );

it.layer(CommandTestLayer, { concurrent: false, timeout: "10 seconds" })("ai-metrics command", (it) => {
  it.effect.prop(
    "round-trips schema-derived report data through JSON command boundaries",
    [
      ForwarderResultArbitrary,
      LabelQueueArbitrary,
      MirrorBundleArbitrary,
      OtlpExportResultArbitrary,
      WeeklyReportArbitrary,
    ],
    ([forwarderResult, labelQueue, mirrorBundle, otlpExportResult, weeklyReport]) =>
      Effect.sync(() => {
        const encodedForwarderResult = Result.getOrThrow(encodeForwarderResultResult(forwarderResult));
        const decodedForwarderResult = Result.getOrThrow(decodeForwarderResultResult(encodedForwarderResult));
        expect(Result.getOrThrow(encodeForwarderResultResult(decodedForwarderResult))).toBe(encodedForwarderResult);

        const encodedLabelQueue = Result.getOrThrow(encodeLabelQueueResult(labelQueue));
        const decodedLabelQueue = Result.getOrThrow(decodeLabelQueueResult(encodedLabelQueue));
        expect(Result.getOrThrow(encodeLabelQueueResult(decodedLabelQueue))).toBe(encodedLabelQueue);

        const encodedMirrorBundle = Result.getOrThrow(encodeMirrorBundleResult(mirrorBundle));
        const decodedMirrorBundle = Result.getOrThrow(decodeMirrorBundleResult(encodedMirrorBundle));
        expect(Result.getOrThrow(encodeMirrorBundleResult(decodedMirrorBundle))).toBe(encodedMirrorBundle);

        const encodedOtlpExportResult = Result.getOrThrow(encodeOtlpExportResultResult(otlpExportResult));
        const decodedOtlpExportResult = Result.getOrThrow(decodeOtlpExportResultResult(encodedOtlpExportResult));
        expect(Result.getOrThrow(encodeOtlpExportResultResult(decodedOtlpExportResult))).toBe(encodedOtlpExportResult);

        const encodedWeeklyReport = Result.getOrThrow(encodeWeeklyReportResult(weeklyReport));
        const decodedWeeklyReport = Result.getOrThrow(decodeWeeklyReportResult(encodedWeeklyReport));
        expect(Result.getOrThrow(encodeWeeklyReportResult(decodedWeeklyReport))).toBe(encodedWeeklyReport);
      }),
    { arbitrary: fcRuns(25) }
  );

  it.effect("emits ingest JSON without raw local paths or Claude private identifiers", () =>
    Effect.flatMap(temporaryDirectory, (tmpDir) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const inputPath = path.join(tmpDir, "claude.jsonl");
        yield* writeText(
          inputPath,
          A.join(
            [
              '{"sessionId":"claude-private-session","cwd":"/private/repo/path","timestamp":"2026-05-05T11:00:00Z","message":{"role":"user"}}',
              '{"type":"sk-private-event-name","timestamp":"2026-05-05T11:01:00Z","message":{"role":"assistant"}}',
            ],
            "\n"
          )
        );

        yield* runAiMetricsCommand([
          "ingest",
          "--source",
          "claude",
          "--input",
          inputPath,
          "--hash-salt",
          "test-salt",
          "--json",
        ]);

        const output = yield* loggedText();
        expect(output).toContain("sourcePathHash");
        expect(output).toContain("message");
        expect(output).not.toContain(tmpDir);
        expect(output).not.toContain(inputPath);
        expect(output).not.toContain("claude-private-session");
        expect(output).not.toContain("sk-private-event-name");
        expect(output).not.toContain("/private/repo/path");
      })
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("does not expose input paths when ingest cannot read transcript input", () =>
    Effect.flatMap(temporaryDirectory, (tmpDir) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const inputPath = path.join(tmpDir, "private-missing-codex.jsonl");

        const output = yield* expectAiMetricsCommandFailure([
          "ingest",
          "--source",
          "codex",
          "--input",
          inputPath,
          "--hash-salt",
          "test-salt",
          "--json",
        ]);

        expect(output).toContain("Failed to read transcript input.");
        expect(output).not.toContain(inputPath);
        expect(output).not.toContain(tmpDir);
      })
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("requires a hash salt secret reference for non-local install previews", () =>
    Effect.flatMap(temporaryDirectory, () =>
      Effect.gen(function* () {
        const output = yield* expectAiMetricsCommandFailure(["install", "preview", "--target", "dankserver"]);

        expect(output).toContain("hash-salt-secret-ref");
      })
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("emits dankserver install preview JSON with a hash salt secret reference", () =>
    Effect.flatMap(temporaryDirectory, () =>
      Effect.gen(function* () {
        yield* runAiMetricsCommand([
          "install",
          "preview",
          "--target",
          "dankserver",
          "--hash-salt-secret-ref",
          "op://TBK/ai-metrics/hash-salt",
          "--raw-archive-key-secret-ref",
          "op://TBK/ai-metrics/raw-archive-key",
          "--json",
        ]);

        const output = yield* loggedText();
        expect(output).toContain("dankserver");
        expect(output).toContain("hashSaltSecretRef");
        expect(output).toContain("op://TBK/ai-metrics/hash-salt");
        expect(output).toContain("rawArchiveKeySecretRef");
        expect(output).toContain("op://TBK/ai-metrics/raw-archive-key");
      })
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("resolves the forwarder timer Bun shim, fallback, and explicit pin", () =>
    Effect.flatMap(
      temporaryDirectory,
      Effect.fn(function* (home) {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const shim = path.join(home, ".local/share/mise/shims/bun");
        const render = Effect.fn(
          function* (flags: ReadonlyArray<string>) {
            yield* runAiMetricsCommand([
              "forwarder",
              "timer",
              "--target",
              "local",
              "--data-root",
              path.join(home, "metrics"),
              ...flags,
            ]).pipe(Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ HOME: home })));
            return yield* loggedText();
          },
          Effect.provideServiceEffect(Console.Console, TestConsole.make)
        );
        const render5 = yield* render([]);
        expect(render5).toContain(process.execPath);
        yield* writeText(shim, "");
        yield* fs.chmod(shim, 0o755);
        const render6 = yield* render([]);
        expect(render6).toContain(shim);
        const render7 = yield* render(["--bun-path", "~/tools/bun"]);
        expect(render7).toContain(path.join(home, "tools/bun"));
      })
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("reads HOME only for the default Bun probe and a ~/ pin when rendering the forwarder timer", () =>
    Effect.flatMap(
      temporaryDirectory,
      Effect.fn(
        function* (home) {
          const path = yield* Path.Path;
          const timerArgs = ["forwarder", "timer", "--target", "local", "--data-root", path.join(home, "metrics")];
          const withEnvironment = (environment: Record<string, string>) =>
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown(environment));
          // The default probe and a `~/` pin both need HOME.
          for (const flags of [[], ["--bun-path", "~/tools/bun"]]) {
            const missingHome = yield* Effect.flip(
              runAiMetricsCommand([...timerArgs, ...flags]).pipe(withEnvironment({}))
            );
            expect(missingHome).toMatchObject({
              _tag: "AiMetricsCommandError",
              message: expect.stringContaining("HOME is not set"),
            });
          }
          // An absolute pin renders with no HOME at all (sanitized containers, CI).
          yield* runAiMetricsCommand([...timerArgs, "--bun-path", "/opt/bun 1/bin/bun"]).pipe(withEnvironment({}));
          const loggedText8 = yield* loggedText();
          expect(loggedText8).toContain("/opt/bun 1/bin/bun");
          const unsafePin = yield* Effect.flip(
            runAiMetricsCommand([...timerArgs, "--bun-path", '/opt/"bun"/bin/bun']).pipe(
              withEnvironment({ HOME: home })
            )
          );
          expect(unsafePin).toMatchObject({
            _tag: "AiMetricsCommandError",
            message: expect.stringContaining("Invalid forwarder timer Bun executable path"),
          });
        },
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      )
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("renders a bounded dankserver forwarder timer command", () =>
    Effect.flatMap(temporaryDirectory, (tmpDir) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        yield* runAiMetricsCommand([
          "forwarder",
          "timer",
          "--target",
          "dankserver",
          "--data-root",
          path.join(tmpDir, "metrics"),
          "--hash-salt-secret-ref",
          "op://TBK/ai-metrics/hash-salt",
          "--raw-archive-key-secret-ref",
          "op://TBK/ai-metrics/raw-archive-key",
          "--json",
        ]);

        const output = yield* loggedText();
        expect(output).toContain("--max-file-bytes");
        expect(output).toContain("8388608");
        expect(output).toContain("--max-files");
        expect(output).toContain("5");
        expect(output).toContain("--parquet-mode");
        expect(output).toContain("none");
        expect(output).toContain("OnUnitInactiveSec=30m");
        expect(output).toContain("uses the resolved Bun executable");
        expect(output).toContain("packages/tooling/tool/cli/src/bin.ts");
        expect(output).toContain("ai-metrics");
        expect(output).toContain("forwarder");
        expect(output).toContain("--otlp");
        expect(output).toContain("--otlp-base-url");
        expect(output).toContain("beep-ai-metrics-forwarder.timer");
        expect(output).not.toContain("--max-files 200");
      })
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  // These five pin the data-root precedence introduced by the storage cutover:
  // `--data-root` -> `BEEP_AI_METRICS_DATA_ROOT` -> `${XDG_STATE_HOME:-$HOME/.local/state}/beep/ai-metrics`,
  // plus the absolute-path law on anything rendered into a systemd unit.
  it.effect("resolves the data root from BEEP_AI_METRICS_DATA_ROOT when --data-root is absent", () =>
    Effect.flatMap(temporaryDirectory, (tmpDir) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const envDataRoot = path.join(tmpDir, "env-root");

        yield* withProcessEnv(
          { BEEP_AI_METRICS_DATA_ROOT: envDataRoot },
          runAiMetricsCommand(["install", "plan", "--target", "local", "--json"])
        );

        const lastLoggedLine9 = yield* lastLoggedLine();
        const plan = yield* decodeInstallPlan(lastLoggedLine9);
        expect(plan.storage.dataRoot).toBe(envDataRoot);
      })
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("prefers --data-root over BEEP_AI_METRICS_DATA_ROOT", () =>
    Effect.flatMap(temporaryDirectory, (tmpDir) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const flagDataRoot = path.join(tmpDir, "flag-root");

        yield* withProcessEnv(
          { BEEP_AI_METRICS_DATA_ROOT: path.join(tmpDir, "env-root") },
          runAiMetricsCommand(["install", "plan", "--target", "local", "--data-root", flagDataRoot, "--json"])
        );

        const lastLoggedLine10 = yield* lastLoggedLine();
        const plan = yield* decodeInstallPlan(lastLoggedLine10);
        expect(plan.storage.dataRoot).toBe(flagDataRoot);
      })
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("falls back to the XDG state store when neither the flag nor the environment supplies a data root", () =>
    Effect.flatMap(temporaryDirectory, (tmpDir) =>
      Effect.gen(function* () {
        yield* withProcessEnv(
          { HOME: tmpDir },
          runAiMetricsCommand(["install", "plan", "--target", "local", "--json"])
        );

        const lastLoggedLine11 = yield* lastLoggedLine();
        const plan = yield* decodeInstallPlan(lastLoggedLine11);
        expect(plan.storage.dataRoot).toBe(`${tmpDir}/.local/state/beep/ai-metrics`);
        expect(plan.storage.dataRoot).not.toContain(".beep/ai-metrics");
      })
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  // `XDG_STATE_HOME` alone fully determines the root, so resolution must never reach for `HOME`.
  // Reading it eagerly would fail this shape — a container or a systemd unit with a state home but
  // no home directory — even though there is nothing left to resolve.
  it.effect("resolves the XDG state store from XDG_STATE_HOME alone when HOME is absent", () =>
    Effect.flatMap(temporaryDirectory, (tmpDir) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const stateHome = path.join(tmpDir, "state");

        yield* withProcessEnv(
          { XDG_STATE_HOME: stateHome },
          runAiMetricsCommand(["install", "plan", "--target", "local", "--json"])
        );

        const lastLoggedLine12 = yield* lastLoggedLine();
        const plan = yield* decodeInstallPlan(lastLoggedLine12);
        expect(plan.storage.dataRoot).toBe(`${stateHome}/beep/ai-metrics`);
      })
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("refuses to render forwarder timer units for a relative data root", () =>
    Effect.flatMap(temporaryDirectory, () =>
      Effect.gen(function* () {
        const message = yield* expectAiMetricsCommandFailure([
          "forwarder",
          "timer",
          "--target",
          "dankserver",
          "--data-root",
          ".beep/ai-metrics",
          "--hash-salt-secret-ref",
          "op://TBK/ai-metrics/hash-salt",
          "--raw-archive-key-secret-ref",
          "op://TBK/ai-metrics/raw-archive-key",
        ]);

        expect(message).toContain("absolute");
        const loggedText13 = yield* loggedText();
        expect(loggedText13).toBe("");
      })
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("renders forwarder timer units with an absolute data root and status path", () =>
    Effect.flatMap(temporaryDirectory, (tmpDir) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const dataRoot = path.join(tmpDir, "metrics");

        yield* runAiMetricsCommand([
          "forwarder",
          "timer",
          "--target",
          "dankserver",
          "--data-root",
          dataRoot,
          "--hash-salt-secret-ref",
          "op://TBK/ai-metrics/hash-salt",
          "--raw-archive-key-secret-ref",
          "op://TBK/ai-metrics/raw-archive-key",
        ]);

        const output = yield* loggedText();
        expect(output).toContain("ExecStart=");
        expect(output).toContain("--data-root");
        expect(output).toContain(dataRoot);
        expect(output).toContain(`${dataRoot}/forwarder/status/latest.json`);
        expect(output).not.toContain(".beep/ai-metrics");
      })
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("renders a dedicated local Phoenix compose target", () =>
    Effect.flatMap(temporaryDirectory, () =>
      Effect.gen(function* () {
        yield* runAiMetricsCommand(["install", "compose", "--target", "local", "--json"]);

        const output = yield* loggedText();
        expect(output).toContain("arizephoenix/phoenix:latest");
        expect(output).toContain("127.0.0.1:6006:6006");
        expect(output).toContain("beep-ai-metrics-phoenix");
      })
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("emits typed install plan JSON", () =>
    Effect.flatMap(temporaryDirectory, () =>
      Effect.gen(function* () {
        yield* runAiMetricsCommand(["install", "plan", "--target", "local", "--json"]);

        const lastLoggedLine14 = yield* lastLoggedLine();
        const plan = yield* decodeInstallPlan(lastLoggedLine14);
        expect(plan.target).toBe("local");
        expect(plan.dryRunOnly).toBe(true);
        expect(plan.steps).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              stepId: "backend.phoenix.plan",
            }),
          ])
        );
      })
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("runs install doctor with one source and missing-source warnings", () =>
    Effect.flatMap(temporaryDirectory, (tmpDir) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const homeDir = path.join(tmpDir, "home");
        const repoRoot = path.join(tmpDir, "repo");
        yield* writeText(
          path.join(homeDir, ".codex/sessions/2026/05/05/codex-session.jsonl"),
          '{"type":"session_meta","timestamp":"2026-05-05T10:00:00Z"}\n'
        );

        yield* runAiMetricsCommand([
          "install",
          "doctor",
          "--target",
          "local",
          "--repo-root",
          repoRoot,
          "--home-dir",
          homeDir,
          "--all",
          "--hash-salt",
          "test-salt",
          "--json",
        ]);

        const lastLoggedLine15 = yield* lastLoggedLine();
        const doctor = yield* decodeInstallDoctor(lastLoggedLine15);
        const output = yield* loggedText();
        expect(doctor.status).toBe("warning");
        expect(doctor.availableSourceCount).toBe(1);
        expect(output).not.toContain(tmpDir);
      })
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("fails install doctor when no local sources are available", () =>
    Effect.flatMap(temporaryDirectory, (tmpDir) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const homeDir = path.join(tmpDir, "home");
        const repoRoot = path.join(tmpDir, "repo");

        const exit = yield* Effect.exit(
          runAiMetricsCommand([
            "install",
            "doctor",
            "--target",
            "local",
            "--repo-root",
            repoRoot,
            "--home-dir",
            homeDir,
            "--all",
            "--json",
          ])
        );

        const lastLoggedLine16 = yield* lastLoggedLine();
        const doctor = yield* decodeInstallDoctor(lastLoggedLine16);
        exit.pipe(Exit.isFailure, assertTrue);
        expect(doctor.status).toBe("failed");
        expect(doctor.availableSourceCount).toBe(0);
      })
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("dry-runs dankserver install apply without remote mutation", () =>
    Effect.flatMap(temporaryDirectory, () =>
      Effect.gen(function* () {
        yield* runAiMetricsCommand([
          "install",
          "apply",
          "--target",
          "dankserver",
          "--hash-salt-secret-ref",
          "op://TBK/ai-metrics/hash-salt",
          "--raw-archive-key-secret-ref",
          "op://TBK/ai-metrics/raw-archive-key",
          "--dry-run",
          "--json",
        ]);

        const lastLoggedLine17 = yield* lastLoggedLine();
        const result = yield* decodeInstallApplyDryRun(lastLoggedLine17);
        expect(result.target).toBe("dankserver");
        expect(result.dryRun).toBe(true);
        expect(result.plan.steps).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              command:
                "cd packages/tooling/infra/infra-hosts && op run -- bunx alchemy plan --stage prod --env-file /dev/null",
              stepId: "backend.phoenix.plan",
            }),
          ])
        );
      })
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("refuses install apply without dry-run in P5a", () =>
    Effect.flatMap(temporaryDirectory, () =>
      Effect.gen(function* () {
        const output = yield* expectAiMetricsCommandFailure(["install", "apply", "--target", "local"]);

        expect(output).toContain("dry-run-only");
      })
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("emits config snapshot JSON for repo-owned agent files", () =>
    Effect.flatMap(temporaryDirectory, (tmpDir) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        yield* writeText(path.join(tmpDir, "AGENTS.md"), "root guide\n");
        yield* writeText(path.join(tmpDir, ".codex/config.toml"), 'model = "gpt-5"\n');
        yield* writeText(path.join(tmpDir, ".repos/effect-v4/AGENTS.md"), "vendored guide\n");

        yield* runAiMetricsCommand(["config", "snapshot", "--repo-root", tmpDir, "--json"]);

        const output = yield* loggedText();
        expect(output).toContain("configHash");
        expect(output).toContain("AGENTS.md");
        expect(output).not.toContain(".repos/effect-v4/AGENTS.md");
      })
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("does not expose repo paths when config snapshot cannot read an agent file", () =>
    Effect.flatMap(temporaryDirectory, (tmpDir) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const agentPath = path.join(tmpDir, "AGENTS.md");
        yield* writeText(agentPath, "root guide\n");
        yield* fs.chmod(agentPath, 0o000);

        const output = yield* expectAiMetricsCommandFailure(["config", "snapshot", "--repo-root", tmpDir, "--json"]);

        expect(output).toContain("Failed to read config snapshot file.");
        expect(output).not.toContain(agentPath);
        expect(output).not.toContain(tmpDir);
      })
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("emits privacy check JSON without raw transcript text", () =>
    Effect.flatMap(temporaryDirectory, (tmpDir) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const inputPath = path.join(tmpDir, "codex.jsonl");
        yield* writeText(
          inputPath,
          A.join(
            [
              '{"type":"user_message","timestamp":"2026-05-05T12:00:00Z","message":"ship the private plan","OPENAI_API_KEY":"sk-privatefixture"}',
              '{"type":"assistant_message","timestamp":"2026-05-05T12:01:00Z","content":"private implementation details"}',
            ],
            "\n"
          )
        );

        yield* runAiMetricsCommand([
          "privacy",
          "check",
          "--source",
          "codex",
          "--input",
          inputPath,
          "--hash-salt",
          "test-salt",
          "--json",
        ]);

        const output = yield* loggedText();
        expect(output).toContain("hashSaltStatus");
        expect(output).toContain("provided");
        expect(output).not.toContain("ship the private plan");
        expect(output).not.toContain("private implementation details");
        expect(output).not.toContain("sk-privatefixture");
        expect(output).not.toContain(tmpDir);
      })
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("does not expose input paths when privacy check cannot inspect input", () =>
    Effect.flatMap(temporaryDirectory, (tmpDir) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const inputPath = path.join(tmpDir, "private-missing-codex.jsonl");

        const output = yield* expectAiMetricsCommandFailure([
          "privacy",
          "check",
          "--source",
          "codex",
          "--input",
          inputPath,
          "--hash-salt",
          "test-salt",
          "--json",
        ]);

        expect(output).toContain("Failed to inspect privacy input.");
        expect(output).not.toContain(inputPath);
        expect(output).not.toContain(tmpDir);
      })
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("discovers local sources without exposing private paths or OpenClaw secrets", () =>
    Effect.flatMap(temporaryDirectory, (tmpDir) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const homeDir = path.join(tmpDir, "home");
        const repoRoot = path.join(tmpDir, "repo");
        const claudeProjectName = pipe(repoRoot, Str.replace(/[/\\]/gu, "-"));
        const openClawUnitPath = path.join(homeDir, ".config/systemd/user/openclaw-gateway.service");

        yield* writeText(
          path.join(homeDir, ".codex/sessions/2026/05/05/codex-session.jsonl"),
          '{"type":"session_meta","timestamp":"2026-05-05T10:00:00Z"}\n'
        );
        yield* writeText(
          path.join(homeDir, ".codex/sessions/2026/05/05/oversized-codex-session.jsonl"),
          `{"type":"session_meta","timestamp":"2026-05-05T10:01:00Z","payload":"${pipe("x", Str.repeat(256))}"}\n`
        );
        yield* writeText(
          path.join(homeDir, ".claude/projects", claudeProjectName, "claude-session.jsonl"),
          '{"sessionId":"claude-session","timestamp":"2026-05-05T11:00:00Z"}\n'
        );
        yield* writeText(openClawUnitPath, "[Service]\nEnvironment=OPENCLAW_GATEWAY_TOKEN=super-secret-token\n");

        yield* runAiMetricsCommand([
          "sources",
          "discover",
          "--repo-root",
          repoRoot,
          "--home-dir",
          homeDir,
          "--openclaw-unit",
          openClawUnitPath,
          "--all",
          "--hash-salt",
          "test-salt",
          "--max-file-bytes",
          "128",
          "--json",
        ]);

        const lastLoggedLine18 = yield* lastLoggedLine();
        const result = yield* decodeSourceDiscovery(lastLoggedLine18);
        const codex = pipe(
          result.sources,
          A.findFirst((source) => source.sourceKind === "codex")
        );
        const output = yield* loggedText();
        assertSome(result.maxFileBytes, 128);
        codex.pipe(O.isSome, assertTrue);
        if (O.isSome(codex)) {
          expect(codex.value.fileCount).toBe(1);
          expect(codex.value.files[0]?.sizeBytes).toBeLessThanOrEqual(128);
          expect(codex.value.sizeExcludedFileCount).toBe(1);
        }
        expect(output).toContain("gateway_metadata");
        expect(output).toContain("provided");
        expect(output).not.toContain(tmpDir);
        expect(output).not.toContain("super-secret-token");
      })
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("runs durable local forwarder without exposing raw transcript text", () =>
    Effect.flatMap(temporaryDirectory, (tmpDir) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const homeDir = path.join(tmpDir, "home");
        const repoRoot = path.join(tmpDir, "repo");
        const dataRoot = path.join(tmpDir, "metrics");
        const rawArchiveKey = Base64.encode(new Uint8Array(32).fill(11));

        yield* writeText(
          path.join(homeDir, ".codex/sessions/codex-session.jsonl"),
          A.join(
            [
              '{"type":"session_meta","timestamp":"2026-05-05T10:00:00Z"}',
              '{"type":"event_msg","timestamp":"2026-05-05T10:01:00Z","payload":{"message":"private-forwarder-secret"}}',
            ],
            "\n"
          )
        );
        yield* writeText(path.join(repoRoot, "AGENTS.md"), "root guide\n");
        yield* seedGitRoot(repoRoot);

        yield* withRawArchiveKeyEnv(
          rawArchiveKey,
          runAiMetricsCommand([
            "forwarder",
            "run",
            "--repo-root",
            repoRoot,
            "--home-dir",
            homeDir,
            "--data-root",
            dataRoot,
            "--all",
            "--hash-salt",
            "test-salt",
            "--json",
          ])
        );

        const output = yield* loggedText();
        expect(output).toContain("sourceFileCount");
        expect(output).toContain("archiveObjectCount");
        expect(output).toContain("turnCount");
        expect(output).not.toContain("private-forwarder-secret");
        expect(output).not.toContain(rawArchiveKey);
      })
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("emits retention enforcement summary for forwarder run JSON", () =>
    Effect.flatMap(temporaryDirectory, (tmpDir) =>
      withRawArchiveKeyEnv(
        Base64.encode(new Uint8Array(32).fill(13)),
        Effect.gen(function* () {
          const path = yield* Path.Path;
          const fs = yield* FileSystem.FileSystem;
          const homeDir = path.join(tmpDir, "home");
          const repoRoot = path.join(tmpDir, "repo");
          const dataRoot = path.join(tmpDir, "metrics");

          yield* writeText(
            path.join(homeDir, ".codex/sessions/codex-session.jsonl"),
            A.join(
              [
                '{"type":"session_meta","timestamp":"2026-05-05T10:00:00Z"}',
                '{"type":"event_msg","timestamp":"2026-05-05T10:01:00Z","payload":{"message":"private-forwarder-retention-secret"}}',
              ],
              "\n"
            )
          );
          yield* writeText(path.join(repoRoot, "AGENTS.md"), "root guide\n");
          yield* seedGitRoot(repoRoot);

          yield* runAiMetricsCommand([
            "forwarder",
            "run",
            "--repo-root",
            repoRoot,
            "--home-dir",
            homeDir,
            "--data-root",
            dataRoot,
            "--all",
            "--hash-salt",
            "test-salt",
            "--retention-enforce",
            "--max-snapshot-exports",
            "0",
            "--json",
          ]);

          const output = yield* lastLoggedLine();
          const json = yield* decodeUnknownJson(output);
          expect(json).toEqual(
            expect.objectContaining({
              retentionEnforcement: expect.objectContaining({
                deletedDerivedExportCount: 1,
                dryRun: false,
                keptDerivedExportCount: 0,
                maxSnapshotExports: 0,
              }),
            })
          );
          expect(output).not.toContain("private-forwarder-retention-secret");
          const readDirectory19 = yield* fs.readDirectory(path.join(dataRoot, "derived/parquet"));
          expect(A.filter(readDirectory19, (entry) => Str.startsWith("forwarder-")(entry))).toEqual([]);
        })
      )
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect.skipIf(isCoverageRatchetRun)(
    "runs forwarder with derived OTLP export status without exposing raw transcript text",
    () =>
      withOtlpSink((otlpBaseUrl, requests) =>
        Effect.flatMap(temporaryDirectory, (tmpDir) =>
          Effect.gen(function* () {
            const path = yield* Path.Path;
            const homeDir = path.join(tmpDir, "home");
            const repoRoot = path.join(tmpDir, "repo");
            const dataRoot = path.join(tmpDir, "metrics");
            const rawArchiveKey = Base64.encode(new Uint8Array(32).fill(23));

            yield* writeText(
              path.join(homeDir, ".codex/sessions/codex-session.jsonl"),
              A.join(
                [
                  '{"type":"session_meta","timestamp":"2026-05-05T10:00:00Z"}',
                  '{"type":"tool_result","timestamp":"2026-05-05T10:01:00Z","message":"private-forwarder-otlp-secret"}',
                ],
                "\n"
              )
            );
            yield* writeText(path.join(repoRoot, "AGENTS.md"), "root guide\n");
            yield* seedGitRoot(repoRoot);

            yield* withRawArchiveKeyEnv(
              rawArchiveKey,
              runAiMetricsCommand([
                "forwarder",
                "run",
                "--repo-root",
                repoRoot,
                "--home-dir",
                homeDir,
                "--data-root",
                dataRoot,
                "--all",
                "--hash-salt",
                "test-salt",
                "--otlp",
                "--otlp-base-url",
                otlpBaseUrl,
                "--json",
              ])
            );

            const resultJson = yield* lastLoggedLine();
            const result = yield* decodeForwarderResult(resultJson);
            const otlpExport = result.otlpExport;
            const traceRequest = yield* waitForCapturedOtlpTraceRequest(requests);

            otlpExport.pipe(O.isSome, assertTrue);
            if (O.isSome(otlpExport)) {
              expect(otlpExport.value.status).toBe("exported");
              if (otlpExport.value.status === "exported") {
                expect(otlpExport.value.endpointTraceUrl).toBe(`${otlpBaseUrl}/v1/traces`);
                expect(otlpExport.value.ingestRunId).toBe(result.ingestRunId);
                expect(otlpExport.value.spanCount).toBeGreaterThan(0);
                expect(otlpExport.value.sessionSpanCount).toBeGreaterThan(0);
                expect(otlpExport.value.turnSpanCount).toBeGreaterThan(0);
              }
            }
            expect(traceRequest.contentType).toContain("application/x-protobuf");
            expect(traceRequest.bodyByteLength).toBeGreaterThan(0);
            expect(traceRequest.bodyText).not.toContain("private-forwarder-otlp-secret");
            expect(traceRequest.bodyText).not.toContain(tmpDir);
            expect(resultJson).not.toContain("private-forwarder-otlp-secret");
            expect(resultJson).not.toContain(rawArchiveKey);
          })
        )
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect.skipIf(isCoverageRatchetRun)(
    "keeps forwarder successful when derived OTLP export reports a sanitized failure",
    () =>
      withOtlpSink(
        (otlpBaseUrl) =>
          Effect.flatMap(temporaryDirectory, (tmpDir) =>
            Effect.gen(function* () {
              const path = yield* Path.Path;
              const homeDir = path.join(tmpDir, "home");
              const repoRoot = path.join(tmpDir, "repo");
              const dataRoot = path.join(tmpDir, "metrics");
              const rawArchiveKey = Base64.encode(new Uint8Array(32).fill(29));

              yield* writeText(
                path.join(homeDir, ".codex/sessions/codex-session.jsonl"),
                A.join(
                  [
                    '{"type":"session_meta","timestamp":"2026-05-05T10:00:00Z"}',
                    '{"type":"event_msg","timestamp":"2026-05-05T10:01:00Z","message":"private-forwarder-failed-otlp"}',
                  ],
                  "\n"
                )
              );
              yield* writeText(path.join(repoRoot, "AGENTS.md"), "root guide\n");
              yield* seedGitRoot(repoRoot);

              yield* withRawArchiveKeyEnv(
                rawArchiveKey,
                runAiMetricsCommand([
                  "forwarder",
                  "run",
                  "--repo-root",
                  repoRoot,
                  "--home-dir",
                  homeDir,
                  "--data-root",
                  dataRoot,
                  "--all",
                  "--hash-salt",
                  "test-salt",
                  "--otlp",
                  "--otlp-base-url",
                  otlpBaseUrl,
                  "--json",
                ])
              );

              const resultJson = yield* lastLoggedLine();
              const result = yield* decodeForwarderResult(resultJson);
              const otlpExport = result.otlpExport;
              const errorLines20 = yield* TestConsole.errorLines;
              const errorOutput = pipe(errorLines20, A.filter(isString), A.join("\n"));

              expect(result.sourceFileCount).toBe(1);
              expect(result.turnCount).toBeGreaterThan(0);
              otlpExport.pipe(O.isSome, assertTrue);
              if (O.isSome(otlpExport)) {
                expect(otlpExport.value.status).toBe("failed");
                if (otlpExport.value.status === "failed") {
                  expect(otlpExport.value.endpointTraceUrl).toBe(`${otlpBaseUrl}/v1/traces`);
                  expect(otlpExport.value.ingestRunId).toBe(result.ingestRunId);
                  expect(otlpExport.value.message).toContain("OTLP export did not complete after the forwarder run.");
                  expect(otlpExport.value.message).toContain("Pending spans remain uncheckpointed for retry.");
                  expect(otlpExport.value.message).not.toContain("did not accept the exported spans");
                  expect(otlpExport.value.message).not.toContain("private-forwarder-failed-otlp");
                  expect(otlpExport.value.message).not.toContain(tmpDir);
                }
              }
              expect(errorOutput).toContain("OTLP export failed after forwarder run");
              expect(errorOutput).toContain("OTLP export did not complete after the forwarder run.");
              expect(errorOutput).not.toContain("did not accept the exported spans");
              expect(errorOutput).not.toContain("private-forwarder-failed-otlp");
              expect(errorOutput).not.toContain(tmpDir);
              expect(resultJson).not.toContain("did not accept the exported spans");
              expect(resultJson).not.toContain("private-forwarder-failed-otlp");
              expect(resultJson).not.toContain(rawArchiveKey);
            })
          ),
        500
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("does not expose raw source paths or archive keys on forwarder read failures", () =>
    Effect.flatMap(temporaryDirectory, (tmpDir) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const homeDir = path.join(tmpDir, "home");
        const repoRoot = path.join(tmpDir, "repo");
        const dataRoot = path.join(tmpDir, "metrics");
        const rawArchiveKey = Base64.encode(new Uint8Array(32).fill(13));
        const sourcePath = path.join(homeDir, ".codex/sessions/private-source.jsonl");

        yield* writeText(sourcePath, '{"type":"event_msg","timestamp":"2026-05-05T10:01:00Z"}');
        yield* fs.chmod(sourcePath, 0o000);
        yield* writeText(path.join(repoRoot, "AGENTS.md"), "root guide\n");
        yield* seedGitRoot(repoRoot);

        const output = yield* withRawArchiveKeyEnv(
          rawArchiveKey,
          expectAiMetricsCommandFailure([
            "forwarder",
            "run",
            "--repo-root",
            repoRoot,
            "--home-dir",
            homeDir,
            "--data-root",
            dataRoot,
            "--all",
            "--hash-salt",
            "test-salt",
            "--json",
          ])
        );

        expect(output).toContain("Failed to read AI metrics codex source file");
        expect(output).not.toContain(sourcePath);
        expect(output).not.toContain(tmpDir);
        expect(output).not.toContain(rawArchiveKey);
      })
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect(
    "runs the scriptable P4 label, benchmark, and weekly report workflow",
    () =>
      Effect.flatMap(temporaryDirectory, (tmpDir) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const homeDir = path.join(tmpDir, "home");
          const repoRoot = path.join(tmpDir, "repo");
          const dataRoot = path.join(tmpDir, "metrics");
          const rawArchiveKey = Base64.encode(new Uint8Array(32).fill(19));

          yield* writeText(
            path.join(homeDir, ".codex/sessions/codex-session.jsonl"),
            A.join(
              [
                '{"type":"session_meta","timestamp":"2026-05-05T10:00:00Z"}',
                '{"type":"event_msg","timestamp":"2026-05-05T10:01:00Z","message":"private-cli-report-text"}',
              ],
              "\n"
            )
          );
          yield* writeText(path.join(repoRoot, "AGENTS.md"), "root guide\n");
          yield* seedGitRoot(repoRoot);

          yield* withRawArchiveKeyEnv(
            rawArchiveKey,
            runAiMetricsCommand([
              "forwarder",
              "run",
              "--repo-root",
              repoRoot,
              "--home-dir",
              homeDir,
              "--data-root",
              dataRoot,
              "--all",
              "--hash-salt",
              "test-salt",
              "--json",
            ])
          );
          const lastLoggedLine21 = yield* lastLoggedLine();
          const forwarder = yield* decodeForwarderResult(lastLoggedLine21);

          yield* runAiMetricsCommand([
            "label",
            "queue",
            "--data-root",
            dataRoot,
            "--since",
            "0",
            "--until",
            String(farFutureUntilEpochMs),
            "--json",
          ]);
          const lastLoggedLine22 = yield* lastLoggedLine();
          const queue = yield* decodeLabelQueue(lastLoggedLine22);
          const firstTask = A.head(queue.items);
          firstTask.pipe(O.isSome, assertTrue);
          if (O.isNone(firstTask)) {
            return;
          }

          yield* runAiMetricsCommand([
            "label",
            "add",
            "--data-root",
            dataRoot,
            "--task",
            firstTask.value.agentTaskId,
            "--passed",
            "true",
            "--rating",
            "5",
            "--quality-gate",
            "passed",
            "--interventions",
            "1",
            "--follow-up-fix",
            "false",
            "--note",
            "OPENAI_API_KEY=secret-cli-report-fixture",
            "--json",
          ]);

          yield* runAiMetricsCommand([
            "benchmark",
            "case",
            "add",
            "--data-root",
            dataRoot,
            "--case",
            "case-cli",
            "--title",
            "CLI proof",
            "--prompt-hash",
            "prompt-hash-only",
            "--checks",
            "bun run check",
            "--json",
          ]);

          yield* runAiMetricsCommand([
            "benchmark",
            "run",
            "--data-root",
            dataRoot,
            "--case",
            "case-cli",
            "--config",
            forwarder.configSnapshotId,
            "--elapsed-ms",
            "1200",
            "--passed",
            "true",
            "--quality-gate",
            "passed",
            "--json",
          ]);

          yield* runAiMetricsCommand([
            "report",
            "weekly",
            "--data-root",
            dataRoot,
            "--since",
            "0",
            "--until",
            String(farFutureUntilEpochMs),
            "--json",
          ]);
          const lastLoggedLine23 = yield* lastLoggedLine();
          const report = yield* decodeWeeklyReport(lastLoggedLine23);
          const reportJson = yield* fs.readFileString(report.jsonPath);

          expect(report.document.scores).toHaveLength(1);
          expect(reportJson).toContain(forwarder.configSnapshotId);
          expect(reportJson).not.toContain("private-cli-report-text");
          expect(reportJson).not.toContain("secret-cli-report-fixture");
          expect(reportJson).not.toContain(tmpDir);
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
    90_000
  );

  it.effect("reports sanitized OTLP export failures when no derived runs exist", () =>
    Effect.flatMap(temporaryDirectory, (tmpDir) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const dataRoot = path.join(tmpDir, "metrics");

        const output = yield* expectAiMetricsCommandFailure([
          "otlp",
          "export",
          "--target",
          "local",
          "--data-root",
          dataRoot,
          "--json",
        ]);

        // The export path now migrates the store before reading it, so a data root that
        // was never ingested fails at that step rather than at the ingest-run lookup.
        // Both are sanitized; this one is reached earlier and names the remedy.
        expect(output).toContain("Failed to prepare the AI metrics derived DuckDB store for OTLP export");
        expect(output).not.toContain(dataRoot);
        expect(output).not.toContain(tmpDir);
      })
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect.skipIf(isCoverageRatchetRun)(
    "exports local derived OTLP spans as protobuf without raw transcript leakage",
    () =>
      withOtlpSink((otlpBaseUrl, requests) =>
        Effect.flatMap(temporaryDirectory, (tmpDir) =>
          Effect.gen(function* () {
            const path = yield* Path.Path;
            const homeDir = path.join(tmpDir, "home");
            const repoRoot = path.join(tmpDir, "repo");
            const dataRoot = path.join(tmpDir, "metrics");
            const rawArchiveKey = Base64.encode(new Uint8Array(32).fill(17));

            yield* writeText(
              path.join(homeDir, ".codex/sessions/codex-session.jsonl"),
              A.join(
                [
                  '{"type":"session_meta","timestamp":"2026-05-05T10:00:00Z"}',
                  '{"type":"tool_result","timestamp":"2026-05-05T10:01:00Z","message":"private-otlp-fixture"}',
                ],
                "\n"
              )
            );
            yield* writeText(path.join(repoRoot, "AGENTS.md"), "root guide\n");
            yield* seedGitRoot(repoRoot);

            yield* withRawArchiveKeyEnv(
              rawArchiveKey,
              runAiMetricsCommand([
                "forwarder",
                "run",
                "--repo-root",
                repoRoot,
                "--home-dir",
                homeDir,
                "--data-root",
                dataRoot,
                "--all",
                "--hash-salt",
                "test-salt",
                "--json",
              ])
            );
            const lastLoggedLine24 = yield* lastLoggedLine();
            yield* decodeForwarderResult(lastLoggedLine24);

            yield* runAiMetricsCommand([
              "otlp",
              "export",
              "--target",
              "local",
              "--data-root",
              dataRoot,
              "--otlp-base-url",
              otlpBaseUrl,
              "--json",
            ]);

            const resultJson = yield* lastLoggedLine();
            const result = yield* decodeOtlpExportResult(resultJson);
            const traceRequest = yield* waitForCapturedOtlpTraceRequest(requests);

            expect(traceRequest.contentType).toContain("application/x-protobuf");
            expect(traceRequest.bodyByteLength).toBeGreaterThan(0);
            expect(traceRequest.bodyText).not.toContain("private-otlp-fixture");
            expect(traceRequest.bodyText).not.toContain(tmpDir);
            expect(result.endpointTraceUrl).toBe(`${otlpBaseUrl}/v1/traces`);
            expect(result.spanCount).toBeGreaterThan(0);
            expect(resultJson).not.toContain("private-otlp-fixture");
            expect(resultJson).not.toContain(rawArchiveKey);
            expect(resultJson).not.toContain(tmpDir);
          })
        )
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect.skipIf(isCoverageRatchetRun)("exports derived OTLP spans as protobuf to the configured local sink", () =>
    withOtlpSink((otlpBaseUrl, requests) =>
      Effect.flatMap(temporaryDirectory, (tmpDir) =>
        Effect.gen(function* () {
          const rawArchiveKey = Base64.encode(new Uint8Array(32).fill(31));
          const { dataRoot } = yield* withRawArchiveKeyEnv(rawArchiveKey, seedAiMetricsData(tmpDir));

          yield* runAiMetricsCommand([
            "otlp",
            "export",
            "--target",
            "local",
            "--data-root",
            dataRoot,
            "--otlp-base-url",
            otlpBaseUrl,
            "--json",
          ]);

          const lastLoggedLine25 = yield* lastLoggedLine();
          const result = yield* decodeOtlpExportResult(lastLoggedLine25);
          const traceRequest = yield* waitForCapturedOtlpTraceRequest(requests);

          expect(traceRequest.contentType).toContain("application/x-protobuf");
          expect(result.spanCount).toBeGreaterThan(0);
        })
      )
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect.skipIf(isCoverageRatchetRun)(
    "accepts non-local OTLP export install secret references before reading derived runs",
    () =>
      withOtlpSink((otlpBaseUrl, requests) =>
        Effect.flatMap(temporaryDirectory, (tmpDir) =>
          Effect.gen(function* () {
            const path = yield* Path.Path;
            const dataRoot = path.join(tmpDir, "metrics");

            const output = yield* expectAiMetricsCommandFailure([
              "otlp",
              "export",
              "--target",
              "dankserver",
              "--data-root",
              dataRoot,
              "--hash-salt-secret-ref",
              "op://TBK/ai-metrics/hash-salt",
              "--raw-archive-key-secret-ref",
              "op://TBK/ai-metrics/raw-archive-key",
              "--otlp-base-url",
              otlpBaseUrl,
              "--json",
            ]);

            // Fails while preparing the store, still before any derived read and still
            // before anything reaches the collector -- which is what this test guards.
            expect(output).toContain("Failed to prepare the AI metrics derived DuckDB store for OTLP export");
            expect(requests).toHaveLength(0);
            expect(output).not.toContain("hash-salt-secret-ref");
            expect(output).not.toContain("raw-archive-key-secret-ref");
            expect(output).not.toContain(dataRoot);
            expect(output).not.toContain(tmpDir);
          })
        )
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("builds a sanitized mirror bundle and plans rsync by default", () =>
    Effect.flatMap(temporaryDirectory, (tmpDir) =>
      withRawArchiveKeyEnv(
        Base64.encode(new Uint8Array(32).fill(9)),
        Effect.gen(function* () {
          const { dataRoot } = yield* seedAiMetricsData(tmpDir);

          yield* runAiMetricsCommand(["mirror", "build", "--target", "dankserver", "--data-root", dataRoot, "--json"]);

          const lastLoggedLine26 = yield* lastLoggedLine();
          const buildJson = yield* decodeMirrorBundle(lastLoggedLine26);
          expect(buildJson).toEqual(
            expect.objectContaining({
              bundleDir: expect.any(String),
              bundleId: expect.stringContaining("p7-mirror-"),
            })
          );

          yield* runAiMetricsCommand(["mirror", "sync", "--bundle", "latest", "--data-root", dataRoot, "--json"]);

          const lastLoggedLine27 = yield* lastLoggedLine();
          const syncJson = yield* decodeUnknownJson(lastLoggedLine27);
          expect(syncJson).toEqual(
            expect.objectContaining({
              confirmToken: "p7-derived-mirror",
              dryRun: true,
              remoteRoot: "/srv/data/ai-metrics/p7-derived-mirror",
              status: "planned",
            })
          );
        })
      )
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("rejects unsafe mirror bundles before confirmed sync", () =>
    Effect.flatMap(temporaryDirectory, (tmpDir) =>
      withRawArchiveKeyEnv(
        Base64.encode(new Uint8Array(32).fill(12)),
        Effect.gen(function* () {
          const path = yield* Path.Path;
          const { dataRoot } = yield* seedAiMetricsData(tmpDir);

          yield* runAiMetricsCommand(["mirror", "build", "--target", "dankserver", "--data-root", dataRoot, "--json"]);
          const lastLoggedLine28 = yield* lastLoggedLine();
          const buildJson = yield* decodeMirrorBundle(lastLoggedLine28);
          yield* writeText(path.join(buildJson.bundleDir, "mirror.duckdb"), "unsafe payload");

          const output = yield* expectAiMetricsCommandFailure([
            "mirror",
            "sync",
            "--bundle",
            "latest",
            "--data-root",
            dataRoot,
            "--confirm",
            "p7-derived-mirror",
            "--json",
          ]);

          expect(output).toContain("AI metrics mirror bundle contains files outside the sanitized sync contract.");
        })
      )
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("rejects mirror bundles with undeclared parquet files before sync", () =>
    Effect.flatMap(temporaryDirectory, (tmpDir) =>
      withRawArchiveKeyEnv(
        Base64.encode(new Uint8Array(32).fill(17)),
        Effect.gen(function* () {
          const path = yield* Path.Path;
          const { dataRoot } = yield* seedAiMetricsData(tmpDir);

          yield* runAiMetricsCommand(["mirror", "build", "--target", "dankserver", "--data-root", dataRoot, "--json"]);
          const lastLoggedLine29 = yield* lastLoggedLine();
          const buildJson = yield* decodeMirrorBundle(lastLoggedLine29);
          yield* writeText(path.join(buildJson.bundleDir, "parquet/undeclared.parquet"), "extra payload");

          const output = yield* expectAiMetricsCommandFailure([
            "mirror",
            "sync",
            "--bundle",
            "latest",
            "--data-root",
            dataRoot,
            "--confirm",
            "p7-derived-mirror",
            "--json",
          ]);

          expect(output).toContain("AI metrics mirror bundle contains Parquet files not declared in the manifest.");
        })
      )
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("runs confirmed mirror sync only after local manifest validation", () =>
    Effect.flatMap(temporaryDirectory, (tmpDir) =>
      withRawArchiveKeyEnv(
        Base64.encode(new Uint8Array(32).fill(13)),
        Effect.gen(function* () {
          const path = yield* Path.Path;
          const fs = yield* FileSystem.FileSystem;
          const { dataRoot } = yield* seedAiMetricsData(tmpDir);
          const binDir = path.join(tmpDir, "bin");
          const logPath = path.join(tmpDir, "commands.log");
          yield* fs.makeDirectory(binDir, { recursive: true });
          yield* writeCommandShim("ssh", binDir, logPath);
          yield* writeCommandShim("rsync", binDir, logPath);

          yield* runAiMetricsCommand(["mirror", "build", "--target", "dankserver", "--data-root", dataRoot, "--json"]);

          yield* withPrependedPath(
            binDir,
            runAiMetricsCommand([
              "mirror",
              "sync",
              "--bundle",
              "latest",
              "--data-root",
              dataRoot,
              "--confirm",
              "p7-derived-mirror",
              "--json",
            ])
          );

          const lastLoggedLine30 = yield* lastLoggedLine();
          const syncJson = yield* decodeUnknownJson(lastLoggedLine30);
          expect(syncJson).toEqual(
            expect.objectContaining({
              dryRun: false,
              remoteRoot: "/srv/data/ai-metrics/p7-derived-mirror",
              status: "synced",
            })
          );
          const commandLog = yield* fs.readFileString(logPath);
          expect(commandLog).toContain("ssh dankserver-yubi mkdir -p");
          expect(commandLog).toContain("rsync -az --delete");
        })
      )
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("runs a retention restore drill without printing transcript text", () =>
    Effect.flatMap(temporaryDirectory, (tmpDir) =>
      withRawArchiveKeyEnv(
        Base64.encode(new Uint8Array(32).fill(10)),
        Effect.gen(function* () {
          const path = yield* Path.Path;
          const { dataRoot } = yield* seedAiMetricsData(tmpDir);
          const restoreRoot = path.join(tmpDir, "restore");

          yield* runAiMetricsCommand([
            "retention",
            "restore-drill",
            "--data-root",
            dataRoot,
            "--restore-root",
            restoreRoot,
            "--before",
            `${farFutureUntilEpochMs}`,
            "--hash-salt",
            "test-salt",
            "--json",
          ]);

          const lastLoggedLine31 = yield* lastLoggedLine();
          const resultJson = yield* decodeUnknownJson(lastLoggedLine31);
          expect(resultJson).toEqual(
            expect.objectContaining({
              hashMatches: true,
              replayedObjectCount: 1,
              transcriptTextPrinted: false,
            })
          );

          const output = yield* loggedText();
          expect(output).not.toContain("secret-value");
        })
      )
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("keeps retention delete in dry-run mode until confirmed", () =>
    Effect.flatMap(temporaryDirectory, (tmpDir) =>
      withRawArchiveKeyEnv(
        Base64.encode(new Uint8Array(32).fill(11)),
        Effect.gen(function* () {
          const path = yield* Path.Path;
          const { dataRoot } = yield* seedAiMetricsData(tmpDir);
          yield* writeText(path.join(dataRoot, "reports/weekly.md"), "# report\n");

          yield* runAiMetricsCommand([
            "retention",
            "delete",
            "--data-root",
            dataRoot,
            "--before",
            `${farFutureUntilEpochMs}`,
            "--json",
          ]);

          const lastLoggedLine32 = yield* lastLoggedLine();
          const resultJson = yield* decodeUnknownJson(lastLoggedLine32);
          expect(resultJson).toEqual(
            expect.objectContaining({
              dryRun: true,
              mode: "delete",
            })
          );
        })
      )
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("enforces preventive Parquet snapshot retention only after confirmation", () =>
    Effect.flatMap(temporaryDirectory, (tmpDir) =>
      withRawArchiveKeyEnv(
        Base64.encode(new Uint8Array(32).fill(12)),
        Effect.gen(function* () {
          const path = yield* Path.Path;
          const fs = yield* FileSystem.FileSystem;
          const { dataRoot } = yield* seedAiMetricsData(tmpDir);
          const parquetRoot = path.join(dataRoot, "derived/parquet");
          yield* writeText(path.join(parquetRoot, "latest/ai_metrics_turns.parquet"), "latest\n");

          yield* runAiMetricsCommand([
            "retention",
            "enforce",
            "--data-root",
            dataRoot,
            "--max-snapshot-exports",
            "0",
            "--json",
          ]);

          const lastLoggedLine33 = yield* lastLoggedLine();
          const dryRunJson = yield* decodeUnknownJson(lastLoggedLine33);
          expect(dryRunJson).toEqual(
            expect.objectContaining({
              deletedDerivedExportCount: 1,
              dryRun: true,
            })
          );
          const exists34 = yield* fs.exists(path.join(parquetRoot, "latest"));
          expect(exists34).toBe(true);
          const readDirectory35 = yield* fs.readDirectory(parquetRoot);
          expect(A.filter(readDirectory35, (entry) => Str.startsWith("forwarder-")(entry))).toHaveLength(1);

          yield* runAiMetricsCommand([
            "retention",
            "enforce",
            "--data-root",
            dataRoot,
            "--max-snapshot-exports",
            "0",
            "--confirm",
            "p7-retention-window",
            "--json",
          ]);

          const lastLoggedLine36 = yield* lastLoggedLine();
          const appliedJson = yield* decodeUnknownJson(lastLoggedLine36);
          expect(appliedJson).toEqual(
            expect.objectContaining({
              deletedDerivedExportCount: 1,
              dryRun: false,
            })
          );
          const exists37 = yield* fs.exists(path.join(parquetRoot, "latest"));
          expect(exists37).toBe(true);
          const readDirectory38 = yield* fs.readDirectory(parquetRoot);
          expect(A.filter(readDirectory38, (entry) => Str.startsWith("forwarder-")(entry))).toEqual([]);
        })
      )
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("rejects invalid retention confirmations and unbounded confirmed windows", () =>
    Effect.flatMap(temporaryDirectory, (tmpDir) =>
      withRawArchiveKeyEnv(
        Base64.encode(new Uint8Array(32).fill(14)),
        Effect.gen(function* () {
          const { dataRoot } = yield* seedAiMetricsData(tmpDir);

          const deleteOutput = yield* expectAiMetricsCommandFailure([
            "retention",
            "delete",
            "--data-root",
            dataRoot,
            "--before",
            `${farFutureUntilEpochMs}`,
            "--confirm",
            "wrong-token",
            "--json",
          ]);
          expect(deleteOutput).toContain('AI metrics retention confirmation must be "p7-retention-window".');

          const compactOutput = yield* expectAiMetricsCommandFailure([
            "retention",
            "compact",
            "--data-root",
            dataRoot,
            "--since",
            "2026-05-01T00:00:00Z",
            "--confirm",
            "p7-retention-window",
            "--json",
          ]);
          expect(compactOutput).toContain(
            "AI metrics retention writes require --before or a bounded --since/--until window."
          );
        })
      )
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("compacts a confirmed since/until window and preserves raw archive objects", () =>
    Effect.flatMap(temporaryDirectory, (tmpDir) =>
      withRawArchiveKeyEnv(
        Base64.encode(new Uint8Array(32).fill(15)),
        Effect.gen(function* () {
          const path = yield* Path.Path;
          const fs = yield* FileSystem.FileSystem;
          const { dataRoot } = yield* seedAiMetricsData(tmpDir);
          yield* writeText(path.join(dataRoot, "reports/weekly.md"), "# report\n");

          yield* runAiMetricsCommand([
            "retention",
            "compact",
            "--data-root",
            dataRoot,
            "--since",
            "2000-01-01T00:00:00Z",
            "--until",
            `${farFutureUntilEpochMs}`,
            "--confirm",
            "p7-retention-window",
            "--json",
          ]);

          const lastLoggedLine39 = yield* lastLoggedLine();
          const resultJson = yield* decodeUnknownJson(lastLoggedLine39);
          expect(resultJson).toEqual(
            expect.objectContaining({
              dryRun: false,
              mode: "compact",
            })
          );
          const exists40 = yield* fs.exists(path.join(dataRoot, "reports/weekly.md"));
          expect(exists40).toBe(false);
          const readDirectory41 = yield* fs.readDirectory(path.join(dataRoot, "raw/codex"));
          expect(readDirectory41).toHaveLength(1);
        })
      )
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("runs confirmed retention delete with an explicit bounded window", () =>
    Effect.flatMap(temporaryDirectory, (tmpDir) =>
      withRawArchiveKeyEnv(
        Base64.encode(new Uint8Array(32).fill(16)),
        Effect.gen(function* () {
          const path = yield* Path.Path;
          const fs = yield* FileSystem.FileSystem;
          const { dataRoot } = yield* seedAiMetricsData(tmpDir);
          yield* writeText(path.join(dataRoot, "reports/weekly.md"), "# report\n");

          yield* runAiMetricsCommand([
            "retention",
            "delete",
            "--data-root",
            dataRoot,
            "--before",
            `${farFutureUntilEpochMs}`,
            "--confirm",
            "p7-retention-window",
            "--json",
          ]);

          const lastLoggedLine42 = yield* lastLoggedLine();
          const resultJson = yield* decodeUnknownJson(lastLoggedLine42);
          expect(resultJson).toEqual(
            expect.objectContaining({
              deletedRawArchiveObjectCount: 1,
              dryRun: false,
              mode: "delete",
            })
          );
          const exists43 = yield* fs.exists(path.join(dataRoot, "reports/weekly.md"));
          expect(exists43).toBe(false);
          const readDirectory44 = yield* fs.readDirectory(path.join(dataRoot, "raw/codex"));
          expect(readDirectory44).toEqual([]);
        })
      )
    ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );
});
