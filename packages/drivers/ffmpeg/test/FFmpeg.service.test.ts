import {
  BuildExtractFramesArgsOptions,
  buildExtractFramesArgs,
  buildFfprobeArgs,
  ExtractFramesManifest,
  ExtractFramesRequest,
  FFmpeg,
  FFmpegError,
  FFmpegErrorContext,
  FFmpegErrorFromUnknownOptions,
  FFmpegEvent,
  FFmpegProgressEvent,
  FFmpegProgressPercent,
  FormatFrameFileNameOptions,
  FrameCount,
  FrameIndex,
  formatFrameFileName,
  PositiveFrameRate,
  PositiveMilliseconds,
  ProbeVideoRequest,
  ProcessExitCode,
  SafeFramePrefix,
  VideoDimension,
  VideoProbe,
} from "@beep/ffmpeg";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-utils";
import { A, Str } from "@beep/utils";
import { NodeServices } from "@effect/platform-node";
import { describe, expect } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as FileSystem from "effect/FileSystem";
import { flow, pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import { commandArgs } from "./support/commandArgs.ts";

const decodeFFmpegErrorFromUnknownOptions = S.decodeUnknownEffect(FFmpegErrorFromUnknownOptions);
const encodeFFmpegErrorFromUnknownOptions = S.encodeEffect(FFmpegErrorFromUnknownOptions);
const encodeFFmpegProgressEvent = S.encodeEffect(FFmpegProgressEvent);
const encodeVideoProbe = S.encodeEffect(VideoProbe);

type FFmpegEventValue = FFmpegEvent;
const encoder = new TextEncoder();
const decodeManifest = S.decodeUnknownEffect(S.fromJsonString(ExtractFramesManifest));

const assertRoundTrip = Effect.fn("FFmpegTest.assertRoundTrip")(function* <Schema extends S.Codec<unknown, unknown>>(
  schema: Schema,
  value: Schema["Type"]
) {
  const encoded = yield* S.encodeEffect(schema)(value);
  const decoded = yield* S.decodeUnknownEffect(schema)(encoded);
  expect(Equal.equals(decoded, value)).toBe(true);
});

const ffprobeJson = flow(
  S.encodeUnknownResult(S.fromJsonString(S.Unknown)),
  Result.getOrThrow
)({
  format: { duration: "2.0" },
  streams: [
    {
      avg_frame_rate: "30/1",
      duration: "2.0",
      height: 1080,
      nb_frames: "60",
      width: 1920,
    },
  ],
});

const makeStream = (text: string) => (text.length === 0 ? Stream.empty : Stream.succeed(encoder.encode(text)));

const makeHandle = (stdout: string, stderr = "", exitCode = 0): ChildProcessSpawner.ChildProcessHandle =>
  ChildProcessSpawner.makeHandle({
    all: Stream.empty,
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
    stderr: makeStream(stderr),
    stdin: Sink.drain,
    stdout: makeStream(stdout),
    unref: Effect.succeed(Effect.void),
  });

const renderPatternPath = (pattern: string, index: number): string =>
  Str.replaceWith(/%0(\d+)d/, (_match, width) => pipe(`${index}`, Str.padStart(Number(width), "0")))(pattern);

const makeFakeSpawnerLayer = (commands: Array<ChildProcess.StandardCommand>, exitCode = 0) =>
  Layer.effect(
    ChildProcessSpawner.ChildProcessSpawner,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      return ChildProcessSpawner.ChildProcessSpawner.of(
        ChildProcessSpawner.make((command) =>
          Effect.gen(function* () {
            if (!ChildProcess.isStandardCommand(command)) {
              return makeHandle("", "unsupported command", 1);
            }
            const args = commandArgs(command);

            commands[A.length(commands)] = command;

            if (command.command === "ffprobe") {
              return makeHandle(ffprobeJson);
            }

            const pattern = A.get(args, A.length(args) - 1);
            if (O.isSome(pattern) && exitCode === 0) {
              yield* fs.writeFileString(renderPatternPath(pattern.value, 0), "frame zero");
              yield* fs.writeFileString(renderPatternPath(pattern.value, 1), "frame one");
            }

            return makeHandle("frame=1\nprogress=continue\nframe=2\nprogress=end\n", "ffmpeg stderr", exitCode);
          })
        )
      );
    })
  );

