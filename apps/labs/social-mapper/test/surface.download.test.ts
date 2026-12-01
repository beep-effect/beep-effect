import * as Ids from "@beep/party-domain/Ids";
import * as Sha256 from "@beep/schema/Sha256";
import { describe, expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as ByteSize from "effect/ByteSize";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { constant } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import { AssetNotFound, AssetOrigin, Assets, Dimensions, ImageAsset, Ingested, UnsupportedMedia } from "@/core/asset";
import { Access, Media, Post, Rendition, Account as SiteAccount } from "@/core/content";
import { AuthRequired, Locator, PostLocator, RedGifsTarget } from "@/core/locator";
import { MediaSlot, PostId, Posts, SlotNotFound, StoredPost } from "@/core/post";
import {
  DzenReader,
  FacebookReader,
  FanslyReader,
  InstagramReader,
  OnlyFansReader,
  PinterestReader,
  RedditReader,
  RedGifsReader,
  SnapchatReader,
  ThreadsReader,
  TikTokReader,
  VscoReader,
  XReader,
  YouTubeReader,
} from "@/core/reader";
import { StorageFailed } from "@/core/storage";
import { SurfaceKey, SurfaceListing } from "@/core/surface";
import { FetchFailed, SlotDownloads } from "@/core/surface.download";
import type { Platform } from "@/core/locator";

const key = SurfaceKey.make({
  account: Ids.AccountId.make("party-acct:owner"),
  listing: SurfaceListing.cases.redgifs.make({}),
});

const failing = SurfaceKey.make({
  account: Ids.AccountId.make("party-acct:failing"),
  listing: SurfaceListing.cases.redgifs.make({}),
});

const isFetchFailed = S.is(FetchFailed);

const sha = Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");

const locator = (id: string) =>
  PostLocator.make(Locator.cases.redgifs.make({ target: RedGifsTarget.cases.post.make({ id }) }));

const stored = (id: string, slots: ReadonlyArray<boolean>) =>
  StoredPost.make({
    id: PostId.make(`post:${id}`),
    source: locator(id),
    author: key.account,
    discoveredOn: [key],
    observedAt: DateTime.makeUnsafe(0),
    slots: A.map(slots, (saved, ordinal) =>
      MediaSlot.make({ ordinal, kind: "image", asset: saved ? O.some(sha) : O.none() })
    ),
  });

const listed = HashMap.make(
  [
    key,
    [
      stored("fresh", [false, true]),
      stored("held", [false]),
      stored("done", [true]),
      stored("gone", [false, false]),
      stored("short", [false, false]),
      stored("broken", [false]),
      stored("pdf", [false]),
      stored("slotless", [false]),
    ],
  ],
  [failing, [stored("dbdown", [false])]]
);

const picture = (name: string) =>
  Media.cases.image.make({
    access: Access.cases.full.make({ renditions: [Rendition.make({ url: new URL(`https://cdn.example/${name}`) })] }),
  });

const read = (target: RedGifsTarget) =>
  Stream.fromIterable(
    RedGifsTarget.guards.post(target) && target.id !== "gone"
      ? [
          Post.make({
            source: locator(target.id),
            author: SiteAccount.cases.handle.make({ handle: "example" }),
            media:
              target.id === "short" ? [picture("short.jpg")] : [picture(`${target.id}.jpg`), picture("second.jpg")],
          }),
        ]
      : []
  );

const silent = (platform: Platform) => ({
  posts: () => Stream.empty,
  profile: () => Effect.fail(AuthRequired.make({ platform })),
  connections: () => Stream.empty,
});

const Readers = Layer.mergeAll(
  Layer.succeed(RedGifsReader, { ...silent("redgifs"), posts: read }),
  Layer.succeed(XReader, silent("x")),
  Layer.succeed(YouTubeReader, silent("youtube")),
  Layer.succeed(FacebookReader, silent("facebook")),
  Layer.succeed(FanslyReader, silent("fansly")),
  Layer.succeed(InstagramReader, silent("instagram")),
  Layer.succeed(OnlyFansReader, silent("onlyfans")),
  Layer.succeed(PinterestReader, silent("pinterest")),
  Layer.succeed(SnapchatReader, silent("snapchat")),
  Layer.succeed(ThreadsReader, silent("threads")),
  Layer.succeed(TikTokReader, silent("tiktok")),
  Layer.succeed(VscoReader, silent("vsco")),
  Layer.succeed(RedditReader, silent("reddit")),
  Layer.succeed(DzenReader, silent("dzen"))
);

const Cdn = Layer.succeed(
  HttpClient.HttpClient,
  HttpClient.make((request, url) =>
    Effect.succeed(
      HttpClientResponse.fromWeb(
        request,
        Str.startsWith("https://www.redgifs.com/")(request.headers.referer ?? "") &&
          !Str.includes("broken")(url.pathname)
          ? new Response(url.pathname)
          : new Response("refused", { status: 404 })
      )
    )
  )
);

const Shelf = Layer.succeed(Posts, {
  surfaces: constant(Effect.succeed([])),
  surface: constant(Effect.succeedNone),
  putSurface: constant(Effect.void),
  record: constant(Effect.fail(StorageFailed.make({ detail: "not in this test" }))),
  post: constant(Effect.succeedNone),
  postsOn: (target) => Stream.fromIterable(O.getOrElse(HashMap.get(listed, target), A.empty)),
  edges: constant(Stream.empty),
  touching: constant(Effect.succeed([])),
  holding: constant(Effect.succeed([])),
});

const asset = ImageAsset.make({
  id: sha,
  bytes: ByteSize.bytes(16),
  mediaType: "image/jpeg",
  dimensions: Dimensions.make({ width: 10, height: 10 }),
  savedAt: DateTime.makeUnsafe(0),
});

class Origins extends Context.Service<Origins, Ref.Ref<ReadonlyArray<string>>>()(
  "@beep/social-mapper/test/surface.download.test/Origins"
) {}

const refusals = HashMap.make(
  ["post:pdf", UnsupportedMedia.make({ detail: "application/pdf" })],
  ["post:slotless", SlotNotFound.make({ post: PostId.make("post:slotless"), ordinal: 0 })],
  ["post:dbdown", StorageFailed.make({ detail: "database is locked" })]
);

const Store = Layer.effect(
  Assets,
  Origins.useSync((origins) => ({
    ingest: Effect.fn("Assets.ingest")(function* (data: Uint8Array, origin: AssetOrigin) {
      const post = AssetOrigin.guards.slot(origin) ? origin.post : "upload";
      yield* Ref.update(
        origins,
        A.append(`${post}#${AssetOrigin.guards.slot(origin) ? origin.ordinal : 0}:${data.length}`)
      );
      const refused = HashMap.get(refusals, post);
      if (O.isSome(refused)) {
        return yield* refused.value;
      }
      return Ingested.make({ asset, alreadyHeld: Str.startsWith("post:held")(post) });
    }),
    locate: Effect.fn("Assets.locate")(function* (held: Sha256.Sha256Hex) {
      return yield* AssetNotFound.make({ asset: held });
    }),
    nearGroups: constant(Effect.succeed([])),
    rebuildView: Effect.void,
    describe: Effect.fn("Assets.describe")(function* (held: Sha256.Sha256Hex) {
      return yield* AssetNotFound.make({ asset: held });
    }),
  }))
).pipe(Layer.provideMerge(Layer.effect(Origins, Ref.make<ReadonlyArray<string>>([]))));

const Downloading = SlotDownloads.layer.pipe(Layer.provideMerge(Layer.mergeAll(Store, Shelf, Readers, Cdn)));

describe("slot downloads", () => {
  it.layer(Downloading, { timeout: "10 seconds", buildPerTest: true })((it) => {
    it.effect("saves every slot with no asset and reports each one that would not save", () =>
      Effect.gen(function* () {
        const report = yield* SlotDownloads.use((downloads) => downloads.surface(key));
        expect(report.saved).toBe(2);
        expect(report.held).toBe(1);
        expect(A.map(report.failures, ({ post, ordinal, problem }) => [post, ordinal, problem._tag])).toEqual([
          ["post:gone", 0, "Unavailable"],
          ["post:gone", 1, "Unavailable"],
          ["post:short", 1, "FetchFailed"],
          ["post:broken", 0, "FetchFailed"],
          ["post:pdf", 0, "UnsupportedMedia"],
          ["post:slotless", 0, "SlotNotFound"],
        ]);
        const details = A.getSomes(
          A.map(report.failures, ({ problem }) => (isFetchFailed(problem) ? O.some(problem.detail) : O.none()))
        );
        expect(details[0]).toBe("no fetchable rendition");
        expect(A.map(details, Str.isNonEmpty)).toEqual([true, true]);
        const origins = yield* Origins.use(Ref.get);
        expect(origins).toEqual([
          "post:fresh#0:10",
          "post:held#0:9",
          "post:short#0:10",
          "post:pdf#0:8",
          "post:slotless#0:13",
        ]);
      })
    );

    it.effect("stops when the database refuses an asset", () =>
      Effect.gen(function* () {
        const refused = yield* SlotDownloads.use((downloads) => downloads.surface(failing)).pipe(Effect.flip);
        expect(refused.detail).toBe("database is locked");
      })
    );
  });
});
