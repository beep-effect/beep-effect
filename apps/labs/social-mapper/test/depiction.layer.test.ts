import * as Sha256 from "@beep/schema/Sha256";
import { PartyId } from "@beep/shared-domain/identity/Party";
import { describe, it } from "@effect/vitest";
import { assertNone, assertSome, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import { Accounts } from "@/core/account";
import { AssetOrigin, Assets } from "@/core/asset";
import { Account as Seen } from "@/core/content";
import { Depiction, Depictions, Judgement, Producer } from "@/core/depiction";
import { Links } from "@/core/link";
import { Parties, PartyDraft, PartyProfile } from "@/core/party";
import { Posts } from "@/core/post";
import { SurfaceKey } from "@/core/surface";
import { grid, looks, png, readPost, TempStore } from "./store.layer.ts";
import type { PostId } from "@/core/post";

const dana = { by: "id", id: "1", handle: "dana" } as const;

const poster = { by: "id", id: "2", handle: "poster" } as const;

const depicted = Judgement.make({
  verdict: "depicted",
  producer: Producer.cases.human.make({ at: DateTime.makeUnsafe(0) }),
});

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
  yield* links.declare(party, own.id);
  const tagged = SurfaceKey.make({ account: own.id, listing: grid("tagged") });
  const mine = SurfaceKey.make({ account: own.id, listing: grid("posts") });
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
  const ownPost = yield* posts.record(
    mine,
    readPost({
      source: "https://www.instagram.com/p/CxYz_12-cc",
      author: dana,
      media: [{ kind: "image", tags: [{ account: dana }] }],
    })
  );
  const elsewhere = yield* posts.record(
    mine,
    readPost({
      source: "https://www.instagram.com/p/CxYz_12-dd",
      author: poster,
      media: [{ kind: "image", tags: [{ account: { by: "handle", handle: "stranger" } }] }],
    })
  );
  const first = yield* save(gallery.id, 0, 12);
  const second = yield* save(gallery.id, 1, 13);
  const third = yield* save(gallery.id, 2, 14);
  const lone = yield* save(untagged.id, 0, 15);
  yield* save(ownPost.id, 0, 16);
  yield* save(elsewhere.id, 0, 17);
  return { party, own, gallery, untagged, first, second, third, lone };
});

describe("Depictions.queue", () => {
  it.layer(TempStore, { timeout: "10 seconds", buildPerTest: true })((it) => {
    it.effect("lists only images from other people's posts that tag the party, the tagged one first", () =>
      Effect.gen(function* () {
        const depictions = yield* Depictions;
        const { party, own, gallery, untagged, first, second, third, lone } = yield* world;
        const items = yield* Stream.runCollect(depictions.queue(party));
        deepStrictEqual(
          A.map(items, ({ post, slot, asset, taggedHere }) => [post, slot, asset, taggedHere]),
          [
            [gallery.id, 1, second, true],
            [untagged.id, 0, lone, false],
            [gallery.id, 0, first, false],
            [gallery.id, 2, third, false],
          ]
        );
        deepStrictEqual(A.dedupe(A.map(items, ({ linked }) => linked)), [own.id]);
        strictEqual(
          A.every(items, ({ judgement }) => O.isNone(judgement)),
          true
        );
      })
    );

    it.effect("carries a judgement to the item and drops it again when cleared", () =>
      Effect.gen(function* () {
        const depictions = yield* Depictions;
        const { party, second } = yield* world;
        yield* depictions.judge(Depiction.make({ party, asset: second, judgement: depicted }));
        yield* depictions.judge(Depiction.make({ party, asset: second, judgement: depicted }));
        const judged = yield* Stream.runHead(depictions.queue(party));
        assertSome(
          O.flatMap(judged, ({ judgement }) => judgement),
          depicted
        );
        yield* depictions.clear(party, second);
        const cleared = yield* Stream.runHead(depictions.queue(party));
        assertNone(O.flatMap(cleared, ({ judgement }) => judgement));
      })
    );

    it.effect("reports a missing party or asset", () =>
      Effect.gen(function* () {
        const depictions = yield* Depictions;
        const { party, second } = yield* world;
        const absent = Sha256.Sha256Hex.make(Str.repeat(64)("0"));
        strictEqual(
          (yield* Effect.flip(
            depictions.judge(Depiction.make({ party: PartyId.make(9), asset: second, judgement: depicted }))
          ))._tag,
          "PartyNotFound"
        );
        strictEqual(
          (yield* Effect.flip(depictions.judge(Depiction.make({ party, asset: absent, judgement: depicted }))))._tag,
          "AssetNotFound"
        );
        strictEqual(
          (yield* Effect.flip(depictions.queue(PartyId.make(9)).pipe(Stream.runCollect)))._tag,
          "PartyNotFound"
        );
      })
    );

    it.effect("lists nothing for a party with no confirmed account", () =>
      Effect.gen(function* () {
        const depictions = yield* Depictions;
        const links = yield* Links;
        const { party, own } = yield* world;
        yield* links.unlink(party, own.id);
        const remaining = yield* Stream.runCollect(depictions.queue(party));
        deepStrictEqual(remaining, []);
      })
    );
  });
});
