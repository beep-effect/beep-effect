import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import { describe, expect, it } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { constant } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import { Access, Account, Media, Post, Rendition } from "@/core/content";
import { Downloads } from "@/core/download";
import { Inventory } from "@/core/inventory";
import { Library } from "@/core/library";
import { AuthRequired, CollectionLocator, Locator, PostLocator, RedGifsTarget } from "@/core/locator";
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
import type { Platform, RedGifsTarget as Target } from "@/core/locator";

const root = "/data/files";

const source = CollectionLocator.make(
  Locator.cases.redgifs.make({ target: RedGifsTarget.cases.collection.make({ user: "example" }) })
);

const postAt = (id: string) =>
  PostLocator.make(Locator.cases.redgifs.make({ target: RedGifsTarget.cases.post.make({ id }) }));

const sent = HashMap.make(
  ["calmclip", { handle: "example", id: "calmclip", address: "https://cdn.example/clip.jpg" }],
  ["oddending", { handle: "example", id: "oddending", address: "https://cdn.example/clip.ph%25p" }],
  ["handleup", { handle: "../x", id: "1", address: "https://cdn.example/clip.jpg" }],
  ["handleslash", { handle: "a/b", id: "1", address: "https://cdn.example/clip.jpg" }],
  ["handledots", { handle: "..", id: "1", address: "https://cdn.example/clip.jpg" }],
  ["handleabsolute", { handle: "/etc", id: "1", address: "https://cdn.example/clip.jpg" }],
  ["idup", { handle: "example", id: "../x", address: "https://cdn.example/clip.jpg" }],
  ["idslash", { handle: "example", id: "a/b", address: "https://cdn.example/clip.jpg" }],
  ["iddots", { handle: "example", id: "..", address: "https://cdn.example/clip.jpg" }],
  ["idabsolute", { handle: "example", id: "/etc/passwd", address: "https://cdn.example/clip.jpg" }]
);

const silent = (platform: Platform) => ({
  posts: () => Stream.empty,
  profile: () => Effect.fail(AuthRequired.make({ platform })),
  connections: () => Stream.empty,
});

const postSentFor = (key: string) =>
  O.map(HashMap.get(sent, key), ({ handle, id, address }) =>
    Post.make({
      source: postAt(key),
      id: O.some(id),
      author: Account.cases.handle.make({ handle }),
      media: [
        Media.cases.image.make({
          access: Access.cases.full.make({ renditions: [Rendition.make({ url: new URL(address) })] }),
        }),
      ],
    })
  );

const redgifs = {
  ...silent("redgifs"),
  posts: (target: Target) =>
    Stream.fromIterable(RedGifsTarget.guards.post(target) ? A.fromOption(postSentFor(target.id)) : []),
};

const Readers = Layer.mergeAll(
  Layer.succeed(RedGifsReader, redgifs),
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

const empty = constant(Effect.succeed(Inventory.empty(source)));

const Shelf = Layer.succeed(Library, {
  get: empty,
  list: Effect.succeed([]),
  map: empty,
  watch: constant(Stream.empty),
  stop: empty,
  forget: constant(Effect.void),
  record: empty,
});

const Pixels = Layer.succeed(
  HttpClient.HttpClient,
  HttpClient.make((request) => Effect.succeed(HttpClientResponse.fromWeb(request, new Response("pixels"))))
);

const Saving = Downloads.layer(root).pipe(
  Layer.provide(Layer.mergeAll(Readers, Shelf, Pixels, Path.layer)),
  Layer.provideMerge(MemoryFileSystem.layer)
);

const written = Effect.map(MemoryFileSystem.Volume, (volume) => volume.paths());

describe("downloads", () => {
  it.layer(Saving, { timeout: "10 seconds", buildPerTest: true })((it) => {
    it.effect("saves a file under the platform and the author's handle", () =>
      Effect.gen(function* () {
        const downloads = yield* Downloads;
        const files = yield* downloads.post(source, postAt("calmclip"));
        const kept = yield* written;
        deepStrictEqual(
          A.map(files, ({ path }) => path),
          ["/data/files/redgifs/example/calmclip_0.jpg"]
        );
        deepStrictEqual(kept, ["/data/files/redgifs/example/calmclip_0.jpg"]);
      })
    );

    it.effect("names a file by its kind when the address carries an unusable extension", () =>
      Effect.gen(function* () {
        const downloads = yield* Downloads;
        yield* downloads.post(source, postAt("oddending"));
        const kept = yield* written;
        deepStrictEqual(kept, ["/data/files/redgifs/example/oddending_0.jpg"]);
      })
    );

    it.effect.each([
      "handleup",
      "handleslash",
      "handledots",
      "handleabsolute",
      "idup",
      "idslash",
      "iddots",
      "idabsolute",
    ])("refuses a post whose site data would name a path outside the download folder (%s)", (hostile) =>
      Effect.gen(function* () {
        const downloads = yield* Downloads;
        const failure = yield* downloads.post(source, postAt(hostile)).pipe(Effect.flip);
        expect(failure._tag).toBe("DownloadFailed");
        const files = yield* written;
        expect(A.filter(files, (path) => !Str.startsWith(`${root}/`)(path))).toEqual([]);
        expect(files).toEqual([]);
      })
    );
  });
});
