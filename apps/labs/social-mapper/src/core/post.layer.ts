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
import { flow, pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import { AccountNotFound, Accounts } from "./account.ts";
import { MediaKind, Point, RichText } from "./content.ts";
import { decodeRows, LibraryDatabase, stored } from "./database.ts";
import { PostLocatorFromUrl } from "./locator.ts";
import { MediaSlot, Ordinal, PostId, Posts, SlotTag, StoredPost } from "./post.ts";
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

const Next = S.Struct({ next: S.Int });

const Held = S.Struct({ id: Ids.AccountId });

const encodeListing = S.encodeEffect(S.fromJsonString(SurfaceListing));

const encodeSurface = S.encodeEffect(S.fromJsonString(Surface));

const encodePoint = S.encodeEffect(S.fromJsonString(Point));

const encodeSource = S.encodeEffect(PostLocatorFromUrl);

const mediaId = S.decodeUnknownOption(Identifier.IdentifierValue);

const sameAccount = S.toEquivalence(Ids.AccountId);

const samePost = S.toEquivalence(PostId);

const sameKey = S.toEquivalence(SurfaceKey);

const forPost =
  (post: PostId) =>
  <Row extends { readonly post: PostId }>(rows: ReadonlyArray<Row>): ReadonlyArray<Row> =>
    A.filter(rows, (row) => samePost(row.post, post));

const merged = (existing: ReadonlyArray<MediaSlot>, fresh: ReadonlyArray<MediaSlot>): ReadonlyArray<MediaSlot> =>
  A.appendAll(
    A.map(fresh, (slot) =>
      MediaSlot.make({
        ordinal: slot.ordinal,
        media: slot.media,
        kind: slot.kind,
        tags: slot.tags,
        asset: O.orElse(
          O.flatMap(A.get(existing, slot.ordinal), ({ asset }) => asset),
          () => slot.asset
        ),
      })
    ),
    A.drop(existing, A.length(fresh))
  );

/**
 * **Details**
 *
 * A stored post is spread over `posts`, `post_accounts` (co-authors and
 * mentions in order), `post_surfaces` (the surfaces it was found on), `slots`
 * and `slot_tags`, and reassembled through the `StoredPost` schemas on read.
 * `record` keys a post by its source URL, so recording it again from another
 * surface merges `discoveredOn`, replaces what the site now shows, and keeps
 * every slot's saved asset, including slots the site no longer lists.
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

    const requireAccount = Effect.fn("Posts.requireAccount")(function* (account: Ids.AccountId) {
      const rows = yield* decodeRows(Held)(sql`SELECT id FROM accounts WHERE id = ${account}`);
      return yield* Effect.fromOption(A.head(rows)).pipe(Effect.mapError(() => AccountNotFound.make({ account })));
    });

    const surfaces = Effect.fn("Posts.surfaces")(function* (account: Ids.AccountId) {
      const rows = yield* surfaceRows(sql`SELECT body FROM surfaces WHERE account = ${account} ORDER BY rowid`);
      return A.map(rows, ({ body }) => body);
    });

    const surface = Effect.fn("Posts.surface")(function* (key: SurfaceKey) {
      const listing = yield* stored(encodeListing(key.listing));
      const rows = yield* surfaceRows(
        sql`SELECT body FROM surfaces WHERE account = ${key.account} AND listing = ${listing}`
      );
      return O.map(A.head(rows), ({ body }) => body);
    });

    const putSurface = Effect.fn("Posts.putSurface")(function* (next: Surface) {
      yield* requireAccount(next.key.account);
      const listing = yield* stored(encodeListing(next.key.listing));
      const body = yield* stored(encodeSurface(next));
      yield* stored(
        sql`INSERT INTO surfaces (account, listing, body) VALUES (${next.key.account}, ${listing}, ${body})
          ON CONFLICT (account, listing) DO UPDATE SET body = excluded.body`
      );
    });

    const hydrate = Effect.fn("Posts.hydrate")(function* (ids: ReadonlyArray<PostId>) {
      const posts = yield* decodeRows(PostRow)(
        sql`SELECT id, source, author, native, published_at, observed_at FROM posts WHERE id IN ${sql.in(ids)}
          ORDER BY published_at IS NULL, published_at DESC, seq DESC`
      );
      const roles = yield* decodeRows(RoleRow)(
        sql`SELECT post, role, account FROM post_accounts WHERE post IN ${sql.in(ids)} ORDER BY post, role, position`
      );
      const found = yield* decodeRows(SurfaceKeyRow)(
        sql`SELECT post, account, listing FROM post_surfaces WHERE post IN ${sql.in(ids)} ORDER BY post, position`
      );
      const slots = yield* decodeRows(SlotRow)(
        sql`SELECT post, ordinal, kind, media, asset FROM slots WHERE post IN ${sql.in(ids)} ORDER BY post, ordinal`
      );
      const tags = yield* decodeRows(TagRow)(
        sql`SELECT post, ordinal, account, point FROM slot_tags WHERE post IN ${sql.in(ids)}
          ORDER BY post, ordinal, position`
      );
      return A.map(posts, (row) => {
        const own = forPost(row.id);
        const ownRoles = own(roles);
        const ownTags = own(tags);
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
          discoveredOn: A.map(own(found), ({ account, listing }) => SurfaceKey.make({ account, listing })),
          publishedAt: row.published_at,
          observedAt: row.observed_at,
          slots: A.map(own(slots), (slot) =>
            MediaSlot.make({
              ordinal: slot.ordinal,
              media: slot.media,
              kind: slot.kind,
              asset: slot.asset,
              tags: A.map(
                A.filter(ownTags, ({ ordinal }) => ordinal === slot.ordinal),
                ({ account, point }) => SlotTag.make({ account, position: point })
              ),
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
        Effect.map(
          flow(
            A.map(({ id }) => id),
            A.dedupeWith(sameAccount)
          )
        )
      );

    const write = Effect.fn("Posts.write")(function* (next: StoredPost, source: string) {
      const seqRows = yield* decodeRows(Next)(sql`SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM posts`);
      const seq = pipe(A.head(seqRows), O.match({ onNone: () => 1, onSome: ({ next: value }) => value }));
      const published = O.getOrNull(O.map(next.publishedAt, DateTime.toEpochMillis));
      const observed = DateTime.toEpochMillis(next.observedAt);
      yield* stored(
        sql`INSERT INTO posts (seq, id, source, author, native, published_at, observed_at)
          VALUES (${seq}, ${next.id}, ${source}, ${next.author}, ${O.getOrNull(next.native)}, ${published}, ${observed})
          ON CONFLICT (id) DO UPDATE SET author = excluded.author, native = excluded.native,
            published_at = excluded.published_at, observed_at = excluded.observed_at`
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
                tags: A.dedupeWith(tagged, (left, right) => sameAccount(left.account, right.account)),
              });
            }),
            { concurrency: 1 }
          );
          const existing = yield* bySource(source);
          const id = yield* O.match(existing, {
            onSome: ({ id: held }) => Effect.succeed(held),
            onNone: () =>
              decodeRows(Next)(sql`SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM posts`).pipe(
                Effect.map(
                  flow(A.head, O.match({ onNone: () => 1, onSome: ({ next }) => next }), (next) =>
                    PostId.make(`post:${next}`)
                  )
                )
              ),
          });
          const observedAt = yield* DateTime.now;
          const before = O.map(existing, ({ discoveredOn }) => discoveredOn);
          const next = StoredPost.make({
            id,
            source: seen.source,
            native: O.flatMap(seen.id, mediaId),
            author: author.id,
            collaborators,
            mentions,
            discoveredOn: A.dedupeWith(A.append(O.getOrElse(before, A.empty), on), sameKey),
            publishedAt: O.orElse(seen.publishedAt, () => O.flatMap(existing, ({ publishedAt }) => publishedAt)),
            observedAt,
            slots: merged(
              O.getOrElse(
                O.map(existing, ({ slots: held }) => held),
                A.empty
              ),
              slots
            ),
          });
          return yield* write(next, source);
        })
      );
    });

    const onSurface = Effect.fn("Posts.onSurface")(function* (key: SurfaceKey) {
      const listing = yield* stored(encodeListing(key.listing));
      const rows = yield* idRows(
        sql`SELECT post AS id FROM post_surfaces WHERE account = ${key.account} AND listing = ${listing}`
      );
      return yield* hydrate(A.map(rows, ({ id }) => id));
    });

    const postsOn = (key: SurfaceKey) => Stream.fromIterableEffect(onSurface(key));

    const involving = Effect.fn("Posts.involving")(function* (account: Ids.AccountId) {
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

    return { surfaces, surface, putSurface, record, post, postsOn, edges };
  })
);
