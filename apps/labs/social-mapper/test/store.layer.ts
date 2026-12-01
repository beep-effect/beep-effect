import { NodeFileSystem, NodePath } from "@effect/platform-node";
import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { dual, flow } from "effect/Function";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as O from "effect/Option";
import * as P from "effect/Predicate";
import * as S from "effect/Schema";
import { AccountsLayer } from "@/core/account.layer";
import { Dimensions, UnsupportedMedia } from "@/core/asset";
import { AssetsLayer } from "@/core/asset.layer";
import { Post } from "@/core/content";
import { LibraryDatabase } from "@/core/database";
import { DepictionsLayer } from "@/core/depiction.layer";
import { DuplicatesLayer } from "@/core/duplicate.layer";
import { Decoded, Images as ImagesService } from "@/core/image";
import { LinksLayer } from "@/core/link.layer";
import { PartiesLayer } from "@/core/party.layer";
import { PostsLayer } from "@/core/post.layer";
import { InstagramListing, SurfaceListing } from "@/core/surface";
import type * as SqlClient from "effect/sql/SqlClient";
import type { Images } from "@/core/image";

const onBun = P.isNotUndefined(process.versions.bun);

export const SqliteMemory: Layer.Layer<SqlClient.SqlClient> = Layer.unwrap(
  Effect.promise(
    (): Promise<Layer.Layer<SqlClient.SqlClient, unknown>> =>
      onBun
        ? import("@beep/sqlite").then(({ SqliteTestLayer }) => SqliteTestLayer)
        : import("@effect/sql-sqlite-node/SqliteClient").then(({ layer }) => layer({ filename: ":memory:" }))
  )
).pipe(Layer.orDie);

export const DatabaseMemory = LibraryDatabase.layer.pipe(Layer.provide(SqliteMemory), Layer.orDie);

const Accounts = AccountsLayer;

const Links = LinksLayer;

const Posts = PostsLayer.pipe(Layer.provideMerge(Accounts));

const storeLayer = (root: string, images: Layer.Layer<Images>) => {
  const assets = AssetsLayer(root).pipe(
    Layer.provide(Layer.mergeAll(images, NodeFileSystem.layer, NodePath.layer, Digest.layerWebCrypto))
  );
  const posts = Layer.mergeAll(Posts, Links);
  const depictions = DepictionsLayer.pipe(Layer.provide(posts));
  const duplicates = DuplicatesLayer.pipe(Layer.provide(Layer.mergeAll(posts, assets, depictions)));
  return Layer.mergeAll(PartiesLayer, posts, assets, depictions, duplicates).pipe(Layer.provideMerge(DatabaseMemory));
};

const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export const png: {
  (look: number): (salt: number) => Uint8Array;
  (salt: number, look: number): Uint8Array;
} = dual(2, (salt: number, look: number): Uint8Array => new Uint8Array([...signature, salt, look]));

export const mp4 = (salt: number) =>
  new Uint8Array([
    0,
    0,
    0,
    0x18,
    0x66,
    0x74,
    0x79,
    0x70,
    0x69,
    0x73,
    0x6f,
    0x6d,
    0,
    0,
    2,
    0,
    0x69,
    0x73,
    0x6f,
    0x6d,
    0x69,
    0x73,
    0x6f,
    0x32,
    salt,
  ]);

const flat = new Uint8Array(13 * 12).fill(128);

const near = Uint8Array.from(flat, (value, index) => (index <= 10 ? 200 - index * 10 : value));

const far = Uint8Array.from(flat, (_, index) => 200 - (index % 13) * 10);

export const looks = { flat: 1, near: 2, far: 3, broken: 255 } as const;

const StubImages: Layer.Layer<Images> = Layer.succeed(ImagesService, {
  decode: Effect.fn("StubImages.decode")(function* (bytes: Uint8Array) {
    return yield* Match.value(bytes[bytes.length - 1] ?? 0).pipe(
      Match.when(looks.broken, () => Effect.fail(UnsupportedMedia.make({ detail: "unreadable picture" }))),
      Match.orElse((look) =>
        Effect.succeed(
          Decoded.make({
            dimensions: Dimensions.make({ width: 100 * look, height: 100 }),
            gray: Match.value(look).pipe(
              Match.when(looks.near, () => near),
              Match.when(looks.far, () => far),
              Match.orElse(() => flat)
            ),
          })
        )
      )
    );
  }),
});

export class LibraryRoot extends Context.Service<LibraryRoot, string>()(
  "@beep/social-mapper/test/store.layer/LibraryRoot"
) {}

export const TempStore = Layer.unwrap(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const root = yield* fs.makeTempDirectoryScoped();
    return Layer.merge(storeLayer(root, StubImages), Layer.succeed(LibraryRoot, root));
  })
).pipe(Layer.provideMerge(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer, Digest.layerWebCrypto)));

export const grid = (tab: "posts" | "reels" | "tagged"): SurfaceListing =>
  SurfaceListing.cases.instagram.make({ listing: InstagramListing.cases.grid.make({ tab }) });

export const readPost = flow(S.decodeUnknownOption(Post), O.getOrThrow);
