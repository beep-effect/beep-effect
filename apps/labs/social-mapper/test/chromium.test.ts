import * as NodeChildProcessSpawner from "@effect/platform-node/NodeChildProcessSpawner";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import { expect, it } from "@effect/vitest";
import { assertSome } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { constant } from "effect/Function";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpServer from "effect/http/HttpServer";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";
import { AccountQuery, Accounts } from "@/core/account";
import { layerWith } from "@/core/browser.playwright";
import { handleOf } from "@/core/content";
import { Options } from "@/core/feed";
import { GalleryDl } from "@/core/gallery";
import { CollectionLocator, locate, OnlyFansTarget } from "@/core/locator";
import { Posts } from "@/core/post";
import { profile } from "@/core/reader";
import { Session, Sessions } from "@/core/session";
import { layer as instagram } from "@/core/sites/instagram";
import { layer as onlyfans } from "@/core/sites/onlyfans";
import { layer as tiktok } from "@/core/sites/tiktok";
import { layer as unmapped } from "@/core/sites/unmapped";
import { layer as vsco } from "@/core/sites/vsco";
import { Standing } from "@/core/standing";
import { SurfaceKey, SurfaceListing } from "@/core/surface";
import { SlotDownloads } from "@/core/surface.download";
import { SurfaceRuns } from "@/core/surface.runs";
import { site } from "../server/StandIn.ts";
import { TempStore } from "./store.layer.ts";
import type { Platform } from "@/core/locator";
import type { StoredPost } from "@/core/post";

const chromium = "/usr/bin/chromium";

const numbers = (posts: ReadonlyArray<StoredPost>) =>
  A.sort(
    A.map(posts, ({ source }) => (OnlyFansTarget.guards.post(source.target) ? source.target.id : "")),
    Order.String
  );

const kinds = (posts: ReadonlyArray<StoredPost>) => ({
  posts: A.length(posts),
  images: A.length(
    A.filter(
      A.flatMap(posts, ({ slots }) => slots),
      ({ kind }) => kind === "image"
    )
  ),
  videos: A.length(
    A.filter(
      A.flatMap(posts, ({ slots }) => slots),
      ({ kind }) => kind === "video"
    )
  ),
});

const saved = (posts: ReadonlyArray<StoredPost>) =>
  A.length(
    A.filter(
      A.flatMap(posts, ({ slots }) => slots),
      ({ asset }) => O.isSome(asset)
    )
  );

class StandIn extends Context.Service<StandIn, { readonly origin: URL }>()(
  "@beep/social-mapper/test/chromium.test/StandIn"
) {}

const Stack = Layer.unwrap(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const server = yield* HttpServer.HttpServer;
    const origin = new URL(HttpServer.formatAddress(server.address));
    const root = yield* fs.makeTempDirectoryScoped();
    const options = Options.make({
      origin: O.some(origin),
      media: [origin.host],
      moved: Duration.millis(50),
      still: Duration.millis(100),
    });
    const Sites = Layer.mergeAll(instagram(options), onlyfans(options), tiktok(options), vsco(options), unmapped).pipe(
      Layer.provideMerge(Sessions.layer(path.join(root, "sessions"))),
      Layer.provide(Layer.succeed(GalleryDl, { run: constant(Stream.empty) })),
      Layer.provide(
        Layer.provide(layerWith({ executable: O.some(chromium), sandbox: false }), NodeChildProcessSpawner.layer)
      )
    );
    return Layer.merge(SurfaceRuns.layer(), SlotDownloads.layer).pipe(
      Layer.provideMerge(Layer.merge(Sites, FetchHttpClient.layer)),
      Layer.provideMerge(TempStore),
      Layer.merge(Layer.succeed(StandIn, { origin }))
    );
  })
);

const signIn = Effect.fn("signIn")(function* (platform: Platform) {
  const sessions = yield* Sessions;
  const { origin } = yield* StandIn;
  yield* Effect.scoped(
    Effect.gen(function* () {
      const tab = yield* sessions.tab(Session.make({ platform }));
      yield* tab.visit(new URL("/signin", origin)).pipe(Stream.take(4), Stream.runDrain);
    })
  );
  const kept = yield* sessions.list;
  expect(kept).toContainEqual(Session.make({ platform }));
});

const surfaceOf = Effect.fn("surfaceOf")(function* (address: string, listing: SurfaceListing) {
  const locator = yield* locate(address).pipe(Effect.map(CollectionLocator.make));
  const account = yield* Accounts.use((accounts) => accounts.resolve(AccountQuery.cases.url.make({ locator })));
  return { key: SurfaceKey.make({ account: account.id, listing }), locator };
});

const mapped = Effect.fn("mapped")(function* (key: SurfaceKey) {
  const runs = yield* SurfaceRuns;
  yield* runs.map(key, "fresh");
  return yield* Effect.flatMap(Stream.runLast(runs.watch(key)), Effect.fromOption);
});

