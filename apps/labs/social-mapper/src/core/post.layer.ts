/**
 * The `Posts` store over the party-model database: surfaces, stored posts and
 * the edges read from them.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Identifier from "@beep/party-domain/Identifier";
import * as Ids from "@beep/party-domain/Ids";
import * as Sha256 from "@beep/schema/Sha256";
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { flow } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Tuple from "effect/Tuple";
import { AccountNotFound, Accounts } from "./account.ts";
import { MediaKind, Point, RichText } from "./content.ts";
import { decodeRows, firstRow, LibraryDatabase, stored, survivor } from "./database.ts";
import { PostLocatorFromUrl } from "./locator.ts";
import { MediaSlot, Ordinal, PostId, Posts, SlotTag, StoredPost } from "./post.ts";
import { StorageFailed } from "./storage.ts";
import { Surface, SurfaceKey, SurfaceListing } from "./surface.ts";
import type { Post } from "./content.ts";
import type { Platform } from "./locator.ts";

const PostRow = S.Struct({
  id: PostId,
  source: PostLocatorFromUrl,
  author: Ids.AccountId,
  native: S.OptionFromNullOr(Identifier.IdentifierValue),
  published_at: S.OptionFromNullOr(S.DateTimeUtcFromMillis),
  observed_at: S.DateTimeUtcFromMillis,
});

const Role = S.Literals(["collaborator", "mention"]);

const RoleRow = S.Struct({ post: PostId, role: Role, account: Ids.AccountId });

const SurfaceKeyRow = S.Struct({ post: PostId, account: Ids.AccountId, listing: S.fromJsonString(SurfaceListing) });

const SlotRow = S.Struct({
  post: PostId,
  ordinal: Ordinal,
  kind: MediaKind,
  media: S.OptionFromNullOr(Identifier.IdentifierValue),
  asset: S.OptionFromNullOr(Sha256.Sha256Hex),
});

const TagRow = S.Struct({
  post: PostId,
  ordinal: Ordinal,
  account: Ids.AccountId,
  point: Point.pipe(S.fromJsonString, S.OptionFromNullOr),
});

const SurfaceRow = S.Struct({ body: S.fromJsonString(Surface) });

const IdRow = S.Struct({ id: PostId });

const Seq = S.Struct({ seq: S.Int });

const Held = S.Struct({ id: Ids.AccountId });

const AliasRow = S.Struct({ alias: Ids.AccountId, account: Ids.AccountId });

const pending = "post:pending";

const encodeListing = S.encodeEffect(S.fromJsonString(SurfaceListing));

const encodeSurface = S.encodeEffect(S.fromJsonString(Surface));

const encodePoint = S.encodeEffect(S.fromJsonString(Point));

const encodeSource = S.encodeEffect(PostLocatorFromUrl);

const mediaId = S.decodeUnknownOption(Identifier.IdentifierValue);

const sameAccount = S.toEquivalence(Ids.AccountId);

const sameKey = S.toEquivalence(SurfaceKey);

const sameMedia = S.toEquivalence(Identifier.IdentifierValue);

const sameTagged = (left: SlotTag, right: SlotTag) => sameAccount(left.account, right.account);

const byPost = <Row extends { readonly post: PostId }>(rows: ReadonlyArray<Row>) => {
  const groups = A.groupBy(rows, ({ post }) => post);
  return (post: PostId): ReadonlyArray<Row> => O.getOrElse(R.get(groups, post), A.empty);
};

const byOrdinal = <Row extends { readonly ordinal: Ordinal }>(rows: ReadonlyArray<Row>) => {
  const groups = A.groupBy(rows, ({ ordinal }) => `${ordinal}`);
  return (ordinal: Ordinal): ReadonlyArray<Row> => O.getOrElse(R.get(groups, `${ordinal}`), A.empty);
};

const savedFor = (existing: ReadonlyArray<MediaSlot>, slot: MediaSlot): O.Option<Sha256.Sha256Hex> => {
  const sameItem = O.flatMap(slot.media, (media) =>
    A.findFirst(existing, (held) => O.exists(held.media, (other) => sameMedia(other, media)))
  );
  const samePlace = O.filter(A.get(existing, slot.ordinal), (held) => O.isNone(held.media) || O.isNone(slot.media));
  return O.flatMap(
    O.orElse(sameItem, () => samePlace),
    ({ asset }) => asset
  );
};

const merged = (existing: ReadonlyArray<MediaSlot>, fresh: ReadonlyArray<MediaSlot>): ReadonlyArray<MediaSlot> =>
  A.appendAll(
    A.map(fresh, (slot) =>
      MediaSlot.make({
        ordinal: slot.ordinal,
        media: slot.media,
        kind: slot.kind,
        tags: slot.tags,
        asset: O.orElse(savedFor(existing, slot), () => slot.asset),
      })
    ),
    A.drop(existing, A.length(fresh))
  );

/**
 * **Details**
 *
 * A stored post is spread over `posts`, `post_accounts` (co-authors and
 * mentions in order), `post_surfaces` (the surfaces it was found on), `slots`
 * and `slot_tags`, and reassembled through the `StoredPost` schemas on read,
 * from one snapshot of the database. `record` keys a post by its source URL,
 * so recording it again from another surface merges `discoveredOn` and
 * replaces what the site now shows. A saved asset stays with its media item:
 * when both reads give the item's id it follows that id, so a slot whose item
 * changed starts unsaved, and otherwise it stays at its ordinal; slots past
 * the end of a shorter gallery keep theirs. Every account id `record` writes
 * is followed to the account that survived any fold made while observing the
 * post, and each lookup by account follows the same aliases. A new post's
 * number comes from an `AUTOINCREMENT` sequence and is never reused.
 * `postsOn` lists newest first, posts with no date last. `edges` yields the
 * tagged, mentioned and collaborated edges of every post the account
 * published or appears in, in both directions.
 *
 * **Example** (Provide the post store)
 *
 * ```ts import.meta.vitest name="Provide the post store"
 * import { PostsLayer } from "@/core/post.layer"
 * import * as Layer from "effect/Layer"
 *
 * Layer.isLayer(PostsLayer) // => true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const PostsLayer: Layer.Layer<Posts, never, LibraryDatabase | Accounts> = Layer.effect(
  Posts,
  Effect.gen(function* () {
    const { sql, transaction } = yield* LibraryDatabase;
    const accounts = yield* Accounts;
    const surfaceRows = decodeRows(SurfaceRow);
    const idRows = decodeRows(IdRow);
    const current = survivor(sql);

    const requireAccount = Effect.fn("Posts.requireAccount")(function* (asked: Ids.AccountId) {
      const account = yield* current(asked);
      const rows = yield* decodeRows(Held)(sql`SELECT id FROM accounts WHERE id = ${account}`);
      return yield* firstRow(() => AccountNotFound.make({ account: asked }))(rows);
    });

    const survivors = Effect.fn("Posts.survivors")(function* (ids: ReadonlyArray<Ids.AccountId>) {
      const rows = yield* decodeRows(AliasRow)(
        sql`SELECT alias, account FROM account_aliases WHERE alias IN ${sql.in(ids)}`
      );
      const table = HashMap.fromIterable(A.map(rows, ({ alias, account }) => Tuple.make(alias, account)));
      return (id: Ids.AccountId): Ids.AccountId => O.getOrElse(HashMap.get(table, id), () => id);
    });

    const surfaces = Effect.fn("Posts.surfaces")(function* (asked: Ids.AccountId) {
      const account = yield* current(asked);
      const rows = yield* surfaceRows(sql`SELECT body FROM surfaces WHERE account = ${account} ORDER BY rowid`);
      return A.map(rows, ({ body }) => body);
    });

    const surface = Effect.fn("Posts.surface")(function* (key: SurfaceKey) {
      const account = yield* current(key.account);
      const listing = yield* stored(encodeListing(key.listing));
      const rows = yield* surfaceRows(
        sql`SELECT body FROM surfaces WHERE account = ${account} AND listing = ${listing}`
      );
      return O.map(A.head(rows), ({ body }) => body);
    });

    const putSurface = Effect.fn("Posts.putSurface")(function* (next: Surface) {
      const { id: account } = yield* requireAccount(next.key.account);
      const kept = Surface.rekey(next, SurfaceKey.make({ account, listing: next.key.listing }));
      const listing = yield* stored(encodeListing(kept.key.listing));
      const body = yield* stored(encodeSurface(kept));
      yield* stored(
        sql`INSERT INTO surfaces (account, listing, body) VALUES (${account}, ${listing}, ${body})
          ON CONFLICT (account, listing) DO UPDATE SET body = excluded.body`
      );
    });

    const hydrate = Effect.fn("Posts.hydrate")(function* (ids: ReadonlyArray<PostId>) {
      const [posts, roles, found, slots, tags] = yield* transaction(
        Effect.all(
          [
            decodeRows(PostRow)(
              sql`SELECT id, source, author, native, published_at, observed_at FROM posts WHERE id IN ${sql.in(ids)}
                ORDER BY published_at IS NULL, published_at DESC, seq DESC`
            ),
            decodeRows(RoleRow)(
              sql`SELECT post, role, account FROM post_accounts WHERE post IN ${sql.in(ids)}
                ORDER BY post, role, position`
            ),
            decodeRows(SurfaceKeyRow)(
              sql`SELECT post, account, listing FROM post_surfaces WHERE post IN ${sql.in(ids)}
                ORDER BY post, position`
            ),
            decodeRows(SlotRow)(
              sql`SELECT post, ordinal, kind, media, asset FROM slots WHERE post IN ${sql.in(ids)}
                ORDER BY post, ordinal`
            ),
            decodeRows(TagRow)(
              sql`SELECT post, ordinal, account, point FROM slot_tags WHERE post IN ${sql.in(ids)}
                ORDER BY post, ordinal, position`
            ),
          ],
          { concurrency: 1 }
        )
      );
      const rolesOf = byPost(roles);
      const foundOf = byPost(found);
      const slotsOf = byPost(slots);
      const tagsOf = byPost(tags);
      return A.map(posts, (row) => {
        const ownRoles = rolesOf(row.id);
        const ownTags = byOrdinal(tagsOf(row.id));
        const accountsIn = (role: typeof Role.Type) =>
          A.map(
            A.filter(ownRoles, (entry) => entry.role === role),
            ({ account }) => account
          );
        return StoredPost.make({
          id: row.id,
          source: row.source,
          native: row.native,
          author: row.author,
          collaborators: accountsIn("collaborator"),
          mentions: accountsIn("mention"),
          discoveredOn: A.map(foundOf(row.id), ({ account, listing }) => SurfaceKey.make({ account, listing })),
          publishedAt: row.published_at,
          observedAt: row.observed_at,
          slots: A.map(slotsOf(row.id), (slot) =>
            MediaSlot.make({
              ordinal: slot.ordinal,
              media: slot.media,
              kind: slot.kind,
              asset: slot.asset,
              tags: A.map(ownTags(slot.ordinal), ({ account, point }) => SlotTag.make({ account, position: point })),
            })
          ),
        });
      });
    });

    const post = Effect.fn("Posts.post")(function* (id: PostId) {
      const found = yield* hydrate([id]);
      return A.head(found);
    });

    const bySource = Effect.fn("Posts.bySource")(function* (source: string) {
      const rows = yield* idRows(sql`SELECT id FROM posts WHERE source = ${source}`);
      return yield* Effect.transposeOption(O.map(A.head(rows), ({ id }) => post(id))).pipe(Effect.map(O.flatten));
    });

    const observeAll = (platform: Platform, seen: ReadonlyArray<Post["author"]>) =>
      Effect.forEach(seen, (account) => accounts.observe(platform, account), { concurrency: 1 }).pipe(
        Effect.map(A.map(({ id }) => id))
      );

    const allocate = Effect.fn("Posts.allocate")(function* (
      source: string,
      author: Ids.AccountId,
      observedAt: DateTime.Utc
    ) {
      const rows = yield* decodeRows(Seq)(
        sql`INSERT INTO posts (id, source, author, observed_at)
          VALUES (${pending}, ${source}, ${author}, ${DateTime.toEpochMillis(observedAt)}) RETURNING seq`
      );
      const { seq } = yield* firstRow(() => StorageFailed.make({ detail: "No post sequence was allocated." }))(rows);
      const id = PostId.make(`post:${seq}`);
      yield* stored(sql`UPDATE posts SET id = ${id} WHERE seq = ${seq}`);
      return id;
    });

    const write = Effect.fn("Posts.write")(function* (next: StoredPost) {
      const published = O.getOrNull(O.map(next.publishedAt, DateTime.toEpochMillis));
      const observed = DateTime.toEpochMillis(next.observedAt);
      yield* stored(
        sql`UPDATE posts SET author = ${next.author}, native = ${O.getOrNull(next.native)},
            published_at = ${published}, observed_at = ${observed}
          WHERE id = ${next.id}`
      );
      yield* stored(sql`DELETE FROM post_accounts WHERE post = ${next.id}`);
      yield* stored(sql`DELETE FROM post_surfaces WHERE post = ${next.id}`);
      yield* stored(sql`DELETE FROM slots WHERE post = ${next.id}`);
      yield* stored(sql`DELETE FROM slot_tags WHERE post = ${next.id}`);
      const roleEntries = A.appendAll(
        A.map(next.collaborators, (account, position) => ({ role: "collaborator", position, account })),
        A.map(next.mentions, (account, position) => ({ role: "mention", position, account }))
      );
      yield* Effect.forEach(
        roleEntries,
        ({ role, position, account }) =>
          stored(
            sql`INSERT INTO post_accounts (post, role, position, account) VALUES (${next.id}, ${role}, ${position}, ${account})`
          ),
        { concurrency: 1, discard: true }
      );
      yield* Effect.forEach(
        next.discoveredOn,
        Effect.fnUntraced(function* (key, position) {
          const listing = yield* stored(encodeListing(key.listing));
          yield* stored(
            sql`INSERT INTO post_surfaces (post, account, listing, position) VALUES (${next.id}, ${key.account}, ${listing}, ${position})`
          );
        }),
        { concurrency: 1, discard: true }
      );
      yield* Effect.forEach(
        next.slots,
        Effect.fnUntraced(function* (slot) {
          yield* stored(
            sql`INSERT INTO slots (post, ordinal, kind, media, asset)
              VALUES (${next.id}, ${slot.ordinal}, ${slot.kind}, ${O.getOrNull(slot.media)}, ${O.getOrNull(slot.asset)})`
          );
          yield* Effect.forEach(
            slot.tags,
            Effect.fnUntraced(function* (tag, position) {
              const point = yield* Effect.transposeOption(O.map(tag.position, flow(encodePoint, stored)));
              yield* stored(
                sql`INSERT INTO slot_tags (post, ordinal, position, account, point)
                  VALUES (${next.id}, ${slot.ordinal}, ${position}, ${tag.account}, ${O.getOrNull(point)})`
              );
            }),
            { concurrency: 1, discard: true }
          );
        }),
        { concurrency: 1, discard: true }
      );
      return next;
    });

    const record = Effect.fn("Posts.record")(function* (on: SurfaceKey, seen: Post) {
      return yield* transaction(
        Effect.gen(function* () {
          yield* requireAccount(on.account);
          const platform = seen.source.platform;
          const source = yield* stored(encodeSource(seen.source));
          const author = yield* accounts.observe(platform, seen.author);
          const collaborators = yield* observeAll(platform, seen.collaborators);
          const mentions = yield* observeAll(platform, RichText.mentions(seen.body));
          const slots = yield* Effect.forEach(
            seen.media,
            Effect.fnUntraced(function* (item, ordinal) {
              const tagged = yield* Effect.forEach(
                item.tags,
                Effect.fnUntraced(function* ({ account, position }) {
                  const held = yield* accounts.observe(platform, account);
                  return SlotTag.make({ account: held.id, position });
                }),
                { concurrency: 1 }
              );
              return MediaSlot.make({
                ordinal,
                media: O.flatMap(item.id, mediaId),
                kind: item.kind,
                tags: tagged,
              });
            }),
            { concurrency: 1 }
          );
          const existing = yield* bySource(source);
          const before = O.getOrElse(
            O.map(existing, ({ discoveredOn }) => discoveredOn),
            A.empty
          );
          const resolve = yield* survivors(
            A.flatten([
              [on.account, author.id],
              collaborators,
              mentions,
              A.flatMap(slots, ({ tags }) => A.map(tags, ({ account }) => account)),
              A.map(before, ({ account }) => account),
            ])
          );
          const resolveAll = flow(A.map(resolve), A.dedupeWith(sameAccount));
          const resolveKey = (key: SurfaceKey) =>
            SurfaceKey.make({ account: resolve(key.account), listing: key.listing });
          const resolved = A.map(slots, (slot) =>
            MediaSlot.make({
              ordinal: slot.ordinal,
              media: slot.media,
              kind: slot.kind,
              tags: A.dedupeWith(
                A.map(slot.tags, ({ account, position }) => SlotTag.make({ account: resolve(account), position })),
                sameTagged
              ),
            })
          );
          const observedAt = yield* DateTime.now;
          const id = yield* O.match(existing, {
            onSome: ({ id: held }) => Effect.succeed(held),
            onNone: () => allocate(source, resolve(author.id), observedAt),
          });
          const next = StoredPost.make({
            id,
            source: seen.source,
            native: O.flatMap(seen.id, mediaId),
            author: resolve(author.id),
            collaborators: resolveAll(collaborators),
            mentions: resolveAll(mentions),
            discoveredOn: A.dedupeWith(A.map(A.append(before, on), resolveKey), sameKey),
            publishedAt: O.orElse(seen.publishedAt, () => O.flatMap(existing, ({ publishedAt }) => publishedAt)),
            observedAt,
            slots: merged(
              O.getOrElse(
                O.map(existing, ({ slots: held }) => held),
                A.empty
              ),
              resolved
            ),
          });
          return yield* write(next);
        })
      );
    });

    const onSurface = Effect.fn("Posts.onSurface")(function* (key: SurfaceKey) {
      const account = yield* current(key.account);
      const listing = yield* stored(encodeListing(key.listing));
      const rows = yield* idRows(
        sql`SELECT post AS id FROM post_surfaces WHERE account = ${account} AND listing = ${listing}`
      );
      return yield* hydrate(A.map(rows, ({ id }) => id));
    });

    const postsOn = (key: SurfaceKey) => Stream.fromIterableEffect(onSurface(key));

    const involving = Effect.fn("Posts.involving")(function* (asked: Ids.AccountId) {
      const account = yield* current(asked);
      const rows = yield* idRows(
        sql`SELECT id FROM posts WHERE author = ${account}
          UNION SELECT post AS id FROM post_accounts WHERE account = ${account}
          UNION SELECT post AS id FROM slot_tags WHERE account = ${account}`
      );
      const found = yield* hydrate(A.map(rows, ({ id }) => id));
      return A.filter(
        A.flatMap(found, StoredPost.edges),
        ({ from, to }) => sameAccount(from, account) || sameAccount(to, account)
      );
    });

    const edges = (account: Ids.AccountId) => Stream.fromIterableEffect(involving(account));

    const hydrated = (ids: ReadonlyArray<{ readonly id: PostId }>) => hydrate(A.map(ids, ({ id }) => id));

    const touching = Effect.fn("Posts.touching")(function* (accounts: ReadonlyArray<Ids.AccountId>) {
      const survivors = yield* Effect.forEach(accounts, current, { concurrency: 1 });
      const rows = yield* idRows(
        sql`SELECT id FROM posts WHERE author IN ${sql.in(survivors)}
          UNION SELECT post AS id FROM post_accounts WHERE role = 'collaborator' AND account IN ${sql.in(survivors)}
          UNION SELECT post AS id FROM slot_tags WHERE account IN ${sql.in(survivors)}
          UNION SELECT post AS id FROM post_surfaces WHERE account IN ${sql.in(survivors)}`
      );
      return yield* hydrated(rows);
    });

    const holding = Effect.fn("Posts.holding")(function* (asset: Sha256.Sha256Hex) {
      const rows = yield* idRows(sql`SELECT DISTINCT post AS id FROM slots WHERE asset = ${asset}`);
      return yield* hydrated(rows);
    });

    return { surfaces, surface, putSurface, record, post, postsOn, edges, touching, holding };
  })
);
