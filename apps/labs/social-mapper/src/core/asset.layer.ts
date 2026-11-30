/**
 * The `Assets` store: files kept once under their SHA-256, their rows in the
 * party-model database, near groups, and the hard-link view by party.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Identifier from "@beep/party-domain/Identifier";
import * as Party from "@beep/party-domain/Party";
import { detectFile } from "@beep/schema/FileTypeChecker";
import * as MimeType from "@beep/schema/MimeType";
import * as Sha256 from "@beep/schema/Sha256";
import { PartyId } from "@beep/shared-domain/identity/Party";
import * as A from "effect/Array";
import * as ByteSize from "effect/ByteSize";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { flow, pipe } from "effect/Function";
import * as Graph from "effect/Graph";
import * as HashSet from "effect/HashSet";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { Account } from "./account.ts";
import {
  Asset,
  AssetNotFound,
  AssetOrigin,
  Assets,
  HeldFile,
  Ingested,
  NearGroup,
  PerceptualHash,
  UnsupportedMedia,
  ViewFailed,
} from "./asset.ts";
import { decodeRows, LibraryDatabase, stored } from "./database.ts";
import { Images, perceptualHashFromGray } from "./image.ts";
import { PartyNotFound } from "./party.ts";
import { Ordinal, PostId, SlotNotFound } from "./post.ts";
import type { DetectedFileInfo } from "@beep/schema/FileTypeChecker";
import type * as Digest from "effect/crypto/Digest";
import type { ImageAsset } from "./asset.ts";

const AssetRow = S.Struct({ body: S.fromJsonString(Asset), extension: S.NonEmptyString });

const IdRow = S.Struct({ id: Sha256.Sha256Hex });

const SlotRow = S.Struct({ post: PostId });

const PartyRow = S.Struct({ id: PartyId, body: S.fromJsonString(Party.Party) });

const ViewRow = S.Struct({
  party: PartyId,
  account: S.fromJsonString(Account),
  post: PostId,
  native: S.OptionFromNullOr(Identifier.IdentifierValue),
  published_at: S.OptionFromNullOr(S.DateTimeUtcFromMillis),
  ordinal: Ordinal,
  asset: Sha256.Sha256Hex,
  extension: S.NonEmptyString,
});

const hashBytes = S.decodeEffect(Sha256.Sha256HexFromBytes);

const encodeAsset = S.encodeEffect(S.fromJsonString(Asset));

const imageType = S.decodeUnknownOption(MimeType.ImageMimeType);

const videoType = S.decodeUnknownOption(MimeType.VideoMimeType);

const unrecognised = UnsupportedMedia.make({ detail: "The bytes are not a picture or video the lab recognises." });

const segmentLimit = 100;

const sanitise = (segment: string): string =>
  pipe(
    segment,
    Str.replace(/[/\\\p{Cc}]/gu, "_"),
    Str.trim,
    Str.replace(/^\.+/, "_"),
    Str.slice(0, segmentLimit),
    O.liftPredicate(Str.isNonEmpty),
    O.getOrElse(() => "_")
  );

const viewFailed = ({ message }: { readonly message: string }) => ViewFailed.make({ detail: message });

const nearPairs = (images: ReadonlyArray<ImageAsset>): ReadonlyArray<readonly [number, number]> =>
  A.flatMap(images, (left, i) =>
    A.flatMap(images, (right, j) =>
      j > i &&
      O.isSome(left.perceptualHash) &&
      O.isSome(right.perceptualHash) &&
      PerceptualHash.near(left.perceptualHash.value, right.perceptualHash.value)
        ? A.of([i, j] as const)
        : A.empty()
    )
  );

const grouped = (images: ReadonlyArray<ImageAsset>): ReadonlyArray<NearGroup> => {
  const pairs = nearPairs(images);
  const graph = Graph.undirected<ImageAsset, null>((mutable) => {
    A.map(images, (image) => Graph.addNode(mutable, image));
    A.map(pairs, ([from, to]) => Graph.addEdge(mutable, from, to, null));
    return undefined;
  });
  return graph.pipe(
    Graph.connectedComponents,
    A.map((component) => NearGroup.of(A.getSomes(A.map(component, (index) => Graph.getNode(graph, index))))),
    A.getSomes
  );
};

/**
 * **Details**
 *
 * Bytes are sniffed for their media type, hashed with SHA-256 and written once
 * to `<root>/assets/<first two hex digits>/<hash>.<extension>` through a
 * temporary file renamed into place, so a crash never leaves a partial file
 * under a hash. Pictures go through the `Images` port for their pixel size
 * and the 144-bit perceptual hash; a picture the port cannot read is
 * refused. Near groups are computed on read from the perceptual hashes of a
 * party's pictures: those in posts its confirmed accounts published, its
 * reference images and any it was judged `depicted` in. The view under
 * `<root>/parties/` is built in a sibling folder and swapped in whole, so
 * stale links never survive a rebuild.
 *
 * **Example** (Provide the asset store under a library folder)
 *
 * ```ts import.meta.vitest name="Provide the asset store under a library folder"
 * import { AssetsLayer } from "@/core/asset.layer"
 * import * as Layer from "effect/Layer"
 *
 * Layer.isLayer(AssetsLayer("/library")) // => true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const AssetsLayer = (
  root: string
): Layer.Layer<Assets, never, LibraryDatabase | Images | FileSystem.FileSystem | Path.Path | Digest.Digest> =>
  Layer.effect(
    Assets,
    Effect.gen(function* () {
      const { sql, transaction } = yield* LibraryDatabase;
      const images = yield* Images;
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const context = yield* Effect.context<Digest.Digest>();
      const assetRows = decodeRows(AssetRow);

      const fileOf = (id: Sha256.Sha256Hex, extension: string) =>
        path.join(root, "assets", Str.slice(0, 2)(id), `${id}.${extension}`);

      const find = Effect.fn("Assets.find")(function* (id: Sha256.Sha256Hex) {
        const rows = yield* assetRows(sql`SELECT body, extension FROM assets WHERE id = ${id}`);
        return A.head(rows);
      });

      const requireSlot = Effect.fn("Assets.requireSlot")(function* (post: PostId, ordinal: Ordinal) {
        const rows = yield* decodeRows(SlotRow)(
          sql`SELECT post FROM slots WHERE post = ${post} AND ordinal = ${ordinal}`
        );
        return yield* Effect.fromOption(A.head(rows)).pipe(Effect.mapError(() => SlotNotFound.make({ post, ordinal })));
      });

      const writeOnce = Effect.fn("Assets.writeOnce")(function* (target: string, bytes: Uint8Array) {
        const present = yield* stored(fs.exists(target));
        const stamp = yield* Clock.currentTimeMillis;
        const part = `${target}.${stamp}.part`;
        yield* Effect.when(
          stored(
            Effect.gen(function* () {
              yield* fs.makeDirectory(path.dirname(target), { recursive: true });
              yield* fs.writeFile(part, bytes);
              yield* fs.rename(part, target);
            })
          ),
          Effect.succeed(!present)
        );
      });

      const described = Effect.fn("Assets.described")(function* (
        id: Sha256.Sha256Hex,
        bytes: Uint8Array,
        detected: DetectedFileInfo
      ) {
        const savedAt = yield* DateTime.now;
        const size = ByteSize.bytes(A.length(Array.from(bytes)));
        const asImage = O.map(imageType(detected.mimeType), (mediaType) =>
          images.decode(bytes).pipe(
            Effect.map(({ dimensions, gray }) =>
              Asset.cases.image.make({
                id,
                bytes: size,
                savedAt,
                mediaType,
                dimensions,
                perceptualHash: O.some(perceptualHashFromGray(gray)),
              })
            )
          )
        );
        const asVideo = O.map(videoType(detected.mimeType), (mediaType) =>
          Effect.succeed(Asset.cases.video.make({ id, bytes: size, savedAt, mediaType }))
        );
        return yield* O.getOrElse(
          O.orElse(asImage, () => asVideo),
          () => Effect.fail(unrecognised)
        );
      });

      const ingest = Effect.fn("Assets.ingest")(function* (bytes: Uint8Array, origin: AssetOrigin) {
        const detected = yield* Effect.fromOption(detectFile(bytes)).pipe(Effect.mapError(() => unrecognised));
        const id = yield* stored(Effect.provide(hashBytes(bytes), context));
        return yield* transaction(
          Effect.gen(function* () {
            yield* AssetOrigin.match(origin, {
              slot: ({ post, ordinal }) => requireSlot(post, ordinal),
              upload: () => Effect.void,
            });
            const held = yield* find(id);
            const ingested = yield* O.match(held, {
              onSome: ({ body }) => Effect.succeed(Ingested.make({ asset: body, alreadyHeld: true })),
              onNone: Effect.fnUntraced(function* () {
                const asset = yield* described(id, bytes, detected);
                yield* writeOnce(fileOf(id, detected.extension), bytes);
                const body = yield* stored(encodeAsset(asset));
                yield* stored(
                  sql`INSERT INTO assets (id, kind, extension, body) VALUES (${id}, ${asset.kind}, ${detected.extension}, ${body})`
                );
                return Ingested.make({ asset, alreadyHeld: false });
              }),
            });
            yield* AssetOrigin.match(origin, {
              slot: ({ post, ordinal }) =>
                stored(sql`UPDATE slots SET asset = ${id} WHERE post = ${post} AND ordinal = ${ordinal}`),
              upload: () => Effect.void,
            });
            return ingested;
          })
        );
      });

      const locate = Effect.fn("Assets.locate")(function* (asset: Sha256.Sha256Hex) {
        const held = yield* find(asset);
        const { body, extension } = yield* Effect.fromOption(held).pipe(
          Effect.mapError(() => AssetNotFound.make({ asset }))
        );
        return HeldFile.make({ asset: body, path: fileOf(asset, extension) });
      });

      const nearGroups = Effect.fn("Assets.nearGroups")(function* (party: PartyId) {
        const parties = yield* decodeRows(PartyRow)(sql`SELECT id, body FROM parties WHERE id = ${party}`);
        yield* Effect.fromOption(A.head(parties)).pipe(Effect.mapError(() => PartyNotFound.make({ party })));
        const ids = yield* decodeRows(IdRow)(
          sql`SELECT slots.asset AS id FROM slots
              JOIN posts ON posts.id = slots.post
              JOIN links ON links.account = posts.author
              WHERE links.party = ${party} AND links.confirmed = 1 AND slots.asset IS NOT NULL
            UNION SELECT asset AS id FROM party_references WHERE party = ${party}
            UNION SELECT asset AS id FROM depictions WHERE party = ${party} AND verdict = 'depicted'`
        );
        const rows = yield* assetRows(
          sql`SELECT body, extension FROM assets WHERE id IN ${sql.in(A.map(ids, ({ id }) => id))} ORDER BY id`
        );
        return grouped(
          A.filter(
            A.map(rows, ({ body }) => body),
            Asset.guards.image
          )
        );
      });

      const rebuildView = Effect.gen(function* () {
        const parties = yield* decodeRows(PartyRow)(sql`SELECT id, body FROM parties ORDER BY id`);
        const rows = yield* decodeRows(ViewRow)(
          sql`SELECT links.party AS party, accounts.body AS account, posts.id AS post, posts.native AS native,
              posts.published_at AS published_at, slots.ordinal AS ordinal, assets.id AS asset,
              assets.extension AS extension
            FROM links
            JOIN accounts ON accounts.id = links.account
            JOIN posts ON posts.author = links.account
            JOIN slots ON slots.post = posts.id
            JOIN assets ON assets.id = slots.asset
            WHERE links.confirmed = 1
            ORDER BY links.party, accounts.seq, posts.seq, slots.ordinal`
        );
        const labels = A.map(parties, ({ body }) => sanitise(body.label));
        const shared = HashSet.fromIterable(
          A.filter(labels, (label, index) => A.some(labels, (other, at) => at !== index && other === label))
        );
        const folderOf = (party: PartyId) =>
          pipe(
            A.findFirst(parties, ({ id }) => PartyId.equivalence(id, party)),
            O.map(({ id, body }) => {
              const label = sanitise(body.label);
              return HashSet.has(shared, label) ? `${label} (${id})` : label;
            }),
            O.getOrElse(() => `${party}`)
          );
        const next = path.join(root, "parties.next");
        const view = path.join(root, "parties");
        yield* fs.remove(next, { recursive: true, force: true });
        yield* fs.makeDirectory(next, { recursive: true });
        yield* Effect.forEach(
          rows,
          Effect.fnUntraced(function* (row) {
            const owner = O.getOrElse(
              O.orElse(Account.handle(row.account), () => Account.native(row.account)),
              () => row.account.id
            );
            const day = O.getOrElse(
              O.map(row.published_at, flow(DateTime.formatIso, Str.slice(0, 10))),
              () => "undated"
            );
            const postKey = O.getOrElse(row.native, () => Str.replace("post:", "")(row.post));
            const folder = path.join(next, folderOf(row.party), sanitise(row.account.platform), sanitise(owner));
            yield* fs.makeDirectory(folder, { recursive: true });
            yield* fs.link(
              fileOf(row.asset, row.extension),
              path.join(folder, sanitise(`${day}_${postKey}_${row.ordinal + 1}.${row.extension}`))
            );
          }),
          { concurrency: 1, discard: true }
        );
        yield* fs.remove(view, { recursive: true, force: true });
        yield* fs.rename(next, view);
      }).pipe(Effect.catchTag("PlatformError", flow(viewFailed, Effect.fail)), Effect.withSpan("Assets.rebuildView"));

      return { ingest, nearGroups, rebuildView, locate };
    })
  );
