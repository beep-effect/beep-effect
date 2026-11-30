/**
 * The `Depictions` store over the party-model database, and the tagged review
 * queue read from stored posts.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Sha256 from "@beep/schema/Sha256";
import { PartyId } from "@beep/shared-domain/identity/Party";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as HashMap from "effect/HashMap";
import * as HashSet from "effect/HashSet";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import { AssetNotFound } from "./asset.ts";
import { decodeRows, LibraryDatabase, stored } from "./database.ts";
import { Depictions, Judgement, ReviewItem } from "./depiction.ts";
import { Links } from "./link.ts";
import { PartyNotFound } from "./party.ts";
import { PostId, Posts, StoredPost } from "./post.ts";
import { SurfaceListing } from "./surface.ts";
import type * as Ids from "@beep/party-domain/Ids";
import type { Depiction } from "./depiction.ts";

const JudgedRow = S.Struct({ asset: Sha256.Sha256Hex, body: S.fromJsonString(Judgement) });

const IdRow = S.Struct({ id: PostId });

const PartyRow = S.Struct({ id: PartyId });

const AssetRow = S.Struct({ id: Sha256.Sha256Hex });

const encodeJudgement = S.encodeEffect(S.fromJsonString(Judgement));

const itemsOf = (
  party: PartyId,
  mine: HashSet.HashSet<Ids.AccountId>,
  judged: HashMap.HashMap<Sha256.Sha256Hex, Judgement>,
  post: StoredPost
): ReadonlyArray<ReviewItem> => {
  const own = (account: Ids.AccountId) => HashSet.has(mine, account);
  const taggedOwn = A.filter(StoredPost.tagged(post), own);
  const onTaggedTab = A.filter(
    post.discoveredOn,
    ({ account, listing }) => own(account) && SurfaceListing.tagged(listing)
  );
  const linked = O.orElse(A.head(taggedOwn), () => O.map(A.head(onTaggedTab), ({ account }) => account));
  return own(post.author)
    ? []
    : O.match(linked, {
        onNone: () => [],
        onSome: (account) =>
          A.getSomes(
            A.map(post.slots, (slot) =>
              O.map(slot.asset, (asset) =>
                ReviewItem.make({
                  party,
                  post: post.id,
                  author: post.author,
                  linked: account,
                  slot: slot.ordinal,
                  kind: slot.kind,
                  asset,
                  taggedHere: A.some(slot.tags, (tag) => own(tag.account)),
                  publishedAt: post.publishedAt,
                  judgement: HashMap.get(judged, asset),
                })
              )
            )
          ),
      });
};

/**
 * **Details**
 *
 * A judgement is a row of `depictions` keyed by party and asset; clearing it
 * deletes the row, which is how an asset returns to unjudged. The queue is
 * read from stored posts that another account published and that either tag
 * one of the party's confirmed accounts on some slot or were found on the
 * tagged tab of one. Every slot of such a post with a saved file is an item,
 * marked `taggedHere` only when that slot itself carries the tag, so a gallery
 * tagged on one picture lists its other pictures after it. A tag never writes
 * a verdict.
 *
 * **Example** (Provide the depiction store)
 *
 * ```ts import.meta.vitest name="Provide the depiction store"
 * import { DepictionsLayer } from "@/core/depiction.layer"
 * import * as Layer from "effect/Layer"
 *
 * Layer.isLayer(DepictionsLayer) // => true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const DepictionsLayer: Layer.Layer<Depictions, never, LibraryDatabase | Links | Posts> = Layer.effect(
  Depictions,
  Effect.gen(function* () {
    const { sql, transaction } = yield* LibraryDatabase;
    const links = yield* Links;
    const posts = yield* Posts;

    const judge = Effect.fn("Depictions.judge")(function* (depiction: Depiction) {
      const { party, asset, judgement } = depiction;
      yield* transaction(
        Effect.gen(function* () {
          const parties = yield* decodeRows(PartyRow)(sql`SELECT id FROM parties WHERE id = ${party}`);
          yield* Effect.fromOption(A.head(parties)).pipe(Effect.mapError(() => PartyNotFound.make({ party })));
          const assets = yield* decodeRows(AssetRow)(sql`SELECT id FROM assets WHERE id = ${asset}`);
          yield* Effect.fromOption(A.head(assets)).pipe(Effect.mapError(() => AssetNotFound.make({ asset })));
          const body = yield* stored(encodeJudgement(judgement));
          yield* stored(
            sql`INSERT INTO depictions (party, asset, verdict, body) VALUES (${party}, ${asset}, ${judgement.verdict}, ${body})
              ON CONFLICT (party, asset) DO UPDATE SET verdict = excluded.verdict, body = excluded.body`
          );
        })
      );
    });

    const clear = Effect.fn("Depictions.clear")(function* (party: PartyId, asset: Sha256.Sha256Hex) {
      yield* stored(sql`DELETE FROM depictions WHERE party = ${party} AND asset = ${asset}`);
    });

    const review = Effect.fn("Depictions.review")(function* (party: PartyId) {
      const accounts = yield* links.accountsOf(party);
      const mine = HashSet.fromIterable(A.map(accounts, ({ id }) => id));
      const ids = A.map(accounts, ({ id }) => id);
      const judged = yield* decodeRows(JudgedRow)(sql`SELECT asset, body FROM depictions WHERE party = ${party}`);
      const candidates = yield* decodeRows(IdRow)(
        sql`SELECT post AS id FROM slot_tags WHERE account IN ${sql.in(ids)}
          UNION SELECT post AS id FROM post_surfaces WHERE account IN ${sql.in(ids)}`
      );
      const found = yield* Effect.forEach(candidates, ({ id }) => posts.post(id), { concurrency: 1 });
      const verdicts = HashMap.fromIterable(A.map(judged, ({ asset, body }) => [asset, body] as const));
      return A.sort(
        A.flatMap(A.getSomes(found), (post) => itemsOf(party, mine, verdicts, post)),
        ReviewItem.order
      );
    });

    const queue = (party: PartyId) => Stream.fromIterableEffect(review(party));

    return { judge, clear, queue };
  })
);
