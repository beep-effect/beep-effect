/**
 * Saves the files of a surface's posts into the asset store, one media slot
 * at a time, and reports what each slot came to.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { flow } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import { AssetOrigin, Assets, UnsupportedMedia } from "./asset.ts";
import { best, bytes, reread } from "./fetch.ts";
import { MapFailure } from "./locator.ts";
import { Ordinal, PostId, Posts, SlotNotFound } from "./post.ts";
import type * as HttpClient from "effect/http/HttpClient";
import type { Ingested } from "./asset.ts";
import type { Post } from "./content.ts";
import type { MediaSlot, StoredPost } from "./post.ts";
import type { Readers } from "./reader.ts";
import type { StorageFailed } from "./storage.ts";
import type { SurfaceKey } from "./surface.ts";

const $I = $SocialMapperId.create("core/surface.download");

/**
 * **Details**
 *
 * `detail` is the message of the HTTP or encoding failure, or says that the
 * post as read again offers no file the viewer may fetch for the slot.
 *
 * **Example** (Report a file that would not fetch)
 *
 * ```ts import.meta.vitest name="Report a file that would not fetch"
 * import { FetchFailed } from "@/core/surface.download"
 *
 * FetchFailed.make({ detail: "404 Not Found" }).detail // => "404 Not Found"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class FetchFailed extends S.TaggedError<FetchFailed, { readonly brand: unique symbol }>($I`FetchFailed`)(
  "FetchFailed",
  { detail: S.String },
  $I.annoteError<FetchFailed>("FetchFailed", { description: "The file of a media slot could not be fetched." })
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace FetchFailed {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly _tag: "FetchFailed";
    readonly detail: string;
  }
}

const SlotProblem = S.Union([MapFailure, UnsupportedMedia, SlotNotFound, FetchFailed]).pipe(
  $I.annoteSchema("SlotProblem", {
    description: "Why a slot was not saved: the post could not be read again, fetched, or stored as an asset.",
  })
);

type SlotProblem = typeof SlotProblem.Type;

/**
 * **Example** (Report a slot the site no longer shows)
 *
 * ```ts import.meta.vitest name="Report a slot the site no longer shows"
 * import { Unavailable } from "@/core/locator"
 * import { PostId } from "@/core/post"
 * import { SlotFailure } from "@/core/surface.download"
 *
 * const failure = SlotFailure.make({
 *   post: PostId.make("post:1"),
 *   ordinal: 0,
 *   problem: Unavailable.make({ platform: "instagram", reason: "missing" }),
 * })
 * failure.problem._tag // => "Unavailable"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SlotFailure extends S.Opaque<SlotFailure, { readonly brand: unique symbol }>()(
  S.Struct({
    post: PostId,
    ordinal: Ordinal,
    problem: SlotProblem,
  }).pipe($I.annoteSchema("SlotFailure", { description: "One media slot that could not be saved, and why." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace SlotFailure {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly ordinal: number;
    readonly post: string;
    readonly problem: MapFailure.Encoded | UnsupportedMedia.Encoded | SlotNotFound.Encoded | FetchFailed.Encoded;
  }
}

/**
 * **Details**
 *
 * `saved` counts slots whose file was new to the lab, `held` slots whose file
 * the lab already held under the same SHA-256; both now point at their asset.
 *
 * **Example** (Read how a download went)
 *
 * ```ts import.meta.vitest name="Read how a download went"
 * import { SlotReport } from "@/core/surface.download"
 * import * as A from "effect/Array"
 *
 * const report = SlotReport.make({ saved: 3, held: 1 })
 * A.length(report.failures) // => 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SlotReport extends S.Opaque<SlotReport, { readonly brand: unique symbol }>()(
  S.Struct({
    saved: S.Natural.pipe(S.annotateKey({ description: "Slots whose file was new and is now stored." })),
    held: S.Natural.pipe(S.annotateKey({ description: "Slots whose file was already held." })),
    failures: S.Array(SlotFailure).pipe(
      S.annotateKey({ description: "Slots that could not be saved." }),
      S.withDecodingDefaultTypeKey(Effect.succeed([])),
      S.withConstructorDefault(Effect.succeed([]))
    ),
  }).pipe($I.annoteSchema("SlotReport", { description: "What a download of a surface's missing slots came to." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace SlotReport {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly failures?: ReadonlyArray<SlotFailure.Encoded>;
    readonly held: number;
    readonly saved: number;
  }
}

type Outcome = Result.Result<Ingested, SlotFailure>;

const summed = (outcomes: ReadonlyArray<Outcome>): SlotReport => {
  const ingested = A.getSuccesses(outcomes);
  return SlotReport.make({
    saved: A.length(A.filter(ingested, ({ alreadyHeld }) => !alreadyHeld)),
    held: A.length(A.filter(ingested, ({ alreadyHeld }) => alreadyHeld)),
    failures: A.getFailures(outcomes),
  });
};

/**
 * Saves the files a surface's posts still lack into the asset store.
 *
 * **Details**
 *
 * For each post on the surface with a slot that points at no asset, the post
 * is read again for fresh addresses, the widest rendition of each such slot
 * is fetched into memory and handed to {@link Assets} as that slot's bytes.
 * Posts and slots go one at a time. A slot that cannot be saved is reported
 * and the rest carry on; only a database failure stops the download.
 *
 * **Example** (Save what a surface still lacks)
 *
 * ```ts import.meta.vitest name="Save what a surface still lacks"
 * import { SurfaceKey, SurfaceListing } from "@/core/surface"
 * import { SlotDownloads } from "@/core/surface.download"
 * import * as Ids from "@beep/party-domain/Ids"
 *
 * const key = SurfaceKey.make({
 *   account: Ids.AccountId.make("party-acct:1"),
 *   listing: SurfaceListing.cases.redgifs.make({}),
 * })
 * const report = SlotDownloads.use((downloads) => downloads.surface(key))
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class SlotDownloads extends Context.Service<
  SlotDownloads,
  {
    readonly surface: (key: SurfaceKey) => Effect.Effect<SlotReport, StorageFailed>;
  }
>()($I`SlotDownloads`) {
  static readonly layer: Layer.Layer<SlotDownloads, never, Posts | Assets | Readers | HttpClient.HttpClient> =
    Layer.effect(
      SlotDownloads,
      Effect.gen(function* () {
        const posts = yield* Posts;
        const assets = yield* Assets;
        const services = yield* Effect.context<Readers | HttpClient.HttpClient>();

        const failure =
          (stored: StoredPost, { ordinal }: MediaSlot) =>
          (problem: SlotProblem): Outcome =>
            Result.fail(SlotFailure.make({ post: stored.id, ordinal, problem }));

        const fetched = (stored: StoredPost, found: Post, slot: MediaSlot) =>
          O.match(O.flatMap(A.get(found.media, slot.ordinal), best), {
            onNone: () =>
              FetchFailed.make({ detail: "no fetchable rendition" }).pipe(failure(stored, slot), Effect.succeed),
            onSome: ({ url }) =>
              bytes(url, stored.source).pipe(
                Effect.mapError(({ message }) => FetchFailed.make({ detail: message })),
                Effect.flatMap((data) =>
                  assets.ingest(data, AssetOrigin.cases.slot.make({ post: stored.id, ordinal: slot.ordinal }))
                ),
                Effect.map((ingested): Outcome => Result.succeed(ingested)),
                Effect.catchTag(
                  ["FetchFailed", "UnsupportedMedia", "SlotNotFound"],
                  flow(failure(stored, slot), Effect.succeed)
                )
              ),
          });

        const post = Effect.fn("SlotDownloads.post")(function* (stored: StoredPost) {
          const missing = A.filter(stored.slots, ({ asset }) => O.isNone(asset));
          return yield* A.match(missing, {
            onEmpty: () => Effect.succeed(A.empty<Outcome>()),
            onNonEmpty: (open) =>
              reread(stored.source).pipe(
                Effect.matchEffect({
                  onFailure: (problem) => Effect.succeed(A.map(open, (slot) => failure(stored, slot)(problem))),
                  onSuccess: (found) =>
                    Effect.forEach(open, (slot) => fetched(stored, found, slot), { concurrency: 1 }),
                })
              ),
          }).pipe(Effect.provide(services));
        });

        return {
          surface: Effect.fn("SlotDownloads.surface")(function* (key: SurfaceKey) {
            const outcomes = yield* posts.postsOn(key).pipe(Stream.mapEffect(post), Stream.runCollect);
            return summed(A.flatten(outcomes));
          }),
        };
      })
    );
}
