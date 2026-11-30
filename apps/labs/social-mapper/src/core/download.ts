/**
 * Saves the media of mapped posts to disk and records each file.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { flow } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { handleOf } from "./content.ts";
import { best, save as fetchTo, reread } from "./fetch.ts";
import { Inventory, SavedFile } from "./inventory.ts";
import { Library } from "./library.ts";
import { PostLocatorFromUrl } from "./locator.ts";
import type * as FileSystem from "effect/FileSystem";
import type * as HttpClient from "effect/http/HttpClient";
import type { Post, Rendition } from "./content.ts";
import type { Entry } from "./inventory.ts";
import type { CollectionLocator, MapFailure, PostLocator } from "./locator.ts";
import type { Readers } from "./reader.ts";
import type { StoreFailed } from "./store.ts";

const $I = $SocialMapperId.create("core/download");

/**
 * **Example** (Report a file that would not save)
 *
 * ```ts import.meta.vitest name="Report a file that would not save"
 * import { DownloadFailed } from "@/core/download"
 * import { Locator, PostLocator, RedGifsTarget } from "@/core/locator"
 * import * as Effect from "effect/Effect"
 *
 * const post = PostLocator.make(
 *   Locator.cases.redgifs.make({ target: RedGifsTarget.cases.post.make({ id: "calmclip" }) })
 * )
 * const outcome = Effect.fail(DownloadFailed.make({ post, detail: "disk full" })).pipe(
 *   Effect.catchTag("DownloadFailed", ({ detail }) => Effect.succeed(detail))
 * )
 * Effect.runSync(outcome) // => "disk full"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class DownloadFailed extends S.TaggedError<DownloadFailed, { readonly brand: unique symbol }>(
  $I`DownloadFailed`
)(
  "DownloadFailed",
  { post: PostLocatorFromUrl, detail: S.String },
  $I.annoteError<DownloadFailed>("DownloadFailed", {
    description: "A media file of a post could not be fetched or written.",
  })
) {}

const endings = { image: ".jpg", video: ".mp4" };

const PathSegment = S.String.check(
  S.isPattern(
    /^[A-Za-z0-9._-]{1,200}$/,
    $I.annote("PathSegmentCharacters", {
      title: "Safe name characters",
      description: "Allows only ASCII letters, digits, periods, underscores and hyphens, at most 200 of them.",
      message: "Expected a name of at most 200 letters, digits, `.`, `_` or `-`.",
    })
  ),
  S.makeFilter(
    flow(Str.match(/^\.+$/), O.isNone),
    $I.annote("PathSegmentNotDots", {
      title: "Not a dot segment",
      description: "Excludes names made only of periods, which a file system resolves as navigation.",
      message: "Expected a name with a character other than a period.",
    })
  )
).pipe(
  $I.annoteSchema("PathSegment", {
    description: "One folder or file name a download writes under the download folder, taken from site data.",
  })
);

const segment = S.decodeEffect(PathSegment);

const Suffix = S.String.check(S.isPattern(/^\.[A-Za-z0-9]{1,8}$/)).pipe(
  $I.annoteSchema("Suffix", { description: "A file extension a download keeps from the address it fetched." })
);

const isSuffix = S.is(Suffix);

const samePost = S.toEquivalence(PostLocatorFromUrl);

/**
 * Saves the media of mapped posts.
 *
 * **Details**
 *
 * A post is read again before its files are fetched, because the addresses
 * a paid site signs stop working within hours; nothing an inventory stores
 * can be used to download later. Each file is written beside its final
 * name and renamed once complete, then recorded in the inventory, so an
 * interrupted download leaves no file that looks finished. `post` saves the
 * files of one post the inventory does not hold yet and `pending` every post
 * of a listing that still lacks files, one at a time, so a download that was
 * interrupted carries on from the first file it had not recorded.
 *
 * **Example** (Save everything a listing still lacks)
 *
 * ```ts import.meta.vitest name="Save everything a listing still lacks"
 * import { Downloads } from "@/core/download"
 * import { CollectionLocator, Locator, RedGifsTarget } from "@/core/locator"
 *
 * const source = CollectionLocator.make(
 *   Locator.cases.redgifs.make({ target: RedGifsTarget.cases.collection.make({ user: "example" }) })
 * )
 * const saved = Downloads.use((downloads) => downloads.pending(source))
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class Downloads extends Context.Service<
  Downloads,
  {
    readonly post: (
      source: CollectionLocator,
      post: PostLocator
    ) => Effect.Effect<ReadonlyArray<SavedFile>, DownloadFailed | MapFailure | StoreFailed>;
    readonly pending: (
      source: CollectionLocator
    ) => Effect.Effect<ReadonlyArray<SavedFile>, DownloadFailed | MapFailure | StoreFailed>;
  }
>()($I`Downloads`) {
  static readonly layer = (
    root: string
  ): Layer.Layer<Downloads, never, Library | Readers | HttpClient.HttpClient | FileSystem.FileSystem | Path.Path> =>
    Layer.effect(
      Downloads,
      Effect.gen(function* () {
        const library = yield* Library;
        const services = yield* Effect.context<Readers | HttpClient.HttpClient | FileSystem.FileSystem>();
        const path = yield* Path.Path;

        const Contained = S.String.check(
          S.makeFilter(
            (target: string) => {
              const inside = path.relative(root, target);
              return (
                Str.isNonEmpty(inside) &&
                !path.isAbsolute(inside) &&
                !O.contains(A.head(Str.split(path.sep)(inside)), "..")
              );
            },
            $I.annote("InsideDownloads", {
              title: "Inside the download folder",
              description: "Keeps every written file under the folder the downloads were configured with.",
              message: "Expected a file inside the download folder.",
            })
          )
        );
        const contained = S.decodeEffect(Contained);

        const save = Effect.fn("Downloads.save")(function* (found: Post, ordinal: number, { url }: Rendition) {
          const folder = yield* segment(O.getOrElse(handleOf(found.author), () => "unknown"));
          const suffix = path.extname(url.pathname);
          const ending = isSuffix(suffix)
            ? suffix
            : O.getOrElse(
                O.map(A.get(found.media, ordinal), ({ kind }) => endings[kind]),
                () => ""
              );
          const id = yield* segment(O.getOrElse(found.id, () => "post"));
          const name = yield* segment(`${id}_${ordinal}${ending}`);
          const directory = path.join(root, found.source.platform, folder);
          const target = yield* contained(path.join(directory, name));
          const bytes = yield* fetchTo(url, found.source, directory, target).pipe(Effect.provide(services));
          const savedAt = yield* DateTime.now;
          return SavedFile.make({ ordinal, path: target, bytes, savedAt });
        });

        const post = Effect.fn("Downloads.post")(function* (source: CollectionLocator, locator: PostLocator) {
          const inventory = yield* library.get(source);
          const kept = HashSet.fromIterable(
            A.flatMap(
              A.filter(inventory.entries, (entry: Entry) => samePost(entry.item.source, locator)),
              (entry: Entry) => A.map(entry.files, (file) => file.ordinal)
            )
          );
          const found = yield* reread(locator).pipe(Effect.provide(services));
          const wanted = A.filter(
            A.getSomes(
              A.map(found.media, (media, ordinal) => O.map(best(media), (rendition) => [ordinal, rendition] as const))
            ),
            ([ordinal]) => !HashSet.has(kept, ordinal)
          );
          return yield* Effect.forEach(
            wanted,
            ([ordinal, rendition]) =>
              save(found, ordinal, rendition).pipe(
                Effect.mapError(({ message }) => DownloadFailed.make({ post: locator, detail: message })),
                Effect.tap((file) => library.record(source, locator, file))
              ),
            { concurrency: 1 }
          );
        });

        return {
          post,
          pending: Effect.fn("Downloads.pending")(function* (source: CollectionLocator) {
            const inventory = yield* library.get(source);
            const saved = yield* Effect.forEach(
              Inventory.pending(inventory),
              ({ item }: Entry) => post(source, item.source),
              { concurrency: 1 }
            );
            return A.flatten(saved);
          }),
        };
      })
    );
}
