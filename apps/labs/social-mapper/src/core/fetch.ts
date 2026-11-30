/**
 * Fetching the media of a post: read the post again for fresh addresses, pick
 * the widest rendition, and fetch its bytes to a file or into memory.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as HttpClient from "effect/http/HttpClient";
import * as Num from "effect/Number";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import { fetchable } from "./content.ts";
import { PostLocatorFromUrl, Unavailable } from "./locator.ts";
import { posts } from "./reader.ts";
import type { Media, Rendition } from "./content.ts";
import type { PostLocator } from "./locator.ts";

const $I = $SocialMapperId.create("core/fetch");

const widest = Order.mapInput(Order.flip(Num.Order), ({ width }: Rendition) => O.getOrElse(width, () => 0));

/**
 * Picks the rendition of a media item to fetch: the widest one the viewer may
 * fetch, with an unknown width counted as zero.
 *
 * **Example** (Pick the larger of two renditions)
 *
 * ```ts import.meta.vitest name="Pick the larger of two renditions"
 * import { Access, Media, Rendition } from "@/core/content"
 * import { best } from "@/core/fetch"
 * import * as O from "effect/Option"
 *
 * const media = Media.cases.image.make({
 *   access: Access.cases.full.make({
 *     renditions: [
 *       Rendition.make({ url: new URL("https://cdn.example/small.jpg"), width: O.some(320) }),
 *       Rendition.make({ url: new URL("https://cdn.example/large.jpg"), width: O.some(1080) }),
 *     ],
 *   }),
 * })
 * O.map(best(media), ({ url }) => url.pathname) // => O.some("/large.jpg")
 * ```
 *
 * @category getters
 * @since 0.0.0
 */
export const best = (media: Media): O.Option<Rendition> => A.head(A.sort(fetchable(media), widest));

/**
 * Reads one post again through the reader of its platform.
 *
 * **Details**
 *
 * The addresses a paid site signs stop working within hours, so a post is
 * read again right before its files are fetched. A reader that finds nothing
 * fails with {@link Unavailable} `missing`.
 *
 * **Example** (Read a post again before fetching it)
 *
 * ```ts import.meta.vitest name="Read a post again before fetching it"
 * import { reread } from "@/core/fetch"
 * import { Locator, PostLocator, RedGifsTarget } from "@/core/locator"
 *
 * const post = PostLocator.make(
 *   Locator.cases.redgifs.make({ target: RedGifsTarget.cases.post.make({ id: "calmclip" }) })
 * )
 * const fresh = reread(post)
 * ```
 *
 * @category sequencing
 * @since 0.0.0
 */
export const reread = Effect.fn("Fetch.reread")(function* (locator: PostLocator) {
  const read = yield* Stream.runHead(posts(locator));
  return yield* Effect.mapError(Effect.fromOption(read), () =>
    Unavailable.make({ platform: locator.platform, reason: "missing" })
  );
});

const client = Effect.fn("Fetch.client")(function* (referer: PostLocator) {
  const from = yield* S.encodeEffect(PostLocatorFromUrl)(referer);
  const http = yield* Effect.map(HttpClient.HttpClient, HttpClient.filterStatusOk);
  return { from, http };
});

/**
 * Fetches one file into `target`, creating `directory` first, and returns the
 * bytes written.
 *
 * **Details**
 *
 * The request names the post as its referer. The body is written beside its
 * final name, as `target` with `.part` appended, and renamed once complete;
 * an interrupted fetch removes the partial file, so nothing that looks
 * finished is left behind.
 *
 * **Example** (Fetch a picture into a folder)
 *
 * ```ts import.meta.vitest name="Fetch a picture into a folder"
 * import { save } from "@/core/fetch"
 * import { Locator, PostLocator, RedGifsTarget } from "@/core/locator"
 *
 * const post = PostLocator.make(
 *   Locator.cases.redgifs.make({ target: RedGifsTarget.cases.post.make({ id: "calmclip" }) })
 * )
 * const written = save(new URL("https://cdn.example/clip.jpg"), post, "/media", "/media/calmclip_0.jpg")
 * ```
 *
 * @category sequencing
 * @since 0.0.0
 */
export const save = Effect.fn("Fetch.save")(function* (
  url: URL,
  referer: PostLocator,
  directory: string,
  target: string
) {
  const fs = yield* FileSystem.FileSystem;
  const written = yield* Ref.make(0);
  const { from, http } = yield* client(referer);
  yield* fs.makeDirectory(directory, { recursive: true });
  const response = yield* http.get(url, { headers: { referer: from } });
  yield* response.stream.pipe(
    Stream.tap((chunk) => Ref.update(written, Num.sum(chunk.length))),
    Stream.run(fs.sink(`${target}.part`)),
    Effect.onInterrupt(() => Effect.ignore(fs.remove(`${target}.part`, { force: true })))
  );
  yield* fs.rename(`${target}.part`, target);
  return yield* Ref.get(written);
});

/**
 * **Example** (Report a file past the limit)
 *
 * ```ts import.meta.vitest name="Report a file past the limit"
 * import { BodyTooLarge } from "@/core/fetch"
 *
 * BodyTooLarge.make({ limit: 1024 }).message // => "The file is larger than 1024 bytes."
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class BodyTooLarge extends S.TaggedError<BodyTooLarge, { readonly brand: unique symbol }>($I`BodyTooLarge`)(
  "BodyTooLarge",
  { limit: S.Natural },
  $I.annoteError<BodyTooLarge>("BodyTooLarge", {
    description: "A file fetched into memory grew past the size the lab will hold at once.",
  })
) {
  override get message(): string {
    return `The file is larger than ${this.limit} bytes.`;
  }
}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace BodyTooLarge {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly _tag: "BodyTooLarge";
    readonly limit: number;
  }
}

const bodyLimit = 512 * 1024 * 1024;

/**
 * Fetches one file into memory, for a caller that stores bytes by their hash
 * rather than under a name.
 *
 * **Details**
 *
 * The body is read chunk by chunk and the fetch fails with
 * {@link BodyTooLarge} as soon as more than `limit` bytes (512 MiB unless
 * given) have arrived, so a
 * file of any size holds at most `limit` bytes in memory.
 *
 * **Example** (Fetch a picture's bytes)
 *
 * ```ts import.meta.vitest name="Fetch a picture's bytes"
 * import { bytes } from "@/core/fetch"
 * import { Locator, PostLocator, RedGifsTarget } from "@/core/locator"
 *
 * const post = PostLocator.make(
 *   Locator.cases.redgifs.make({ target: RedGifsTarget.cases.post.make({ id: "calmclip" }) })
 * )
 * const fetched = bytes(new URL("https://cdn.example/clip.jpg"), post)
 * ```
 *
 * @category sequencing
 * @since 0.0.0
 */
export const bytes = Effect.fn("Fetch.bytes")(function* (url: URL, referer: PostLocator, limit: number = bodyLimit) {
  const { from, http } = yield* client(referer);
  const response = yield* http.get(url, { headers: { referer: from } });
  const size = yield* Ref.make(0);
  const chunks = yield* response.stream.pipe(
    Stream.tap((chunk) =>
      Ref.updateAndGet(size, Num.sum(chunk.length)).pipe(
        Effect.filterOrFail(Num.isLessThanOrEqualTo(limit), () => BodyTooLarge.make({ limit }))
      )
    ),
    Stream.runCollect
  );
  const total = yield* Ref.get(size);
  const body = new Uint8Array(total);
  A.reduce(chunks, 0, (offset, chunk) => {
    body.set(chunk, offset);
    return offset + chunk.length;
  });
  return body;
});
