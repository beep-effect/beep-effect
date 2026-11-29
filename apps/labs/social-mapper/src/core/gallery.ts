/**
 * gallery-dl as a source of posts: the program run for one address, and
 * what it prints.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema/LiteralKit";
import * as A from "effect/Array";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import { constVoid } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

const $I = $SocialMapperId.create("core/gallery");

/**
 * **Example** (Ask for one line per file)
 *
 * ```ts import.meta.vitest name="Ask for one line per file"
 * import { GalleryUnit } from "@/core/gallery"
 *
 * GalleryUnit.is.file("file") // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const GalleryUnit = LiteralKit(["file", "post"]).pipe(
  $I.annoteSchema("GalleryUnit", {
    description: "What one printed line stands for: a file of a post, or a post or account as a whole.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type GalleryUnit = typeof GalleryUnit.Type;

/**
 * **Example** (Describe a run over a signed-in profile)
 *
 * ```ts import.meta.vitest name="Describe a run over a signed-in profile"
 * import { GalleryRequest } from "@/core/gallery"
 * import * as O from "effect/Option"
 *
 * const request = GalleryRequest.make({
 *   address: new URL("https://www.instagram.com/example/posts"),
 *   profile: O.some("/data/sessions/instagram/default"),
 * })
 * request.unit // => "file"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class GalleryRequest extends S.Opaque<GalleryRequest, { readonly brand: unique symbol }>()(
  S.Struct({
    address: S.URL.pipe(S.annotateKey({ description: "Address handed to gallery-dl." })),
    profile: S.Option(S.String).pipe(
      S.annotateKey({ description: "Browser profile directory whose cookies sign the run in." }),
      S.withConstructorDefault(Effect.succeedNone)
    ),
    unit: GalleryUnit.pipe(
      S.annotateKey({ description: "What each printed line stands for." }),
      S.withConstructorDefault(Effect.succeed(GalleryUnit.Enum.file))
    ),
    settings: S.Array(S.String).pipe(
      S.annotateKey({ description: "gallery-dl options, each written `key=value`." }),
      S.withConstructorDefault(Effect.succeed([]))
    ),
  }).pipe($I.annoteSchema("GalleryRequest", { description: "One gallery-dl run: the address and how it is read." }))
) {}

/**
 * **Example** (Report a run that was refused)
 *
 * ```ts import.meta.vitest name="Report a run that was refused"
 * import { GalleryFailed } from "@/core/gallery"
 *
 * GalleryFailed.make({ code: 16, detail: "HTTP redirect to login page" }).unsigned // => true
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class GalleryFailed extends S.TaggedError<GalleryFailed, { readonly brand: unique symbol }>($I`GalleryFailed`)(
  "GalleryFailed",
  { code: S.Int, detail: S.String },
  $I.annoteError<GalleryFailed>("GalleryFailed", {
    description: "gallery-dl could not be run, or ended reporting a failure.",
  })
) {
  get unsigned(): boolean {
    return this.code % 32 >= 16 || O.isSome(Str.match(/login|credentials|challenge|checkpoint|private/i)(this.detail));
  }

  get throttled(): boolean {
    return O.isSome(Str.match(/\b429\b|too many requests|rate.?limit/i)(this.detail));
  }

  get missing(): boolean {
    return O.isSome(Str.match(/could not be found|\b404\b/i)(this.detail));
  }
}

const Line = S.fromJsonString(S.Record(S.String, S.Unknown));

const read = S.decodeUnknownOption(Line);

const asLine = (line: string) => read(line);

const events = { file: "prepare", post: "post" };

const printed = (unit: GalleryUnit) =>
  `postprocessors=[{"name":"metadata","mode":"jsonl","filename":"-","event":"${events[unit]}"}]`;

const last = (text: string) =>
  O.getOrElse(
    A.last(A.filter(A.map(Str.split("\n")(text), Str.trim), Str.isNonEmpty)),
    () => "gallery-dl gave no reason"
  );

/**
 * Runs gallery-dl for one address and hands back what it prints.
 *
 * **Details**
 *
 * Nothing is downloaded: each file or post gallery-dl finds is printed as
 * one line of JSON while the run is still going, so a long listing shows as
 * it is read. A run that ends in failure fails the stream after its last
 * line, carrying gallery-dl's exit code and the last thing it wrote to its
 * error output. The user's own gallery-dl configuration is not read.
 *
 * **Example** (Read the lines of a run)
 *
 * ```ts import.meta.vitest name="Read the lines of a run"
 * import { GalleryDl, GalleryRequest } from "@/core/gallery"
 * import * as Stream from "effect/Stream"
 *
 * const request = GalleryRequest.make({ address: new URL("https://www.instagram.com/example/posts") })
 * const lines = Stream.unwrap(GalleryDl.useSync(({ run }) => run(request)))
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class GalleryDl extends Context.Service<
  GalleryDl,
  {
    readonly run: (request: GalleryRequest) => Stream.Stream<{ readonly [key: string]: unknown }, GalleryFailed>;
  }
>()($I`GalleryDl`) {
  static readonly layerWith = (
    executable: string
  ): Layer.Layer<GalleryDl, never, ChildProcessSpawner.ChildProcessSpawner> =>
    Layer.effect(
      GalleryDl,
      Effect.gen(function* () {
        const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
        return {
          run: ({ address, profile, settings, unit }) =>
            Stream.unwrap(
              Effect.gen(function* () {
                yield* Effect.logInfo("gallery-dl", address.href);
                const handle = yield* spawner.spawn(
                  ChildProcess.make(
                    executable,
                    [
                      "--config-ignore",
                      "--no-input",
                      "-o",
                      "skip=false",
                      "-o",
                      "download=false",
                      "-o",
                      "output.mode=false",
                      "-o",
                      printed(unit),
                      ...A.flatMap(settings, (setting) => ["-o", setting]),
                      ...O.match(profile, {
                        onNone: () => [],
                        onSome: (directory) => ["--cookies-from-browser", `chromium+basictext:${directory}`],
                      }),
                      address.href,
                    ],
                    { stdin: "ignore" }
                  )
                );
                const complaint = yield* handle.stderr.pipe(Stream.decodeText(), Stream.mkString, Effect.forkScoped);
                const ended = Effect.gen(function* () {
                  const code = yield* handle.exitCode;
                  const detail = yield* Fiber.join(complaint).pipe(Effect.orElseSucceed(() => ""));
                  if (code !== 0) {
                    yield* Effect.logInfo("gallery-dl failed", code, last(detail));
                    return yield* GalleryFailed.make({ code, detail: last(detail) });
                  }
                });
                return handle.stdout.pipe(
                  Stream.decodeText(),
                  Stream.splitLines,
                  Stream.map(asLine),
                  Stream.filterMap(Result.fromOption(constVoid)),
                  Stream.concat(ended.pipe(Stream.fromEffect, Stream.drain))
                );
              })
            ).pipe(
              Stream.mapError((failure) =>
                S.is(GalleryFailed)(failure) ? failure : GalleryFailed.make({ code: 1, detail: failure.message })
              )
            ),
        };
      })
    );

  static readonly layer: Layer.Layer<GalleryDl, never, ChildProcessSpawner.ChildProcessSpawner> = Layer.unwrap(
    Config.NonEmptyString("SOCIAL_MAPPER_GALLERY_DL").pipe(
      Config.withDefault("gallery-dl"),
      Effect.orDie,
      Effect.map(GalleryDl.layerWith)
    )
  );
}
