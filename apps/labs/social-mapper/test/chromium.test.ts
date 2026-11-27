import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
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

const standIn = Effect.gen(function* () {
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
  const services = yield* Layer.build(
    Downloads.layer(path.join(root, "files")).pipe(
      Layer.provide(FetchHttpClient.layer),
      Layer.provideMerge(Library.layer()),
      Layer.provideMerge(Inventories.layer),
      Layer.provide(KeyValueStore.layerFileSystem(path.join(root, "store"))),
      Layer.provideMerge(
        Layer.mergeAll(instagram(options), onlyfans(options), tiktok(options), vsco(options), unmapped)
      ),
      Layer.provideMerge(Sessions.layer(path.join(root, "sessions"))),
      Layer.provide(Layer.provide(layerWith({ executable: O.some(chromium) }), NodeServices.layer))
    )
  );
  return { origin, services };
});

const signIn = Effect.fn("signIn")(function* (platform: Platform, origin: URL) {
  const sessions = yield* Sessions;
  yield* Effect.scoped(
    Effect.gen(function* () {
      const tab = yield* sessions.tab(Session.make({ platform }));
      yield* tab.visit(new URL("/signin", origin)).pipe(Stream.take(4), Stream.runDrain);
    })
  );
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
  it.effect("signs in once, then maps, reads and downloads through a real browser", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      if (!(yield* fs.exists(chromium))) {
        return;
      }
      const { origin, services } = yield* standIn;
      const source = CollectionLocator.make(
        Locator.cases.onlyfans.make({ target: OnlyFansTarget.cases.collection.make({ user: "example" }) })
      );
      yield* Effect.gen(function* () {
        const library = yield* Library;
        const sessions = yield* Sessions;
        const downloads = yield* Downloads;

        yield* library.map(source, "fresh");
        const refused = yield* finished(library, source);
        expect(Standing.guards.failed(refused.standing) && refused.standing.failure._tag).toBe("AuthRequired");

        yield* signIn("onlyfans", origin);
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
      }).pipe(Effect.provide(services));
    })
  );

  it.effect("maps a VSCO gallery from the page's own data and its later fetches, with no sign-in", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      if (!(yield* fs.exists(chromium))) {
        return;
      }
      const { services } = yield* standIn;
      const { files, mapped, owner, texts } = yield* walked("https://vsco.co/vscoexample/gallery").pipe(
        Effect.provide(services)
      );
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
      const { origin, services } = yield* standIn;
      yield* Effect.gen(function* () {
        const library = yield* Library;
        const source = yield* locate("https://www.tiktok.com/@ttexample").pipe(Effect.map(CollectionLocator.make));
        yield* library.map(source, "fresh");
        const refused = yield* finished(library, source);
        expect(Standing.guards.failed(refused.standing) && refused.standing.failure._tag).toBe("AuthRequired");

        yield* signIn("tiktok", origin);
        const { files, mapped, owner } = yield* walked("https://www.tiktok.com/@ttexample");
        expect(Standing.guards.complete(mapped.standing)).toBe(true);
        expect(counted(mapped)).toEqual({ posts: 3, images: 2, videos: 2 });
        expect(handleOf(owner.account)).toEqual(O.some("ttexample"));
        expect(owner.verified).toBe(true);
        expect(files).toHaveLength(4);
      }).pipe(Effect.provide(services));
    })
  );

  it.effect("maps an Instagram grid out of answers that all come from one address", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      if (!(yield* fs.exists(chromium))) {
        return;
      }
      const { origin, services } = yield* standIn;
      yield* Effect.gen(function* () {
        yield* signIn("instagram", origin);
        const { files, mapped, owner } = yield* walked("https://www.instagram.com/igexample/");
        expect(Standing.guards.complete(mapped.standing)).toBe(true);
        expect(counted(mapped)).toEqual({ posts: 3, images: 2, videos: 2 });
        expect(mapped.pages).toBe(2);
        expect(handleOf(owner.account)).toEqual(O.some("igexample"));
        expect(owner.verified).toBe(true);
        expect(files).toHaveLength(4);
      }).pipe(Effect.provide(services));
    })
  );
});