const kept = (key: SurfaceKey) => Posts.use((posts) => Stream.runCollect(posts.postsOn(key)));

const walked = Effect.fn("walked")(function* (address: string, listing: SurfaceListing) {
  const { key, locator } = yield* surfaceOf(address, listing);
  const surface = yield* mapped(key);
  const owner = yield* profile(locator);
  const report = yield* SlotDownloads.use((downloads) => downloads.surface(key));
  const posts = yield* kept(key);
  return { surface, owner, report, posts };
});

const Served = Layer.effectDiscard(Effect.flatMap(HttpServer.HttpServer, (server) => server.serve(site))).pipe(
  Layer.provideMerge(NodeHttpServer.layerTest)
);

it.layer(Served, { timeout: "180 seconds", excludeTestServices: true })((it) => {
  it.layer(Stack, { timeout: "60 seconds", buildPerTest: true })((it) => {
    it.effect("signs in once, then maps a surface, reads its owner and saves its slots through a real browser", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        if (!(yield* fs.exists(chromium))) {
          return;
        }
        const listing = SurfaceListing.cases.onlyfans.make({});
        const { key, locator } = yield* surfaceOf("https://onlyfans.com/example", listing);
        const sessions = yield* Sessions;
        const downloads = yield* SlotDownloads;

        const refused = yield* mapped(key);
        expect(Standing.guards.failed(refused.standing) && refused.standing.failure._tag).toBe("AuthRequired");

        yield* signIn("onlyfans");
        const signedIn = yield* sessions.list;
        expect(signedIn).toEqual([Session.make({ platform: "onlyfans" })]);

        const surface = yield* mapped(key);
        expect(Standing.guards.complete(surface.standing)).toBe(true);
        expect(surface.pages).toBe(3);
        const posts = yield* kept(key);
        expect(numbers(posts)).toEqual(["301", "302", "303"]);

        const owner = yield* profile(locator);
        expect(owner.verified).toBe(true);

        const report = yield* downloads.surface(key);
        expect(report.saved).toBe(1);
        const after = yield* kept(key);
        expect(saved(after)).toBe(1);
        const again = yield* downloads.surface(key);
        expect(again.saved).toBe(0);
      })
    );

    it.effect("maps a VSCO gallery from the page's own data and its later fetches, with no sign-in", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        if (!(yield* fs.exists(chromium))) {
          return;
        }
        const { owner, posts, report, surface } = yield* walked(
          "https://vsco.co/vscoexample/gallery",
          SurfaceListing.cases.vsco.make({})
        );
        expect(Standing.guards.complete(surface.standing)).toBe(true);
        expect(kinds(posts)).toEqual({ posts: 3, images: 2, videos: 1 });
        expect(O.getOrElse(owner.account.name, () => "")).toBe("Vsco Example");
        expect(report.saved + report.held).toBe(saved(posts));
        expect(saved(posts)).toBeGreaterThanOrEqual(2);
      })
    );

    it.effect("maps a VSCO gallery whose page embeds no posts from the listing the page fetches", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        if (!(yield* fs.exists(chromium))) {
          return;
        }
        const { owner, posts, surface } = yield* walked(
          "https://vsco.co/vscolate/gallery",
          SurfaceListing.cases.vsco.make({})
        );
        expect(Standing.guards.complete(surface.standing)).toBe(true);
        expect(kinds(posts)).toEqual({ posts: 1, images: 1, videos: 0 });
        expect(O.getOrElse(owner.account.name, () => "")).toBe("Vsco Late");
      })
    );

    it.effect("reports a VSCO gallery whose listing the site refuses as needing a sign-in, not as complete", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        if (!(yield* fs.exists(chromium))) {
          return;
        }
        const { key } = yield* surfaceOf("https://vsco.co/vscoshut/gallery", SurfaceListing.cases.vsco.make({}));
        const refused = yield* mapped(key);
        expect(Standing.guards.failed(refused.standing) && refused.standing.failure._tag).toBe("AuthRequired");
      })
    );

    it.effect("maps a TikTok profile, photo posts included, once signed in", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        if (!(yield* fs.exists(chromium))) {
          return;
        }
        const listing = SurfaceListing.cases.tiktok.make({});
        const { key } = yield* surfaceOf("https://www.tiktok.com/@ttexample", listing);
        const refused = yield* mapped(key);
        expect(Standing.guards.failed(refused.standing) && refused.standing.failure._tag).toBe("AuthRequired");

        yield* signIn("tiktok");
        const { owner, posts, surface } = yield* walked("https://www.tiktok.com/@ttexample", listing);
        expect(Standing.guards.complete(surface.standing)).toBe(true);
        expect(kinds(posts)).toEqual({ posts: 3, images: 2, videos: 2 });
        assertSome(handleOf(owner.account), "ttexample");
        expect(owner.verified).toBe(true);
        expect(saved(posts)).toBe(4);
      })
    );
  });
});
