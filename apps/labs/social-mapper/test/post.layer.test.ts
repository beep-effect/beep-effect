import * as Ids from "@beep/party-domain/Ids";
import { describe, it } from "@effect/vitest";
import { assertNone, assertSome, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as Stream from "effect/Stream";
import { Account, Accounts } from "@/core/account";
import { AssetOrigin, Assets } from "@/core/asset";
import { Account as Seen } from "@/core/content";
import { PostId, Posts, StoredPost } from "@/core/post";
import { Surface, SurfaceKey } from "@/core/surface";
import { grid, looks, png, readPost, TempStore } from "./store.layer.ts";

const owner = Effect.gen(function* () {
  const accounts = yield* Accounts;
  return yield* accounts.observe("instagram", Seen.cases.id.make({ id: "1", handle: O.some("owner") }));
});

const gallery = readPost({
  source: "https://www.instagram.com/p/CxYz_12-aa",
  id: "3001",
  author: { by: "id", id: "2", handle: "poster" },
  collaborators: [{ by: "id", id: "3", handle: "partner" }],
  body: { text: "with @owner", entities: [{ kind: "mention", account: { by: "handle", handle: "owner" } }] },
  media: [
    { kind: "image", id: "m1" },
    {
      kind: "image",
      id: "m2",
      tags: [
        { account: { by: "id", id: "1", handle: "owner" }, position: { x: 0.5, y: 0.25 } },
        { account: { by: "id", id: "1", handle: "owner" } },
      ],
    },
    { kind: "video" },
  ],
  publishedAt: 2_000,
});

const later = readPost({
  source: "https://www.instagram.com/p/CxYz_12-bb",
  author: { by: "id", id: "1", handle: "owner" },
  media: [{ kind: "image" }],
  publishedAt: 3_000,
});

const undated = readPost({
  source: "https://www.instagram.com/p/CxYz_12-cc",
  author: { by: "id", id: "1", handle: "owner" },
  media: [],
});

describe("Posts surfaces", () => {
  it.layer(TempStore, { timeout: "10 seconds", buildPerTest: true })((it) => {
    it.effect("stores, replaces and lists the surfaces of an account", () =>
      Effect.gen(function* () {
        const posts = yield* Posts;
        const account = yield* owner;
        const key = SurfaceKey.make({ account: account.id, listing: grid("tagged") });
        const absent = yield* posts.surface(key);
        assertNone(absent);
        yield* posts.putSurface(Surface.empty(key));
        yield* posts.putSurface(Surface.make({ key, pages: 3 }));
        yield* posts.putSurface(Surface.empty(SurfaceKey.make({ account: account.id, listing: grid("posts") })));
        const replaced = yield* posts.surface(key);
        assertSome(
          O.map(replaced, ({ pages }) => pages),
          3
        );
        const listed = yield* posts.surfaces(account.id);
        strictEqual(A.length(listed), 2);
        const missing = SurfaceKey.make({
          account: Ids.AccountId.make("party-acct:instagram:99"),
          listing: grid("posts"),
        });
        strictEqual((yield* Effect.flip(posts.putSurface(Surface.empty(missing))))._tag, "AccountNotFound");
      })
    );
  });
});

describe("Posts.record", () => {
  it.layer(TempStore, { timeout: "10 seconds", buildPerTest: true })((it) => {
    it.effect("observes every account a post names and keeps its slots in gallery order", () =>
      Effect.gen(function* () {
        const posts = yield* Posts;
        const accounts = yield* Accounts;
        const account = yield* owner;
        const key = SurfaceKey.make({ account: account.id, listing: grid("tagged") });
        const stored = yield* posts.record(key, gallery);
        const poster = yield* accounts.observe("instagram", Seen.cases.id.make({ id: "2" }));
        const partner = yield* accounts.observe("instagram", Seen.cases.id.make({ id: "3" }));
        strictEqual(stored.author, poster.id);
        deepStrictEqual(stored.collaborators, [partner.id]);
        deepStrictEqual(stored.mentions, [account.id]);
        deepStrictEqual(stored.discoveredOn, [key]);
        deepStrictEqual(
          A.map(stored.slots, ({ ordinal, kind }) => [ordinal, kind]),
          [
            [0, "image"],
            [1, "image"],
            [2, "video"],
          ]
        );
        deepStrictEqual(
          A.map(stored.slots, ({ tags }) => A.length(tags)),
          [0, 1, 0]
        );
        assertSome(
          O.map(A.get(stored.slots, 1), ({ tags }) => A.map(tags, ({ position }) => O.isSome(position))),
          [true]
        );
        const reread = yield* posts.post(stored.id);
        assertSome(reread, stored);
        const unknown = yield* posts.post(PostId.make("post:99"));
        assertNone(unknown);
        const held = yield* accounts.get(poster.id);
        assertSome(Account.handle(held), Account.handle(poster).pipe(O.getOrThrow));
      })
    );

    it.effect("merges a re-record: surfaces add up and a saved slot asset is never dropped", () =>
      Effect.gen(function* () {
        const posts = yield* Posts;
        const assets = yield* Assets;
        const account = yield* owner;
        const tagged = SurfaceKey.make({ account: account.id, listing: grid("tagged") });
        const reels = SurfaceKey.make({ account: account.id, listing: grid("reels") });
        const first = yield* posts.record(tagged, gallery);
        const { asset } = yield* assets.ingest(
          png(7, looks.flat),
          AssetOrigin.cases.slot.make({ post: first.id, ordinal: 2 })
        );
        const shorter = readPost({
          source: "https://www.instagram.com/p/CxYz_12-aa",
          author: { by: "id", id: "2", handle: "poster" },
          media: [{ kind: "image" }],
        });
        const again = yield* posts.record(reels, shorter);
        strictEqual(again.id, first.id);
        deepStrictEqual(again.discoveredOn, [tagged, reels]);
        strictEqual(A.length(again.slots), 3);
        assertSome(
          O.flatMap(A.get(again.slots, 2), ({ asset: held }) => held),
          asset.id
        );
        deepStrictEqual(again.publishedAt, first.publishedAt);
        const twice = yield* posts.record(reels, shorter);
        deepStrictEqual(twice.discoveredOn, [tagged, reels]);
      })
    );

    it.effect("refuses a surface of an account that is not held", () =>
      Effect.gen(function* () {
        const posts = yield* Posts;
        const key = SurfaceKey.make({ account: Ids.AccountId.make("party-acct:instagram:99"), listing: grid("posts") });
        strictEqual((yield* Effect.flip(posts.record(key, gallery)))._tag, "AccountNotFound");
      })
    );
  });
});

describe("Posts reads", () => {
  it.layer(TempStore, { timeout: "10 seconds", buildPerTest: true })((it) => {
    it.effect("lists a surface newest first with undated posts last", () =>
      Effect.gen(function* () {
        const posts = yield* Posts;
        const account = yield* owner;
        const key = SurfaceKey.make({ account: account.id, listing: grid("posts") });
        const a = yield* posts.record(key, gallery);
        const b = yield* posts.record(key, later);
        const c = yield* posts.record(key, undated);
        const listed = yield* Stream.runCollect(posts.postsOn(key));
        deepStrictEqual(
          A.map(listed, ({ id }) => id),
          [b.id, a.id, c.id]
        );
      })
    );

    it.effect("derives tagged, mentioned and collaborated edges in both directions and no follows", () =>
      Effect.gen(function* () {
        const posts = yield* Posts;
        const account = yield* owner;
        const key = SurfaceKey.make({ account: account.id, listing: grid("tagged") });
        const stored = yield* posts.record(key, gallery);
        const toOwner = yield* Stream.runCollect(posts.edges(account.id));
        deepStrictEqual(
          A.map(toOwner, ({ relation }) => relation),
          ["tagged", "mentioned"]
        );
        const fromPoster = yield* Stream.runCollect(posts.edges(stored.author));
        deepStrictEqual(
          A.map(fromPoster, ({ relation }) => relation),
          ["tagged", "mentioned", "collaborated"]
        );
        deepStrictEqual(StoredPost.edges(stored), fromPoster);
      })
    );
  });
});
