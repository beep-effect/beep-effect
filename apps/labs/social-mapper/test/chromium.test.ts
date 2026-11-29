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
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Stream from "effect/Stream";
import { layerWith } from "@/core/browser.playwright";
import { handleOf } from "@/core/content";
import { Downloads } from "@/core/download";
import { Options } from "@/core/feed";
import { GalleryDl } from "@/core/gallery";
import { Standing } from "@/core/inventory";
import { Library } from "@/core/library";
import { CollectionLocator, Locator, locate, OnlyFansTarget } from "@/core/locator";
import { profile } from "@/core/reader";
import { Session, Sessions } from "@/core/session";
import { layer as instagram } from "@/core/sites/instagram";
import { layer as onlyfans } from "@/core/sites/onlyfans";
import { layer as tiktok } from "@/core/sites/tiktok";
import { layer as unmapped } from "@/core/sites/unmapped";
import { layer as vsco } from "@/core/sites/vsco";
import { Inventories } from "@/core/store";
import { site } from "../server/StandIn.ts";
import type { Inventory } from "@/core/inventory";
import type { Platform } from "@/core/locator";

const chromium = "/usr/bin/chromium";

const finished = (library: typeof Library.Service, source: CollectionLocator) =>
  Effect.map(Stream.runLast(library.watch(source)), O.getOrThrow);

const numbers = (inventory: Inventory) =>
  A.sort(
    A.map(inventory.entries, ({ item }) =>
      OnlyFansTarget.guards.post(item.source.target) ? item.source.target.id : ""
    ),
    Order.String
  );

const counted = (inventory: Inventory) => ({
  posts: A.length(inventory.entries),
  images: A.reduce(inventory.entries, 0, (sum, { item }) => sum + item.images),
  videos: A.reduce(inventory.entries, 0, (sum, { item }) => sum + item.videos),
});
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
    return Downloads.layer(path.join(root, "files")).pipe(
      Layer.provide(FetchHttpClient.layer),
      Layer.provideMerge(Library.layer()),
      Layer.provideMerge(Inventories.layer),
      Layer.provide(KeyValueStore.layerFileSystem(path.join(root, "store"))),
      Layer.provideMerge(
        Layer.mergeAll(instagram(options), onlyfans(options), tiktok(options), vsco(options), unmapped)
      ),
      Layer.provideMerge(Sessions.layer(path.join(root, "sessions"))),
      Layer.provide(Layer.succeed(GalleryDl, { run: constant(Stream.empty) })),
      Layer.provide(
        Layer.provide(layerWith({ executable: O.some(chromium), sandbox: false }), NodeChildProcessSpawner.layer)
      ),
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

const walked = Effect.fn("walked")(function* (address: string) {
  const library = yield* Library;
  const downloads = yield* Downloads;
  const fs = yield* FileSystem.FileSystem;
  const source = yield* locate(address).pipe(Effect.map(CollectionLocator.make));
  yield* library.map(source, "fresh");
  const mapped = yield* finished(library, source);
  const owner = yield* profile(source);
  const files = yield* downloads.pending(source);
  const texts = yield* Effect.forEach(files, (file) => fs.readFileString(file.path), { concurrency: 1 });
  return { mapped, owner, files, texts, source };
});

const Served = Layer.effectDiscard(Effect.flatMap(HttpServer.HttpServer, (server) => server.serve(site))).pipe(
  Layer.provideMerge(NodeHttpServer.layerTest)
);

it.layer(Served, { timeout: "180 seconds", excludeTestServices: true })((it) => {
  it.layer(Stack, { timeout: "60 seconds", buildPerTest: true })((it) => {
    it.effect("signs in once, then maps, reads and downloads through a real browser", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        if (!(yield* fs.exists(chromium))) {
          return;
        }
        const source = CollectionLocator.make(
          Locator.cases.onlyfans.make({ target: OnlyFansTarget.cases.collection.make({ user: "example" }) })
        );
        const library = yield* Library;
        const sessions = yield* Sessions;
        const downloads = yield* Downloads;

        yield* library.map(source, "fresh");
        const refused = yield* finished(library, source);
        expect(Standing.guards.failed(refused.standing) && refused.standing.failure._tag).toBe("AuthRequired");

        yield* signIn("onlyfans");
        const kept = yield* sessions.list;
        expect(kept).toEqual([Session.make({ platform: "onlyfans" })]);

        yield* library.map(source, "fresh");
        const mapped = yield* finished(library, source);
        expect(Standing.guards.complete(mapped.standing)).toBe(true);
        expect(numbers(mapped)).toEqual(["301", "302", "303"]);
        expect(mapped.pages).toBe(3);
        expect(A.map(mapped.entries, ({ item }) => item.locked)).toContain(1);

        const owner = yield* profile(source);
        expect(owner.verified).toBe(true);

        const files = yield* downloads.pending(source);
        expect(files).toHaveLength(1);
        const first = yield* Effect.fromOption(A.head(files));
        const text = yield* fs.readFileString(first.path);
        expect(text).toBe("not really a jpeg");
        const after = yield* library.get(source);
        expect(A.flatMap(after.entries, ({ files: saved }) => saved)).toHaveLength(1);
        const holder = yield* Effect.fromOption(
          A.findFirst(after.entries, ({ files: saved }) => A.isReadonlyArrayNonEmpty(saved))
        );
        const again = yield* downloads.post(source, holder.item.source);
        expect(again).toEqual([]);
      })
    );

    it.effect("maps a VSCO gallery from the page's own data and its later fetches, with no sign-in", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        if (!(yield* fs.exists(chromium))) {
          return;
        }
        const { files, mapped, owner, texts } = yield* walked("https://vsco.co/vscoexample/gallery");
        expect(Standing.guards.complete(mapped.standing)).toBe(true);
        expect(counted(mapped)).toEqual({ posts: 3, images: 2, videos: 1 });
        expect(O.getOrElse(owner.account.name, () => "")).toBe("Vsco Example");
        expect(files).toHaveLength(2);
        expect(texts).toEqual(["not really a jpeg", "not really a jpeg"]);
      })
    );

    it.effect("maps a TikTok profile, photo posts included, once signed in", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        if (!(yield* fs.exists(chromium))) {
          return;
        }
        const library = yield* Library;
        const source = yield* locate("https://www.tiktok.com/@ttexample").pipe(Effect.map(CollectionLocator.make));
        yield* library.map(source, "fresh");
        const refused = yield* finished(library, source);
        expect(Standing.guards.failed(refused.standing) && refused.standing.failure._tag).toBe("AuthRequired");

        yield* signIn("tiktok");
        const { files, mapped, owner } = yield* walked("https://www.tiktok.com/@ttexample");
        expect(Standing.guards.complete(mapped.standing)).toBe(true);
        expect(counted(mapped)).toEqual({ posts: 3, images: 2, videos: 2 });
        assertSome(handleOf(owner.account), "ttexample");
        expect(owner.verified).toBe(true);
        expect(files).toHaveLength(4);
      })
    );
  });
});
