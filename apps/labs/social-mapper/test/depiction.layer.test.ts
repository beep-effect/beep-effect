import * as Sha256 from "@beep/schema/Sha256";
import { PartyId } from "@beep/shared-domain/identity/Party";
import { describe, it } from "@effect/vitest";
import { assertNone, assertSome, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as HashMap from "effect/HashMap";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Str from "effect/String";
import { Accounts } from "@/core/account";
import { AssetOrigin, Assets } from "@/core/asset";
import { Account as Seen } from "@/core/content";
import { Depiction, Depictions, Judgement, Producer, ReviewItem, ReviewWindow } from "@/core/depiction";
import { Links } from "@/core/link";
import { Parties, PartyDraft, PartyProfile } from "@/core/party";
import { Posts } from "@/core/post";
import { SurfaceKey } from "@/core/surface";
import { grid, looks, png, readPost, TempStore } from "./store.layer.ts";
import type { ReviewState } from "@/core/depiction";
import type { PostId } from "@/core/post";

const dana = { by: "id", id: "1", handle: "dana" } as const;

const poster = { by: "id", id: "2", handle: "poster" } as const;

const at = DateTime.makeUnsafe(0);

const depicted = Judgement.make({ verdict: "depicted", producer: Producer.cases.human.make({ at }) });

const absent = Judgement.make({ verdict: "absent", producer: Producer.cases.human.make({ at }) });

const page = (state: ReviewState, offset = 0, limit = 200) => ReviewWindow.make({ state, offset, limit });

const save = Effect.fn("save")(function* (post: PostId, ordinal: number, salt: number) {
  const assets = yield* Assets;
  const { asset } = yield* assets.ingest(png(salt, looks.flat), AssetOrigin.cases.slot.make({ post, ordinal }));
  return asset.id;
});

const world = Effect.gen(function* () {
  const accounts = yield* Accounts;
  const parties = yield* Parties;
  const links = yield* Links;
  const posts = yield* Posts;
  const assets = yield* Assets;
  const reference = yield* assets.ingest(png(1, looks.flat), AssetOrigin.cases.upload.make({}));
  const created = yield* parties.create(PartyDraft.cases.Person.make({ label: "Dana" }), reference.asset.id);
  const party = PartyProfile.id(created);
  const own = yield* accounts.observe("instagram", Seen.cases.id.make({ id: "1", handle: O.some("dana") }));
  const friend = yield* accounts.observe("instagram", Seen.cases.id.make({ id: "4", handle: O.some("friend") }));
  yield* links.declare(party, own.id);
  const tagged = SurfaceKey.make({ account: own.id, listing: grid("tagged") });
  const mine = SurfaceKey.make({ account: own.id, listing: grid("posts") });
  const theirs = SurfaceKey.make({ account: friend.id, listing: grid("posts") });
  const gallery = yield* posts.record(
    tagged,
    readPost({
      source: "https://www.instagram.com/p/CxYz_12-aa",
      author: poster,
      media: [{ kind: "image" }, { kind: "image", tags: [{ account: dana }] }, { kind: "image" }, { kind: "image" }],
      publishedAt: 1_000,
    })
  );
  const untagged = yield* posts.record(
    tagged,
    readPost({
      source: "https://www.instagram.com/p/CxYz_12-bb",
      author: { by: "id", id: "3", handle: "other" },
      media: [{ kind: "image" }],
      publishedAt: 5_000,
    })
  );
  const ownTagged = yield* posts.record(
    mine,
    readPost({
      source: "https://www.instagram.com/p/CxYz_12-cc",
      author: dana,
      media: [{ kind: "image", tags: [{ account: dana }] }],
    })
  );
  const ownPlain = yield* posts.record(
    mine,
    readPost({ source: "https://www.instagram.com/p/CxYz_12-ee", author: dana, media: [{ kind: "image" }] })
  );
  const elsewhere = yield* posts.record(
    mine,
    readPost({
      source: "https://www.instagram.com/p/CxYz_12-dd",
      author: poster,
      media: [{ kind: "image", tags: [{ account: { by: "handle", handle: "stranger" } }] }],
    })
  );
  const shared = yield* posts.record(
    theirs,
    readPost({
      source: "https://www.instagram.com/p/CxYz_12-ff",
      author: { by: "id", id: "4", handle: "friend" },
      collaborators: [dana],
      media: [{ kind: "image" }],
      publishedAt: 9_000,
    })
  );
  const first = yield* save(gallery.id, 0, 12);
  const second = yield* save(gallery.id, 1, 13);
  const third = yield* save(gallery.id, 2, 14);
  const lone = yield* save(untagged.id, 0, 15);
  const kept = yield* save(ownTagged.id, 0, 16);
  const stray = yield* save(elsewhere.id, 0, 17);
  const plain = yield* save(ownPlain.id, 0, 18);
  yield* save(shared.id, 0, 13);
  return {
    party,
    own,
    tagged,
    gallery,
    untagged,
    ownTagged,
    ownPlain,
    elsewhere,
    shared,
    first,
    second,
    third,
    lone,
    kept,
    stray,
    plain,
  };
});

describe("Depictions.queue", () => {
  it.layer(TempStore, { timeout: "10 seconds", buildPerTest: true })((it) => {
    it.effect("lists each saved file of the party's posts once, strongest reason first", () =>
      Effect.gen(function* () {
        const depictions = yield* Depictions;
        const found = yield* world;
        const { party, gallery, untagged, ownTagged, ownPlain, elsewhere, shared } = found;
        const { items, total } = yield* depictions.queue(party, page("unjudged"));
        const siblings = A.sort([found.first, found.third], Order.String);
        const slotOf = (asset: Sha256.Sha256Hex) => (asset === found.first ? 0 : 2);
        deepStrictEqual(
          A.map(items, ({ asset, sources }) => [asset, A.map(sources, ({ post, slot, hint }) => [post, slot, hint])]),
          [
            [
              found.second,
              [
                [gallery.id, 1, "taggedHere"],
                [shared.id, 0, "coauthor"],
              ],
            ],
            [found.kept, [[ownTagged.id, 0, "taggedHere"]]],
            ...A.map(siblings, (asset) => [asset, [[gallery.id, slotOf(asset), "taggedInPost"]]]),
            [found.lone, [[untagged.id, 0, "taggedTab"]]],
            [found.plain, [[ownPlain.id, 0, "ownPost"]]],
            [found.stray, [[elsewhere.id, 0, "ownListing"]]],
          ]
        );
        strictEqual(total, 7);
        const lead = O.map(A.head(items), ReviewItem.lead);
        assertSome(
          O.map(lead, ({ author }) => author.id),
          gallery.author
        );
        assertSome(
          O.flatMap(lead, ({ foundOn }) => foundOn),
          found.tagged
        );
        strictEqual(
          A.every(items, ({ judgement }) => O.isNone(judgement)),
          true
        );
      })
    );

    it.effect("pages one state at a time and counts the whole review", () =>
      Effect.gen(function* () {
        const depictions = yield* Depictions;
        const found = yield* world;
        const { party } = found;
        yield* depictions.judge(Depiction.make({ party, asset: found.second, judgement: depicted }));
        yield* depictions.judge(Depiction.make({ party, asset: found.lone, judgement: absent }));
        const whole = yield* depictions.queue(party, page("unjudged"));
        const window = yield* depictions.queue(party, page("unjudged", 1, 2));
        deepStrictEqual(
          A.map(window.items, ({ asset }) => asset),
          A.map(A.take(A.drop(whole.items, 1), 2), ({ asset }) => asset)
        );
        strictEqual(window.total, 5);
        const kept = yield* depictions.queue(party, page("depicted"));
        deepStrictEqual(
          A.map(kept.items, ({ asset }) => asset),
          [found.second]
        );
        const dropped = yield* depictions.queue(party, page("absent"));
        deepStrictEqual(
          A.map(dropped.items, ({ asset }) => asset),
          [found.lone]
        );
        const tally = yield* depictions.tally(party);
        deepStrictEqual([tally.unjudged, tally.depicted, tally.absent], [5, 1, 1]);
        const judged = yield* depictions.judgements(party);
        strictEqual(HashMap.size(judged), 2);
        assertSome(
          O.map(HashMap.get(judged, found.lone), ({ verdict }) => verdict),
          "absent"
        );
      })
    );

    it.effect("carries a judgement to the item and drops it again when cleared", () =>
      Effect.gen(function* () {
        const depictions = yield* Depictions;
        const { party, second } = yield* world;
        yield* depictions.judge(Depiction.make({ party, asset: second, judgement: depicted }));
        yield* depictions.judge(Depiction.make({ party, asset: second, judgement: depicted }));
        const judged = yield* depictions.queue(party, page("depicted"));
        assertSome(
          O.flatMap(A.head(judged.items), ({ judgement }) => judgement),
          depicted
        );
        yield* depictions.clear(party, second);
        const cleared = yield* depictions.queue(party, page("unjudged"));
        assertNone(O.flatMap(A.head(cleared.items), ({ judgement }) => judgement));
        assertSome(
          O.map(A.head(cleared.items), ({ asset }) => asset),
          second
        );
      })
    );

    it.effect("reports a missing party or asset", () =>
      Effect.gen(function* () {
        const depictions = yield* Depictions;
        const { party, second } = yield* world;
        const missing = PartyId.make(9);
        const none = Sha256.Sha256Hex.make(Str.repeat(64)("0"));
        const refusals = yield* Effect.all(
          [
            Effect.flip(depictions.judge(Depiction.make({ party: missing, asset: second, judgement: depicted }))),
            Effect.flip(depictions.judge(Depiction.make({ party, asset: none, judgement: depicted }))),
            Effect.flip(depictions.queue(missing, page("unjudged"))),
            Effect.flip(depictions.tally(missing)),
          ],
          { concurrency: 1 }
        );
        deepStrictEqual(
          A.map(refusals, ({ _tag }) => _tag),
          ["PartyNotFound", "AssetNotFound", "PartyNotFound", "PartyNotFound"]
        );
      })
    );

    it.effect("lists nothing for a party with no confirmed account", () =>
      Effect.gen(function* () {
        const depictions = yield* Depictions;
        const links = yield* Links;
        const { party, own } = yield* world;
        yield* links.unlink(party, own.id);
        const remaining = yield* depictions.queue(party, page("unjudged"));
        deepStrictEqual([remaining.items, remaining.total], [[], 0]);
        const tally = yield* depictions.tally(party);
        deepStrictEqual([tally.unjudged, tally.depicted, tally.absent], [0, 0, 0]);
      })
    );
  });
});
