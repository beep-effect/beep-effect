import * as Ids from "@beep/party-domain/Ids";
import * as Sha256 from "@beep/schema/Sha256";
import { PartyId } from "@beep/shared-domain/identity/Party";
import { describe, it } from "@effect/vitest";
import { assertSome, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as ByteSize from "effect/ByteSize";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as HashMap from "effect/HashMap";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { AccountNotFound, Accounts } from "@/core/account";
import { Asset, AssetNotFound, AssetOrigin, Assets, Dimensions, ImageAsset, NearGroup } from "@/core/asset";
import { Account as Seen } from "@/core/content";
import { Depiction, Depictions, Judgement, Producer } from "@/core/depiction";
import { DuplicateGroup, Duplicates, HeldCopy } from "@/core/duplicate";
import { DuplicatesLayer } from "@/core/duplicate.layer";
import { Links } from "@/core/link";
import { Parties, PartyDraft, PartyProfile } from "@/core/party";
import { Posts, StoredPost } from "@/core/post";
import { SurfaceKey } from "@/core/surface";
import { grid, looks, png, readPost, TempStore } from "./store.layer.ts";

const dana = { by: "id", id: "1", handle: "dana" } as const;

const depicted = Judgement.make({
  verdict: "depicted",
  producer: Producer.cases.human.make({ at: DateTime.makeUnsafe(0) }),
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
  const mine = SurfaceKey.make({ account: own.id, listing: grid("posts") });
  const tagged = SurfaceKey.make({ account: own.id, listing: grid("tagged") });
  const ownPost = yield* posts.record(
    mine,
    readPost({
      source: "https://www.instagram.com/p/CxYz_12-aa",
      author: dana,
      media: [{ kind: "image" }],
      publishedAt: 1_000,
    })
  );
  const repost = yield* posts.record(
    tagged,
    readPost({
      source: "https://www.instagram.com/p/CxYz_12-bb",
      author: { by: "id", id: "2", handle: "poster" },
      media: [{ kind: "image", tags: [{ account: dana }] }, { kind: "image" }],
      publishedAt: 5_000,
    })
  );
  const copy = png(2, looks.flat);
  const shared = yield* assets.ingest(copy, AssetOrigin.cases.slot.make({ post: ownPost.id, ordinal: 0 }));
  yield* assets.ingest(copy, AssetOrigin.cases.slot.make({ post: repost.id, ordinal: 0 }));
  const larger = yield* assets.ingest(png(3, looks.near), AssetOrigin.cases.slot.make({ post: repost.id, ordinal: 1 }));
  return { party, reference: reference.asset.id, shared: shared.asset.id, larger: larger.asset.id, ownPost, repost };
});

describe("Duplicates.groups", () => {
  it.layer(TempStore, { timeout: "10 seconds", buildPerTest: true })((it) => {
    it.effect("fills each copy with the posts that hold it and the party's verdict", () =>
      Effect.gen(function* () {
        const duplicates = yield* Duplicates;
        const depictions = yield* Depictions;
        const { party, reference, shared, larger, ownPost, repost } = yield* world;
        yield* depictions.judge(Depiction.make({ party, asset: larger, judgement: depicted }));
        const groups = yield* duplicates.groups(party);
        strictEqual(A.length(groups), 1);
        const [group] = groups;
        assertSome(O.fromNullishOr(group?.lead.asset.id), larger);
        const copies = A.flatMap(groups, DuplicateGroup.copies);
        deepStrictEqual(
          A.sort(
            A.map(copies, ({ asset }) => asset.id),
            Order.String
          ),
          A.sort([reference, shared, larger], Order.String)
        );
        const byFile = HashMap.fromIterable(A.map(copies, (held) => [held.asset.id, held] as const));
        assertSome(
          O.map(HashMap.get(byFile, shared), ({ uses }) => A.map(uses, ({ post, slot }) => [post, slot])),
          [
            [repost.id, 0],
            [ownPost.id, 0],
          ]
        );
        assertSome(O.map(HashMap.get(byFile, shared), HeldCopy.posts), 2);
        assertSome(
          O.map(HashMap.get(byFile, reference), ({ uses }) => uses),
          []
        );
        assertSome(
          O.flatMap(HashMap.get(byFile, larger), ({ judgement }) => O.map(judgement, ({ verdict }) => verdict)),
          "depicted"
        );
        assertSome(
          O.map(O.flatMap(O.fromNullishOr(group), DuplicateGroup.agreed), ({ verdict, assets }) => [
            verdict,
            A.sort(assets, Order.String),
          ]),
          ["depicted", A.sort([reference, shared], Order.String)]
        );
      })
    );

    it.effect("refuses a party it does not hold", () =>
      Effect.gen(function* () {
        const duplicates = yield* Duplicates;
        const refused = yield* Effect.flip(duplicates.groups(PartyId.make(9)));
        strictEqual(refused._tag, "PartyNotFound");
      })
    );
  });
});

const lead = Sha256.Sha256Hex.make(Str.repeat(64)("a"));

const member = Sha256.Sha256Hex.make(Str.repeat(64)("b"));

const picture = (id: Sha256.Sha256Hex): Asset =>
  ImageAsset.make({
    id,
    bytes: ByteSize.bytes(100),
    mediaType: "image/jpeg",
    dimensions: Dimensions.make({ width: 10, height: 10 }),
    savedAt: DateTime.makeUnsafe(0),
  });

const clip = O.getOrThrow(
  S.decodeOption(Asset)({ kind: "video", id: lead, bytes: 100, mediaType: "video/mp4", savedAt: 0 })
);

const held = O.getOrThrow(
  S.decodeOption(StoredPost)({
    id: "post:1",
    source: "https://www.instagram.com/p/CxYz_12-aa",
    author: "party-acct:instagram:9",
    observedAt: 0,
    slots: [{ ordinal: 0, kind: "image", asset: member }],
  })
);

const stubbed = (describe: (asset: Sha256.Sha256Hex) => Effect.Effect<Asset, AssetNotFound>) =>
  DuplicatesLayer.pipe(
    Layer.provide(
      Layer.mergeAll(
        Layer.mock(Assets, {
          nearGroups: () => Effect.succeed([NearGroup.make({ lead, members: [member] })]),
          describe,
        }),
        Layer.mock(Posts, { holding: (asset) => Effect.succeed(asset === member ? [held] : []) }),
        Layer.mock(Accounts, { get: (account) => Effect.fail(AccountNotFound.make({ account })) }),
        Layer.mock(Depictions, { judgements: () => Effect.succeed(HashMap.empty()) })
      )
    )
  );

const refusal = Duplicates.use((duplicates) => duplicates.groups(PartyId.make(1))).pipe(
  Effect.flip,
  Effect.map(({ _tag, ...detail }) => [_tag, "detail" in detail ? detail.detail : ""])
);

describe("Duplicates.groups over a broken store", () => {
  it.layer(
    stubbed((asset) => Effect.fail(AssetNotFound.make({ asset }))),
    { timeout: "10 seconds" }
  )((it) => {
    it.effect("reports a grouped asset that is not on file", () =>
      Effect.gen(function* () {
        const reported = yield* refusal;
        deepStrictEqual(reported, ["StorageFailed", `The grouped asset ${lead} is not on file.`]);
      })
    );
  });

  it.layer(
    stubbed(() => Effect.succeed(clip)),
    { timeout: "10 seconds" }
  )((it) => {
    it.effect("reports a grouped asset that is not a still image", () =>
      Effect.gen(function* () {
        const reported = yield* refusal;
        deepStrictEqual(reported, ["StorageFailed", `The grouped asset ${lead} is not a still image.`]);
      })
    );
  });

  it.layer(
    stubbed((asset) => Effect.succeed(picture(asset))),
    { timeout: "10 seconds" }
  )((it) => {
    it.effect("reports the author of a holding post that is not on file", () =>
      Effect.gen(function* () {
        const reported = yield* refusal;
        deepStrictEqual(reported, [
          "StorageFailed",
          `The author ${Ids.AccountId.make("party-acct:instagram:9")} of a stored post is not on file.`,
        ]);
      })
    );
  });
});
