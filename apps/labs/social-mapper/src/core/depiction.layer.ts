/**
 * The `Depictions` store over the party-model database, and the per-file
 * review read from stored posts.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Sha256 from "@beep/schema/Sha256";
import { PartyId } from "@beep/shared-domain/identity/Party";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as HashSet from "effect/HashSet";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import { Accounts } from "./account.ts";
import { AssetNotFound } from "./asset.ts";
import { decodeRows, firstRow, LibraryDatabase, stored } from "./database.ts";
import { Depictions, Judgement, ReviewItem, ReviewPage, ReviewSource, ReviewTally } from "./depiction.ts";
import { Links } from "./link.ts";
import { PartyNotFound } from "./party.ts";
import { Posts } from "./post.ts";
import { StorageFailed } from "./storage.ts";
import { SurfaceListing } from "./surface.ts";
import type * as Ids from "@beep/party-domain/Ids";
import type { Account } from "./account.ts";
import type { MediaKind } from "./content.ts";
import type { Depiction, ReviewHint, ReviewWindow } from "./depiction.ts";
import type { MediaSlot, StoredPost } from "./post.ts";

const JudgedRow = S.Struct({ asset: Sha256.Sha256Hex, body: S.fromJsonString(Judgement) });

const PartyRow = S.Struct({ id: PartyId });

const AssetRow = S.Struct({ id: Sha256.Sha256Hex });

const encodeJudgement = S.encodeEffect(S.fromJsonString(Judgement));

type Placed = {
  readonly asset: Sha256.Sha256Hex;
  readonly kind: MediaKind;
  readonly source: ReviewSource;
};

const hintOf = (own: (account: Ids.AccountId) => boolean, post: StoredPost) => {
  const onOwn = A.filter(post.discoveredOn, ({ account }) => own(account));
  const onOwnTagged = A.filter(onOwn, ({ listing }) => SurfaceListing.tagged(listing));
  const taggedOn = (slot: MediaSlot) => A.some(slot.tags, ({ account }) => own(account));
  const taggedInPost = A.some(post.slots, taggedOn);
  const foundOn = O.orElse(A.head(onOwnTagged), () => A.head(onOwn));
  const reason = (slot: MediaSlot): ReadonlyArray<readonly [ReviewHint, boolean]> => [
    ["taggedHere", taggedOn(slot)],
    ["taggedInPost", taggedInPost],
    ["coauthor", A.some(post.collaborators, own)],
    ["taggedTab", A.isReadonlyArrayNonEmpty(onOwnTagged)],
    ["ownPost", own(post.author)],
    ["ownListing", A.isReadonlyArrayNonEmpty(onOwn)],
  ];
  return (slot: MediaSlot) => ({
    hint: pipe(
      A.findFirst(reason(slot), ([, holds]) => holds),
      O.map(([hint]) => hint)
    ),
    foundOn,
  });
};

const heldIn =
  (own: (account: Ids.AccountId) => boolean) =>
  (post: StoredPost): ReadonlyArray<Sha256.Sha256Hex> => {
    const why = hintOf(own, post);
    return A.getSomes(A.map(post.slots, (slot) => O.flatMap(why(slot).hint, () => slot.asset)));
  };

const placedIn = (
  own: (account: Ids.AccountId) => boolean,
  author: Account,
  post: StoredPost
): ReadonlyArray<Placed> => {
  const why = hintOf(own, post);
  return A.getSomes(
    A.map(post.slots, (slot) => {
      const { hint, foundOn } = why(slot);
      return O.zipWith(slot.asset, hint, (asset, hint) => ({
        asset,
        kind: slot.kind,
        source: ReviewSource.make({
          post: post.id,
          source: post.source,
          author,
          slot: slot.ordinal,
          hint,
          foundOn,
          publishedAt: post.publishedAt,
        }),
      }));
    })
  );
};

const itemsOf = (
  party: PartyId,
  judged: HashMap.HashMap<Sha256.Sha256Hex, Judgement>,
  placed: ReadonlyArray<Placed>
): ReadonlyArray<ReviewItem> =>
  A.sort(
    A.map(R.values(A.groupBy(placed, ({ asset }) => asset)), (copies) => {
      const [lead] = copies;
      return ReviewItem.make({
        party,
        asset: lead.asset,
        kind: lead.kind,
        sources: A.sort(
          A.map(copies, ({ source }) => source),
          ReviewSource.order
        ),
        judgement: HashMap.get(judged, lead.asset),
      });
    }),
    ReviewItem.order
  );

/**
 * **Details**
 *
 * A judgement is a row of `depictions` keyed by party and asset; clearing it
 * deletes the row, which is how an asset returns to unjudged. The review is
 * read from every stored post that one of the party's confirmed accounts
 * published, co-authored, is tagged in, or was found on a listing of. Each
 * saved file of such a post is one item, whatever number of slots hold it,
 * and each slot that holds it is a source carrying the strongest reason it
 * is there. A tag never writes a verdict.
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
export const DepictionsLayer: Layer.Layer<Depictions, never, LibraryDatabase | Links | Posts | Accounts> = Layer.effect(
  Depictions,
  Effect.gen(function* () {
    const { sql, transaction } = yield* LibraryDatabase;
    const links = yield* Links;
    const posts = yield* Posts;
    const accounts = yield* Accounts;

    const judge = Effect.fn("Depictions.judge")(function* (depiction: Depiction) {
      const { party, asset, judgement } = depiction;
      yield* transaction(
        Effect.gen(function* () {
          const parties = yield* decodeRows(PartyRow)(sql`SELECT id FROM parties WHERE id = ${party}`);
          yield* firstRow(() => PartyNotFound.make({ party }))(parties);
          const assets = yield* decodeRows(AssetRow)(sql`SELECT id FROM assets WHERE id = ${asset}`);
          yield* firstRow(() => AssetNotFound.make({ asset }))(assets);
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

    const judgements = Effect.fn("Depictions.judgements")(function* (party: PartyId) {
      const rows = yield* decodeRows(JudgedRow)(sql`SELECT asset, body FROM depictions WHERE party = ${party}`);
      return HashMap.fromIterable(A.map(rows, ({ asset, body }) => [asset, body] as const));
    });

    const authorOf = (author: Ids.AccountId) =>
      accounts.get(author).pipe(
        Effect.catchTag("AccountNotFound", () =>
          Effect.fail(StorageFailed.make({ detail: `The author ${author} of a stored post is not on file.` }))
        ),
        Effect.map((account) => [author, account] as const)
      );

    const review = Effect.fn("Depictions.review")(function* (party: PartyId) {
      const confirmed = yield* links.accountsOf(party);
      const mine = HashSet.fromIterable(A.map(confirmed, ({ id }) => id));
      const own = (account: Ids.AccountId) => HashSet.has(mine, account);
      const found = yield* posts.touching(A.fromIterable(mine));
      const known = yield* Effect.forEach(A.dedupe(A.map(found, ({ author }) => author)), authorOf, {
        concurrency: 1,
      });
      const authors = HashMap.fromIterable(known);
      const placed = A.flatMap(found, (post) =>
        O.match(HashMap.get(authors, post.author), {
          onNone: A.empty,
          onSome: (author) => placedIn(own, author, post),
        })
      );
      const judged = yield* judgements(party);
      return itemsOf(party, judged, placed);
    });

    const queue = Effect.fn("Depictions.queue")(function* (party: PartyId, window: ReviewWindow) {
      const items = yield* review(party);
      const matching = A.filter(items, (item) => ReviewItem.state(item) === window.state);
      return ReviewPage.make({
        items: A.take(A.drop(matching, window.offset), window.limit),
        total: A.length(matching),
      });
    });

    const tally = Effect.fn("Depictions.tally")(function* (party: PartyId) {
      const confirmed = yield* links.accountsOf(party);
      const mine = HashSet.fromIterable(A.map(confirmed, ({ id }) => id));
      const found = yield* posts.touching(A.fromIterable(mine));
      const judged = yield* judgements(party);
      const held = A.dedupe(
        A.flatMap(
          found,
          heldIn((account) => HashSet.has(mine, account))
        )
      );
      return ReviewTally.of(A.map(held, (asset) => ({ judgement: HashMap.get(judged, asset) })));
    });

    return { judge, clear, queue, tally, judgements };
  })
);