const makeLayer = (commands: Array<ChildProcess.StandardCommand>, exitCode = 0) =>
  FFmpeg.makeLayer().pipe(Layer.provide(makeFakeSpawnerLayer(commands, exitCode)), Layer.provide(NodeServices.layer));
class Commands extends Context.Service<Commands, Array<ChildProcess.StandardCommand>>()(
  "@beep/ffmpeg/test/FFmpeg.service.test/Commands"
) {}
const makeTestLayer = (exitCode = 0) =>
  Layer.unwrap(
    Effect.map(Commands, (commands) => Layer.mergeAll(NodeServices.layer, makeLayer(commands, exitCode)))
  ).pipe(Layer.provideMerge(Layer.sync(Commands, () => [])));

const withTempDirectory = <A, E, R>(use: (tmpDir: string) => Effect.Effect<A, E, R>) =>
  Effect.acquireUseRelease(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      return yield* fs.makeTempDirectory();
    }),
    use,
    (tmpDir) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        yield* fs.remove(tmpDir, {
          recursive: true,
          force: true,
        });
      })
  );

describe("@beep/ffmpeg", () => {
  it.effect.prop(
    "round-trips schema-modeled public payloads",
    {
      PositiveFrameRate: Arbitrary.schema(PositiveFrameRate),
      PositiveMilliseconds: Arbitrary.schema(PositiveMilliseconds),
      SafeFramePrefix: Arbitrary.schema(SafeFramePrefix),
      FrameIndex: Arbitrary.schema(FrameIndex),
      FrameCount: Arbitrary.schema(FrameCount),
      VideoDimension: Arbitrary.schema(VideoDimension),
      FFmpegProgressPercent: Arbitrary.schema(FFmpegProgressPercent),
      ProcessExitCode: Arbitrary.schema(ProcessExitCode),
      ProbeVideoRequest: Arbitrary.schema(ProbeVideoRequest),
      VideoProbe: Arbitrary.schema(VideoProbe),
      ExtractFramesRequest: Arbitrary.schema(ExtractFramesRequest),
      FFmpegProgressEvent: Arbitrary.schema(FFmpegProgressEvent),
      FFmpegEvent: Arbitrary.schema(FFmpegEvent),
      ExtractFramesManifest: Arbitrary.schema(ExtractFramesManifest),
      FFmpegErrorContext: Arbitrary.schema(FFmpegErrorContext),
      errorOptions: Arbitrary.schema(FFmpegErrorFromUnknownOptions).pipe(
        Arbitrary.filter((options) => O.isNone(options.cause))
      ),
    },
    (values) =>
      Effect.gen(function* () {
        yield* assertRoundTrip(PositiveFrameRate, values.PositiveFrameRate);
        yield* assertRoundTrip(PositiveMilliseconds, values.PositiveMilliseconds);
        yield* assertRoundTrip(SafeFramePrefix, values.SafeFramePrefix);
        yield* assertRoundTrip(FrameIndex, values.FrameIndex);
        yield* assertRoundTrip(FrameCount, values.FrameCount);
        yield* assertRoundTrip(VideoDimension, values.VideoDimension);
        yield* assertRoundTrip(FFmpegProgressPercent, values.FFmpegProgressPercent);
        yield* assertRoundTrip(ProcessExitCode, values.ProcessExitCode);
        yield* assertRoundTrip(ProbeVideoRequest, values.ProbeVideoRequest);
        yield* assertRoundTrip(VideoProbe, values.VideoProbe);
        yield* assertRoundTrip(ExtractFramesRequest, values.ExtractFramesRequest);
        yield* assertRoundTrip(FFmpegProgressEvent, values.FFmpegProgressEvent);
        yield* assertRoundTrip(FFmpegEvent, values.FFmpegEvent);
        yield* assertRoundTrip(ExtractFramesManifest, values.ExtractFramesManifest);
        yield* assertRoundTrip(FFmpegErrorContext, values.FFmpegErrorContext);
        const encoded = yield* encodeFFmpegErrorFromUnknownOptions(values.errorOptions);
        const decodedFFmpegErrorFromUnknownOptions = yield* decodeFFmpegErrorFromUnknownOptions(encoded);
        expect(Equal.equals(decodedFFmpegErrorFromUnknownOptions, values.errorOptions)).toBe(true);
      }),
    { arbitrary: fcRuns(25) }
  );

  it.effect("keeps Option-modeled optional metadata encoded as omitted keys", () =>
    Effect.gen(function* () {
      const encodedVideoProbe = yield* encodeVideoProbe(
        VideoProbe.make({
          videoPath: "./clip.mp4",
          durationSeconds: O.some(2),
          fps: O.some(30),
          frameCount: O.some(60),
          height: O.some(1080),
          width: O.some(1920),
        })
      );
      expect(encodedVideoProbe).toEqual({
        videoPath: "./clip.mp4",
        durationSeconds: 2,
        fps: 30,
        frameCount: 60,
        height: 1080,
        width: 1920,
      });

      const encodedVideoProbe1 = yield* encodeVideoProbe(VideoProbe.make({ videoPath: "./clip.mp4" }));
      expect(encodedVideoProbe1).toEqual({
        videoPath: "./clip.mp4",
      });

      const encodedFFmpegProgressEvent = yield* encodeFFmpegProgressEvent(
        FFmpegProgressEvent.make({
          frameCount: 1,
          kind: "progress",
          outTimeSeconds: O.some(0.5),
          percent: 50,
          progress: "continue",
          speed: O.some("1x"),
        })
      );
      expect(encodedFFmpegProgressEvent).toEqual({
        frameCount: 1,
        kind: "progress",
        outTimeSeconds: 0.5,
        percent: 50,
        progress: "continue",
        speed: "1x",
      });

      const encodedFFmpegProgressEvent2 = yield* encodeFFmpegProgressEvent(
        FFmpegProgressEvent.make({
          frameCount: 1,
          kind: "progress",
          percent: 50,
          progress: "continue",
        })
      );
      expect(encodedFFmpegProgressEvent2).toEqual({
        frameCount: 1,
        kind: "progress",
        percent: 50,
        progress: "continue",
      });
    })
  );

  it("formats frame names and command arguments", () => {
    expect(
      formatFrameFileName(
        FormatFrameFileNameOptions.make({
          index: 7,
          padding: 5,
          prefix: "clip_frame",
        })
      )
    ).toBe("clip_frame_00007.png");
    expect(buildFfprobeArgs(ProbeVideoRequest.make({ videoPath: "./clip.mp4" }))).toContain("./clip.mp4");
    expect(
      buildExtractFramesArgs(
        BuildExtractFramesArgsOptions.make({
          fps: "1",
          outputPattern: "./frames/frame_%05d.png",
          videoPath: "./clip.mp4",
        })
      )
    ).toEqual([
      "-hide_banner",
      "-nostdin",
      "-y",
      "-i",
      "./clip.mp4",
      "-vf",
      "fps=1",
      "-start_number",
      "0",
      "-progress",
      "pipe:1",
      "-nostats",
      "-f",
      "image2",
      "./frames/frame_%05d.png",
    ]);
  });

  it.layer(makeTestLayer())("probes video metadata through the fake child-process layer", (it) => {
    it.effect("probes video metadata through the fake child-process layer", () =>
      Effect.gen(function* () {
        const commands = yield* Commands;
        expect(commands).toEqual([]);

        return yield* withTempDirectory(
          Effect.fnUntraced(function* (tmpDir) {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const videoPath = path.join(tmpDir, "clip.mp4");
            yield* fs.writeFileString(videoPath, "video");

            const ffmpeg = yield* FFmpeg;
            const probe = yield* ffmpeg.probeVideo(ProbeVideoRequest.make({ videoPath }));

            expect(
              pipe(
                probe.width,
                O.getOrElse(() => 0)
              )
            ).toBe(1920);
            expect(
              pipe(
                probe.height,
                O.getOrElse(() => 0)
              )
            ).toBe(1080);
            expect(
              pipe(
                probe.durationSeconds,
                O.getOrElse(() => 0)
              )
            ).toBe(2);
            expect(
              pipe(
                probe.fps,
                O.getOrElse(() => 0)
              )
            ).toBe(30);
            expect(
              pipe(
                probe.frameCount,
                O.getOrElse(() => 0)
              )
            ).toBe(60);
            expect(commands[0]?.command).toBe("ffprobe");
          })
        );
      })
    );
  });

  it.layer(makeTestLayer())("extracts frames into final names and writes the default manifest", (it) => {
    it.effect(
      "extracts frames into final names and writes the default manifest",
      Effect.fnUntraced(function* () {
        const commands = yield* Commands;
        expect(commands).toEqual([]);
        const events: Array<FFmpegEventValue> = [];

        yield* withTempDirectory((tmpDir) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const videoPath = path.join(tmpDir, "sample.mp4");
            const outDir = path.join(tmpDir, "frames");
            yield* fs.writeFileString(videoPath, "video");

            const ffmpeg = yield* FFmpeg;
            const result = yield* ffmpeg.extractFrames(
              ExtractFramesRequest.make({
                fps: 1,
                manifestPath: O.none(),
                outDir,
                overwrite: false,
                prefix: O.none(),
                videoPath,
              }),
              (event) =>
                Effect.sync(() => {
                  events[A.length(events)] = event;
                })
            );

            expect(result.frameCount).toBe(2);
            const readDirectory3 = yield* fs.readDirectory(outDir);
            expect(A.sort(readDirectory3, Order.String)).toEqual([
              "extract-frames-manifest.json",
              "sample_frame_00000.png",
              "sample_frame_00001.png",
            ]);

            const readFileString4 = yield* fs.readFileString(path.join(outDir, "extract-frames-manifest.json"));
            const manifest = yield* decodeManifest(readFileString4);
            expect(manifest.summary.frameCount).toBe(2);
            expect(manifest.options.prefix).toBe("sample_frame");
            expect(A.map(events, (event) => event.kind)).toEqual(["started", "progress", "progress", "completed"]);
            expect(A.map(commands, (command) => command.command)).toEqual(["ffprobe", "ffmpeg"]);
          })
        );
      })
    );
  });

  it.layer(makeTestLayer())("fails before overwriting an existing frame target", (it) => {
    it.effect(
      "fails before overwriting an existing frame target",
      Effect.fnUntraced(function* () {
        const commands = yield* Commands;
        expect(commands).toEqual([]);

        yield* withTempDirectory((tmpDir) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const videoPath = path.join(tmpDir, "sample.mp4");
            const outDir = path.join(tmpDir, "frames");
            yield* fs.makeDirectory(outDir, { recursive: true });
            yield* fs.writeFileString(videoPath, "video");
            yield* fs.writeFileString(path.join(outDir, "sample_frame_00000.png"), "existing");

            const ffmpeg = yield* FFmpeg;
            const error = yield* Effect.flip(
              ffmpeg.extractFrames(
                ExtractFramesRequest.make({
                  fps: 1,
                  manifestPath: O.none(),
                  outDir,
                  overwrite: false,
                  prefix: O.none(),
                  videoPath,
                })
              )
            );

            expect(error).toBeInstanceOf(FFmpegError);
            expect(error.message).toContain("Refusing to overwrite existing frame output");
            const readFileString5 = yield* fs.readFileString(path.join(outDir, "sample_frame_00000.png"));
            expect(readFileString5).toBe("existing");
          })
        );
      })
    );
  });

  it.layer(makeTestLayer(7))("normalizes failed ffmpeg exits into FFmpegError", (it) => {
    it.effect(
      "normalizes failed ffmpeg exits into FFmpegError",
      Effect.fnUntraced(function* () {
        const commands = yield* Commands;
        expect(commands).toEqual([]);

        yield* withTempDirectory((tmpDir) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const videoPath = path.join(tmpDir, "sample.mp4");
            const outDir = path.join(tmpDir, "frames");
            yield* fs.writeFileString(videoPath, "video");

            const ffmpeg = yield* FFmpeg;
            const error = yield* Effect.flip(
              ffmpeg.extractFrames(
                ExtractFramesRequest.make({
                  fps: 1,
                  manifestPath: O.none(),
                  outDir,
                  overwrite: false,
                  prefix: O.none(),
                  videoPath,
                })
              )
            );

            expect(error).toBeInstanceOf(FFmpegError);
            expect(error.message).toContain("ffmpeg could not extract frames");
          })
        );
      })
    );
  });
});
