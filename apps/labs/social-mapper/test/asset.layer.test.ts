import * as Sha256 from "@beep/schema/Sha256";
import { PartyId } from "@beep/shared-domain/identity/Party";
import { describe, it } from "@effect/vitest";
import { assertFalse, assertTrue, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as F from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { Accounts } from "@/core/account";
import { Asset, AssetOrigin, Assets, NearGroup, PerceptualHash, UnsupportedMedia } from "@/core/asset";
import { AssetsLayer } from "@/core/asset.layer";
import { Account as Seen } from "@/core/content";
import { LibraryDatabase } from "@/core/database";
import { Depiction, Depictions, Judgement, Producer } from "@/core/depiction";
import { Images } from "@/core/image";
import { Links } from "@/core/link";
import { Parties, PartyDraft, PartyProfile } from "@/core/party";
import { PostId, Posts } from "@/core/post";
import { SurfaceKey } from "@/core/surface";
import { grid, LibraryRoot, looks, mp4, png, readPost, TempStore } from "./store.layer.ts";

const upload = AssetOrigin.cases.upload.make({});

const hashOf = S.decodeEffect(Sha256.Sha256HexFromBytes);

const human = Judgement.make({
  verdict: "depicted",
  producer: Producer.cases.human.make({ at: DateTime.makeUnsafe(0) }),
});

const ingested = Effect.fn("ingested")(function* (bytes: Uint8Array) {
  const assets = yield* Assets;
  const { asset } = yield* assets.ingest(bytes, upload);
  return asset;
});

const isPart = Str.endsWith(".part");

const isPng = Str.endsWith(".png");

const tree = Effect.fn("tree")(function* (folder: string) {
  const fs = yield* FileSystem.FileSystem;
  const entries = yield* fs.readDirectory(folder, { recursive: true });
  return A.sort(entries, Order.String);
});

describe("Assets.ingest", () => {
  it.layer(TempStore, { timeout: "10 seconds", buildPerTest: true })((it) => {
    it.effect("stores bytes once under their hash and reports a second ingest as already held", () =>
      Effect.gen(function* () {
        const assets = yield* Assets;
        const fs = yield* FileSystem.FileSystem;
        const bytes = png(1, looks.far);
        const first = yield* assets.ingest(bytes, upload);
        const second = yield* assets.ingest(bytes, upload);
        assertFalse(first.alreadyHeld);
        assertTrue(second.alreadyHeld);
        deepStrictEqual(second.asset, first.asset);
        const hash = yield* hashOf(bytes);
        strictEqual(first.asset.id, hash);
        strictEqual(first.asset.kind, "image");
        const held = yield* assets.locate(first.asset.id);
        const read = yield* fs.readFile(held.path);
        deepStrictEqual(Array.from(read), Array.from(bytes));
        assertTrue(F.pipe(held.path, Str.endsWith(`${first.asset.id}.png`)));
        const root = yield* LibraryRoot;
        const entries = yield* tree(root);
        const leftovers = A.filter(entries, isPart);
        deepStrictEqual(leftovers, []);
      })
    );

    it.effect("measures a picture and hashes how it looks, and keeps a video by its bytes alone", () =>
      Effect.gen(function* () {
        const picture = yield* ingested(png(1, looks.flat));
        const video = yield* ingested(mp4(1));
        deepStrictEqual(
          Asset.match(picture, {
            image: ({ dimensions, perceptualHash }) => [dimensions.width, O.getOrNull(perceptualHash)],
            video: () => [],
          }),
          [100, PerceptualHash.make("000000000000000000000000000000000000")]
        );
        strictEqual(video.kind, "video");
      })
    );

    it.effect("refuses bytes that are not a picture or video it can read", () =>
      Effect.gen(function* () {
        const assets = yield* Assets;
        const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
        strictEqual((yield* Effect.flip(assets.ingest(pdf, upload)))._tag, "UnsupportedMedia");
        strictEqual((yield* Effect.flip(assets.ingest(new Uint8Array([1, 2, 3]), upload)))._tag, "UnsupportedMedia");
        strictEqual((yield* Effect.flip(assets.ingest(png(1, looks.broken), upload)))._tag, "UnsupportedMedia");
      })
    );

    it.effect("attaches bytes to the slot they were saved for and refuses a slot that does not exist", () =>
      Effect.gen(function* () {
        const assets = yield* Assets;
        const posts = yield* Posts;
        const accounts = yield* Accounts;
        const owner = yield* accounts.observe("instagram", Seen.cases.handle.make({ handle: "owner" }));
        const stored = yield* posts.record(
          SurfaceKey.make({ account: owner.id, listing: grid("posts") }),
          readPost({
            source: "https://www.instagram.com/p/CxYz_12-aa",
            author: { by: "handle", handle: "owner" },
            media: [{ kind: "image" }],
          })
        );
        const { asset } = yield* assets.ingest(
          png(2, looks.flat),
          AssetOrigin.cases.slot.make({ post: stored.id, ordinal: 0 })
        );
        const reread = yield* posts.post(stored.id);
        deepStrictEqual(
          O.flatMap(reread, ({ slots }) => O.flatMap(A.head(slots), ({ asset: held }) => held)),
          O.some(asset.id)
        );
        const missing = yield* Effect.flip(
          assets.ingest(png(3, looks.flat), AssetOrigin.cases.slot.make({ post: stored.id, ordinal: 4 }))
        );
        strictEqual(missing._tag, "SlotNotFound");
        const nowhere = yield* Effect.flip(
          assets.ingest(png(3, looks.flat), AssetOrigin.cases.slot.make({ post: PostId.make("post:99"), ordinal: 0 }))
        );
        strictEqual(nowhere._tag, "SlotNotFound");
      })
    );

    it.effect("fails to locate an asset it does not hold", () =>
      Effect.gen(function* () {
        const assets = yield* Assets;
        const error = yield* Effect.flip(assets.locate(Sha256.Sha256Hex.make(Str.repeat(64)("0"))));
        strictEqual(error._tag, "AssetNotFound");
      })
    );

    it.effect("describes a held asset and refuses one it does not hold", () =>
      Effect.gen(function* () {
        const assets = yield* Assets;
        const held = yield* ingested(png(6, looks.near));
        const described = yield* assets.describe(held.id);
        deepStrictEqual(described, held);
        const error = yield* Effect.flip(assets.describe(Sha256.Sha256Hex.make(Str.repeat(64)("0"))));
        strictEqual(error._tag, "AssetNotFound");
      })
    );
  });
});

const world = Effect.gen(function* () {
  const accounts = yield* Accounts;
  const parties = yield* Parties;
  const links = yield* Links;
  const posts = yield* Posts;
  const assets = yield* Assets;
  const reference = yield* ingested(png(1, looks.flat));
  const created = yield* parties.create(PartyDraft.cases.Person.make({ label: "Dana/Lee" }), reference.id);
  const dana = PartyProfile.id(created);
  const own = yield* accounts.observe("instagram", Seen.cases.id.make({ id: "1", handle: O.some("dana") }));
  yield* links.declare(dana, own.id);
  const stored = yield* posts.record(
    SurfaceKey.make({ account: own.id, listing: grid("posts") }),
    readPost({
      source: "https://www.instagram.com/p/CxYz_12-aa",
      author: { by: "id", id: "1", handle: "dana" },
      media: [{ kind: "image" }, { kind: "image" }, { kind: "video" }],
      publishedAt: Date.UTC(2026, 0, 2),
    })
  );
  const near = yield* assets.ingest(png(2, looks.near), AssetOrigin.cases.slot.make({ post: stored.id, ordinal: 0 }));
  const far = yield* assets.ingest(png(3, looks.far), AssetOrigin.cases.slot.make({ post: stored.id, ordinal: 1 }));
  const clip = yield* assets.ingest(mp4(4), AssetOrigin.cases.slot.make({ post: stored.id, ordinal: 2 }));
  return { dana, reference, near: near.asset, far: far.asset, clip: clip.asset, stored };
});

describe("Assets.nearGroups", () => {
  it.layer(TempStore, { timeout: "10 seconds", buildPerTest: true })((it) => {
    it.effect("groups a party's near pictures under the best copy and leaves distinct ones apart", () =>
      Effect.gen(function* () {
        const assets = yield* Assets;
        const depictions = yield* Depictions;
        const { dana, reference, near, far } = yield* world;
        const groups = yield* assets.nearGroups(dana);
        deepStrictEqual(groups, [NearGroup.make({ lead: near.id, members: [reference.id] })]);
        const elsewhere = yield* ingested(png(5, looks.far));
        yield* depictions.judge(Depiction.make({ party: dana, asset: elsewhere.id, judgement: human }));
        const widened = yield* assets.nearGroups(dana);
        deepStrictEqual(
          A.sort(
            A.map(widened, (group) => A.join(A.sort(NearGroup.all(group), Order.String), ",")),
            Order.String
          ),
          A.sort(
            [
              A.join(A.sort([near.id, reference.id], Order.String), ","),
              A.join(A.sort([far.id, elsewhere.id], Order.String), ","),
            ],
            Order.String
          )
        );
        strictEqual(A.length(widened), 2);
        strictEqual((yield* Effect.flip(assets.nearGroups(PartyId.make(9))))._tag, "PartyNotFound");
      })
    );

    it.effect("groups the pictures of other people's posts that tag the party's account", () =>
      Effect.gen(function* () {
        const assets = yield* Assets;
        const accounts = yield* Accounts;
        const posts = yield* Posts;
        const { dana, reference, near } = yield* world;
        const poster = yield* accounts.observe("instagram", Seen.cases.id.make({ id: "2", handle: O.some("poster") }));
        const theirs = yield* posts.record(
          SurfaceKey.make({ account: poster.id, listing: grid("posts") }),
          readPost({
            source: "https://www.instagram.com/p/CxYz_12-zz",
            author: { by: "id", id: "2", handle: "poster" },
            media: [{ kind: "image", tags: [{ account: { by: "id", id: "1", handle: "dana" } }] }],
          })
        );
        const repost = yield* assets.ingest(
          png(8, looks.flat),
          AssetOrigin.cases.slot.make({ post: theirs.id, ordinal: 0 })
        );
        const groups = yield* assets.nearGroups(dana);
        deepStrictEqual(
          A.map(groups, (group) => A.sort(NearGroup.all(group), Order.String)),
          [A.sort([near.id, reference.id, repost.asset.id], Order.String)]
        );
      })
    );
  });
});

describe("Assets.rebuildView", () => {
  it.layer(TempStore, { timeout: "10 seconds", buildPerTest: true })((it) => {
    it.effect("links each saved file under its party, platform, handle and post, and drops stale links", () =>
      Effect.gen(function* () {
        const assets = yield* Assets;
        const parties = yield* Parties;
        const links = yield* Links;
        const path = yield* Path.Path;
        const root = yield* LibraryRoot;
        const { dana, reference, near } = yield* world;
        yield* parties.create(PartyDraft.cases.Person.make({ label: "Dana/Lee" }), reference.id);
        yield* assets.rebuildView;
        const view = path.join(root, "parties");
        const built = yield* tree(view);
        deepStrictEqual(built, [
          "Dana_Lee (1)",
          "Dana_Lee (1)/instagram",
          "Dana_Lee (1)/instagram/dana",
          "Dana_Lee (1)/instagram/dana/2026-01-02_1_1.png",
          "Dana_Lee (1)/instagram/dana/2026-01-02_1_2.png",
          "Dana_Lee (1)/instagram/dana/2026-01-02_1_3.mp4",
        ]);
        const fs = yield* FileSystem.FileSystem;
        const viewed = yield* fs.stat(path.join(view, "Dana_Lee (1)/instagram/dana/2026-01-02_1_1.png"));
        const located = yield* assets.locate(near.id);
        const original = yield* fs.stat(located.path);
        deepStrictEqual(viewed.ino, original.ino);
        const relinked = yield* tree(view);
        const linked = A.filter(relinked, isPng);
        strictEqual(A.length(linked), 2);
        const accounts = yield* links.accountsOf(dana);
        yield* Effect.forEach(accounts, ({ id }) => links.unlink(dana, id), { concurrency: 1, discard: true });
        yield* assets.rebuildView;
        const emptied = yield* tree(view);
        deepStrictEqual(emptied, []);
        const staged = yield* fs.exists(path.join(root, "parties.next"));
        assertFalse(staged);
      })
    );

    it.effect("gives every party its own folder and every slot its own short link name", () =>
      Effect.gen(function* () {
        const assets = yield* Assets;
        const parties = yield* Parties;
        const links = yield* Links;
        const accounts = yield* Accounts;
        const posts = yield* Posts;
        const path = yield* Path.Path;
        const root = yield* LibraryRoot;
        const { reference } = yield* world;
        yield* parties.create(PartyDraft.cases.Person.make({ label: "Dana_Lee" }), reference.id);
        const lookalike = yield* parties.create(PartyDraft.cases.Person.make({ label: "Dana_Lee (1)" }), reference.id);
        const other = yield* accounts.observe("instagram", Seen.cases.id.make({ id: "7", handle: O.some("other") }));
        yield* links.declare(PartyProfile.id(lookalike), other.id);
        const longKey = Str.repeat(150)("1");
        const stored = yield* posts.record(
          SurfaceKey.make({ account: other.id, listing: grid("posts") }),
          readPost({
            source: "https://www.instagram.com/p/CxYz_12-zz",
            id: longKey,
            author: { by: "id", id: "7", handle: "other" },
            media: [{ kind: "image" }, { kind: "image" }],
            publishedAt: Date.UTC(2026, 0, 3),
          })
        );
        yield* assets.ingest(png(5, looks.far), AssetOrigin.cases.slot.make({ post: stored.id, ordinal: 0 }));
        yield* assets.ingest(png(6, looks.far), AssetOrigin.cases.slot.make({ post: stored.id, ordinal: 1 }));
        yield* assets.rebuildView;
        const view = path.join(root, "parties");
        const built = yield* tree(view);
        deepStrictEqual(
          A.filter(built, (entry) => !F.pipe(entry, Str.includes("/"))),
          ["Dana_Lee (1)", "Dana_Lee (1) (3)"]
        );
        const fs = yield* FileSystem.FileSystem;
        const names = yield* fs.readDirectory(path.join(view, "Dana_Lee (1) (3)", "instagram", "other"));
        strictEqual(A.length(names), 2);
        assertTrue(A.every(names, (name) => Str.length(name) <= 100 && F.pipe(name, Str.startsWith("2026-01-03_1"))));
        deepStrictEqual(
          A.sort(
            A.map(names, (name) => F.pipe(name, Str.slice(-6))),
            Order.String
          ),
          ["_1.png", "_2.png"]
        );
      })
    );

    it.effect("keeps the published view when the new one cannot be swapped in", () =>
      Effect.gen(function* () {
        const assets = yield* Assets;
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* LibraryRoot;
        yield* world;
        yield* assets.rebuildView;
        const view = path.join(root, "parties");
        const published = yield* tree(view);
        const database = yield* LibraryDatabase;
        const digest = yield* Digest.Digest;
        const refusing = FileSystem.FileSystem.of({
          ...fs,
          rename: Effect.fn("refusing.rename")(function* (from: string, to: string) {
            if (F.pipe(from, Str.endsWith("parties.next"))) {
              return yield* PlatformError.systemError({
                _tag: "PermissionDenied",
                module: "FileSystem",
                method: "rename",
              });
            }
            return yield* fs.rename(from, to);
          }),
        });
        const swapping = AssetsLayer(root).pipe(
          Layer.provide(
            Layer.mergeAll(
              Layer.succeed(FileSystem.FileSystem, refusing),
              Layer.succeed(LibraryDatabase, database),
              Layer.succeed(Path.Path, path),
              Layer.succeed(Digest.Digest, digest),
              Layer.succeed(Images, {
                decode: F.constant(Effect.fail(UnsupportedMedia.make({ detail: "not read here" }))),
              })
            )
          )
        );
        const failed = yield* swapping.pipe(
          Layer.build,
          Effect.flatMap((context) => Effect.flip(Context.get(context, Assets).rebuildView)),
          Effect.scoped
        );
        strictEqual(failed._tag, "ViewFailed");
        const kept = yield* tree(view);
        deepStrictEqual(kept, published);
        const setAside = yield* fs.exists(path.join(root, "parties.previous"));
        assertFalse(setAside);
      })
    );

    it.effect("fails with ViewFailed when a stored file has gone missing", () =>
      Effect.gen(function* () {
        const assets = yield* Assets;
        const fs = yield* FileSystem.FileSystem;
        const { near } = yield* world;
        const held = yield* assets.locate(near.id);
        yield* fs.remove(held.path);
        strictEqual((yield* Effect.flip(assets.rebuildView))._tag, "ViewFailed");
      })
    );
  });
});
