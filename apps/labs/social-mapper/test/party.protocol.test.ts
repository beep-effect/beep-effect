import * as Identifier from "@beep/party-domain/Identifier";
import * as Ids from "@beep/party-domain/Ids";
import * as Sha256 from "@beep/schema/Sha256";
import { PartyId } from "@beep/shared-domain/identity/Party";
import { describe, it } from "@effect/vitest";
import { assertSome, assertTrue, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as RpcTest from "effect/rpc/RpcTest";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import { Account, AccountQuery, Accounts } from "@/core/account";
import { AssetOrigin, Assets } from "@/core/asset";
import { Account as Seen } from "@/core/content";
import { ReviewItem, ReviewWindow } from "@/core/depiction";
import { AccountLink, LinkBasis, Links, OutboundLink, SuggestionStanding } from "@/core/link";
import { CollectionLocatorFromUrl } from "@/core/locator";
import { PartyDraft, PartyProfile, ReferenceSet } from "@/core/party";
import { Posts } from "@/core/post";
import { PartyRpcs } from "@/core/protocol";
import { PartyHandlers } from "@/core/protocol.layer";
import { Payload as CreatePayload } from "@/core/rpcs/PartyCreate/PartyCreate.contract";
import { ReferenceSource } from "@/core/rpcs/ReferenceAdd/ReferenceAdd.contract";
import { MapMode } from "@/core/runs";
import { Surface, SurfaceKey, SurfaceListing } from "@/core/surface";
import { SlotDownloads, SlotReport } from "@/core/surface.download";
import { SurfaceBusy, SurfaceRuns } from "@/core/surface.runs";
import { grid, looks, png, readPost, TempStore } from "./store.layer.ts";
import type { ReviewState } from "@/core/depiction";

const RunsStub = Layer.succeed(SurfaceRuns, {
  get: Effect.fn("SurfaceRuns.get")((key: SurfaceKey) => Effect.succeed(Surface.empty(key))),
  map: Effect.fn("SurfaceRuns.map")(function* (key: SurfaceKey, mode: MapMode) {
    return yield* MapMode.is.resume(mode) ? Effect.fail(SurfaceBusy.make({ key })) : Effect.succeed(Surface.empty(key));
  }),
  watch: (key) => Stream.make(Surface.empty(key), Surface.make({ key, pages: 1 })),
  stop: Effect.fn("SurfaceRuns.stop")((key: SurfaceKey) => Effect.succeed(Surface.make({ key, pages: 1 }))),
});

const DownloadsStub = Layer.succeed(SlotDownloads, {
  surface: Effect.fn("SlotDownloads.surface")((_: SurfaceKey) =>
    Effect.succeed(SlotReport.make({ saved: 2, held: 1 }))
  ),
});

const Served = PartyHandlers.pipe(Layer.provideMerge(Layer.mergeAll(TempStore, RunsStub, DownloadsStub)));

const missing = PartyId.make(999);

const unheld = Sha256.Sha256Hex.make("ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb");

const notAPicture = new Uint8Array([0x00, 0x01, 0x02, 0x03]);

const remote = SurfaceKey.make({
  account: Ids.AccountId.make("party-acct:redgifs:1"),
  listing: SurfaceListing.cases.redgifs.make({}),
});

const person = (label: string) => PartyDraft.cases.Person.make({ label });

const added = Effect.fn("test.added")(function* (label: string, salt: number) {
  const client = yield* RpcTest.makeClient(PartyRpcs);
  const profile = yield* client.PartyCreate({ draft: person(label), image: png(salt, looks.flat) });
  return { client, profile, party: PartyProfile.id(profile) };
});

const account = (id: string, handle: string) =>
  Accounts.use((accounts) => accounts.observe("instagram", Seen.cases.id.make({ id, handle: O.some(handle) })));

const failsWith = <A, E extends { readonly _tag: string }, R>(effect: Effect.Effect<A, E, R>, tag: E["_tag"]) =>
  Effect.map(Effect.flip(effect), ({ _tag }) => strictEqual(_tag, tag));

const collected = <A, E, R>(stream: Stream.Stream<A, E, R>) =>
  Effect.map(Stream.runCollect(stream), (chunk) => A.fromIterable(chunk));

const firstOther = ({ references }: PartyProfile) => Effect.fromOption(A.head(references.others));

describe("the party protocol", () => {
  it.layer(Served, { timeout: "10 seconds", buildPerTest: true })((it) => {
    it.effect("adds a party from an uploaded picture, then lists, reads and renames it", () =>
      Effect.gen(function* () {
        const { client, profile, party } = yield* added("Dana", 1);
        strictEqual(profile.party.label, "Dana");
        const listed = yield* client.PartyList({});
        deepStrictEqual(
          A.map(listed, ({ party: held }) => held.label),
          ["Dana"]
        );
        const read = yield* client.PartyGet({ party });
        deepStrictEqual(read, profile);
        const renamed = yield* client.PartyRelabel({ party, label: "Dana R." });
        strictEqual(renamed.party.label, "Dana R.");
        deepStrictEqual(renamed.references, profile.references);
      })
    );

    it.effect("refuses bytes that are no picture and a party that is not held", () =>
      Effect.gen(function* () {
        const client = yield* RpcTest.makeClient(PartyRpcs);
        yield* failsWith(client.PartyCreate({ draft: person("Lee"), image: notAPicture }), "UnsupportedMedia");
        yield* failsWith(client.PartyGet({ party: missing }), "PartyNotFound");
        yield* failsWith(client.PartyRelabel({ party: missing, label: "x" }), "PartyNotFound");
        const listed = yield* client.PartyList({});
        deepStrictEqual(listed, []);
      })
    );

    it.effect("carries the picture as base64 on the wire", () =>
      Effect.gen(function* () {
        const encoded = yield* S.encodeEffect(CreatePayload)(
          CreatePayload.make({ draft: person("Dana"), image: png(1, looks.flat) })
        );
        strictEqual(encoded.image, "iVBORw0KGgoBAQ==");
      })
    );

    it.effect("adds reference images from new bytes and from held assets, promotes and drops them", () =>
      Effect.gen(function* () {
        const { client, profile, party } = yield* added("Dana", 1);
        const first = profile.references.canonical;
        const uploaded = yield* client.ReferenceAdd({
          party,
          source: ReferenceSource.cases.upload.make({ bytes: png(2, looks.flat) }),
        });
        const second = yield* firstOther(uploaded);
        const other = yield* added("Lee", 3);
        const third = other.profile.references.canonical;
        const held = yield* client.ReferenceAdd({ party, source: ReferenceSource.cases.held.make({ asset: third }) });
        deepStrictEqual(ReferenceSet.all(held.references), [first, second, third]);
        const promoted = yield* client.ReferenceCanonical({ party, asset: second });
        strictEqual(promoted.references.canonical, second);
        const dropped = yield* client.ReferenceRemove({ party, asset: first });
        deepStrictEqual(ReferenceSet.all(dropped.references), [second, third]);
      })
    );

    it.effect("keeps each reference failure tagged for the caller", () =>
      Effect.gen(function* () {
        const { client, profile, party } = yield* added("Dana", 1);
        const canonical = profile.references.canonical;
        const held = (asset: Sha256.Sha256Hex) => ReferenceSource.cases.held.make({ asset });
        yield* failsWith(client.ReferenceAdd({ party, source: held(unheld) }), "ReferenceNotHeld");
        yield* failsWith(
          client.ReferenceAdd({ party, source: ReferenceSource.cases.upload.make({ bytes: notAPicture }) }),
          "UnsupportedMedia"
        );
        yield* failsWith(client.ReferenceAdd({ party: missing, source: held(canonical) }), "PartyNotFound");
        yield* failsWith(client.ReferenceCanonical({ party, asset: unheld }), "NotAReference");
        yield* failsWith(client.ReferenceRemove({ party, asset: canonical }), "CanonicalRemoval");
        yield* failsWith(client.ReferenceRemove({ party, asset: unheld }), "NotAReference");
      })
    );

    it.effect("resolves an account by handle and refuses a URL that names none", () =>
      Effect.gen(function* () {
        const client = yield* RpcTest.makeClient(PartyRpcs);
        const handle = Identifier.NormalizedHandle.make("example");
        const resolved = yield* client.AccountResolve({
          query: AccountQuery.cases.handle.make({ platform: "instagram", handle }),
        });
        assertSome(Account.handle(resolved), handle);
        const locator = yield* S.decodeEffect(CollectionLocatorFromUrl)("https://www.youtube.com/user/schafer5");
        yield* failsWith(
          client.AccountResolve({ query: AccountQuery.cases.url.make({ locator }) }),
          "AccountUnresolved"
        );
      })
    );

    it.effect("declares, lists and removes a party's accounts", () =>
      Effect.gen(function* () {
        const { client, party } = yield* added("Dana", 1);
        const own = yield* account("1", "dana");
        const link = yield* client.LinkDeclare({ party, account: own.id });
        assertTrue(AccountLink.confirmed(link));
        const linked = yield* client.PartyAccounts({ party });
        deepStrictEqual(
          A.map(linked, ({ id }) => id),
          [own.id]
        );
        yield* client.LinkRemove({ party, account: own.id });
        const parted = yield* client.PartyAccounts({ party });
        deepStrictEqual(parted, []);
        yield* failsWith(client.LinkRemove({ party, account: own.id }), "LinkNotFound");
        yield* failsWith(client.PartyAccounts({ party: missing }), "PartyNotFound");
      })
    );

    it.effect("keeps a declared account to its party and refuses unknown accounts and parties", () =>
      Effect.gen(function* () {
        const { client, party } = yield* added("Dana", 1);
        const other = yield* added("Lee", 2);
        const own = yield* account("1", "dana");
        yield* client.LinkDeclare({ party, account: own.id });
        yield* failsWith(client.LinkDeclare({ party: other.party, account: own.id }), "AccountClaimed");
        yield* failsWith(
          client.LinkDeclare({ party, account: Ids.AccountId.make("party-acct:instagram:99") }),
          "AccountNotFound"
        );
        yield* failsWith(client.LinkDeclare({ party: missing, account: own.id }), "PartyNotFound");
      })
    );

    it.effect("confirms and dismisses suggestions and refuses one already answered", () =>
      Effect.gen(function* () {
        const { client, party } = yield* added("Dana", 1);
        const kept = yield* account("1", "dana");
        const declined = yield* account("2", "notdana");
        const claimed = yield* account("3", "taken");
        const links = yield* Links;
        const from = OutboundLink.make({ account: kept.id, url: new URL("https://example.com") });
        yield* links.suggest(party, kept.id, from);
        yield* links.suggest(party, declined.id, from);
        yield* links.suggest(party, claimed.id, from);
        const other = yield* added("Lee", 2);
        yield* client.LinkDeclare({ party: other.party, account: claimed.id });
        const confirmed = yield* client.LinkConfirm({ party, account: kept.id });
        assertTrue(AccountLink.confirmed(confirmed));
        const dismissed = yield* client.LinkDismiss({ party, account: declined.id });
        assertTrue(
          LinkBasis.match(dismissed.basis, {
            declared: () => false,
            suggested: ({ standing }) => SuggestionStanding.guards.dismissed(standing),
          })
        );
        yield* failsWith(client.LinkConfirm({ party, account: kept.id }), "LinkSettled");
        yield* failsWith(client.LinkDismiss({ party, account: kept.id }), "LinkSettled");
        yield* failsWith(client.LinkConfirm({ party, account: claimed.id }), "AccountClaimed");
        yield* failsWith(client.LinkConfirm({ party: missing, account: kept.id }), "LinkNotFound");
        yield* failsWith(client.LinkDismiss({ party: missing, account: kept.id }), "LinkNotFound");
      })
    );

    it.effect("lists a party's links with their accounts and the claims a fold displaced", () =>
      Effect.gen(function* () {
        const { client, party } = yield* added("Dana", 1);
        const other = yield* added("Lee", 2);
        const known = yield* account("1", "old");
        const suggested = yield* account("2", "maybe");
        const absorbed = yield* Accounts.use((accounts) =>
          accounts.resolve(
            AccountQuery.cases.handle.make({ platform: "instagram", handle: Identifier.NormalizedHandle.make("new") })
          )
        );
        yield* client.LinkDeclare({ party, account: known.id });
        yield* client.LinkDeclare({ party: other.party, account: absorbed.id });
        const links = yield* Links;
        yield* links.suggest(
          party,
          suggested.id,
          OutboundLink.make({ account: known.id, url: new URL("https://example.com") })
        );
        const listed = yield* client.PartyLinks({ party });
        deepStrictEqual(
          A.map(listed, ({ account: held, link }) => [
            held.id,
            AccountLink.confirmed(link),
            AccountLink.proposed(link),
          ]),
          [
            [known.id, true, false],
            [suggested.id, false, true],
          ]
        );
        yield* failsWith(client.PartyLinks({ party: missing }), "PartyNotFound");
        const before = yield* client.LinkDisplaced({ account: known.id });
        deepStrictEqual(before, []);
        yield* account("1", "new");
        const displaced = yield* client.LinkDisplaced({ account: known.id });
        deepStrictEqual(
          A.map(displaced, ({ absorbed: was, party: holder }) => [holder, was]),
          [[other.party, absorbed.id]]
        );
      })
    );

    it.effect("lists an account's surfaces and streams the posts stored on one", () =>
      Effect.gen(function* () {
        const client = yield* RpcTest.makeClient(PartyRpcs);
        const own = yield* account("1", "dana");
        const key = SurfaceKey.make({ account: own.id, listing: grid("posts") });
        const posts = yield* Posts;
        yield* posts.putSurface(Surface.make({ key, pages: 2 }));
        yield* posts.record(
          key,
          readPost({
            source: "https://www.instagram.com/p/CxYz_12-aa",
            author: { by: "id", id: "1", handle: "dana" },
            media: [{ kind: "image" }],
          })
        );
        const surfaces = yield* client.AccountSurfaces({ account: own.id });
        deepStrictEqual(
          A.map(surfaces, ({ pages }) => pages),
          [2]
        );
        const streamed = yield* collected(client.SurfacePosts({ key }));
        deepStrictEqual(
          A.map(streamed, ({ author }) => author),
          [own.id]
        );
        const none = yield* client.AccountSurfaces({ account: Ids.AccountId.make("party-acct:instagram:99") });
        deepStrictEqual(none, []);
      })
    );

    it.effect("starts, follows and stops a run over a surface and saves its pending slots", () =>
      Effect.gen(function* () {
        const client = yield* RpcTest.makeClient(PartyRpcs);
        const started = yield* client.SurfaceMapRun({ key: remote, mode: "incremental" });
        deepStrictEqual(started, Surface.empty(remote));
        yield* failsWith(client.SurfaceMapRun({ key: remote, mode: "resume" }), "SurfaceBusy");
        const followed = yield* collected(client.SurfaceMapWatch({ key: remote }));
        deepStrictEqual(
          A.map(followed, ({ pages }) => pages),
          [0, 1]
        );
        const stopped = yield* client.SurfaceMapStop({ key: remote });
        strictEqual(stopped.pages, 1);
        const report = yield* client.SurfaceDownload({ key: remote });
        deepStrictEqual([report.saved, report.held, report.failures], [2, 1, []]);
      })
    );

    it.effect("judges, reviews and clears a tagged picture as the operator", () =>
      Effect.gen(function* () {
        const { client, party } = yield* added("Dana", 1);
        const own = yield* account("1", "dana");
        yield* client.LinkDeclare({ party, account: own.id });
        const tagged = SurfaceKey.make({ account: own.id, listing: grid("tagged") });
        const post = yield* Posts.use((posts) =>
          posts.record(
            tagged,
            readPost({
              source: "https://www.instagram.com/p/CxYz_12-bb",
              author: { by: "id", id: "2", handle: "poster" },
              media: [{ kind: "image", tags: [{ account: { by: "id", id: "1", handle: "dana" } }] }],
              publishedAt: 1_000,
            })
          )
        );
        const saved = yield* Assets.use((assets) =>
          assets.ingest(png(9, looks.flat), AssetOrigin.cases.slot.make({ post: post.id, ordinal: 0 }))
        );
        const asset = saved.asset.id;
        const review = (state: ReviewState) =>
          client.ReviewQueue({ party, window: ReviewWindow.make({ state, offset: 0, limit: 48 }) });
        const before = yield* review("unjudged");
        deepStrictEqual(
          A.map(before.items, (item) => [item.asset, ReviewItem.lead(item).hint, O.isNone(item.judgement)]),
          [[asset, "taggedHere", true]]
        );
        yield* client.DepictionJudge({ party, asset, verdict: "depicted" });
        const after = yield* review("depicted");
        deepStrictEqual(
          A.map(
            A.flatMap(after.items, ({ judgement }) => A.fromOption(judgement)),
            ({ verdict, producer }) => [verdict, producer.by]
          ),
          [["depicted", "human"]]
        );
        const counted = yield* client.ReviewCounts({ party });
        deepStrictEqual([counted.unjudged, counted.depicted, counted.absent], [0, 1, 0]);
        yield* client.DepictionClear({ party, asset });
        const cleared = yield* review("unjudged");
        deepStrictEqual(
          A.map(cleared.items, ({ judgement }) => O.isNone(judgement)),
          [true]
        );
      })
    );

    it.effect("refuses a verdict on an unknown party or asset and a review of an unknown party", () =>
      Effect.gen(function* () {
        const { client, party, profile } = yield* added("Dana", 1);
        const canonical = profile.references.canonical;
        yield* failsWith(client.DepictionJudge({ party, asset: unheld, verdict: "absent" }), "AssetNotFound");
        yield* failsWith(
          client.DepictionJudge({ party: missing, asset: canonical, verdict: "absent" }),
          "PartyNotFound"
        );
        yield* failsWith(
          client.ReviewQueue({ party: missing, window: ReviewWindow.make({ state: "absent", offset: 0, limit: 1 }) }),
          "PartyNotFound"
        );
        yield* failsWith(client.ReviewCounts({ party: missing }), "PartyNotFound");
      })
    );

    it.effect("groups a party's near-duplicate references under the best copy", () =>
      Effect.gen(function* () {
        const { client, party } = yield* added("Dana", 1);
        const larger = yield* client.ReferenceAdd({
          party,
          source: ReferenceSource.cases.upload.make({ bytes: png(2, looks.near) }),
        });
        const lead = yield* firstOther(larger);
        const groups = yield* client.NearGroups({ party });
        deepStrictEqual(
          A.map(groups, (group) => [group.lead.asset.id, A.length(group.members), group.lead.uses]),
          [[lead, 1, []]]
        );
        yield* failsWith(client.NearGroups({ party: missing }), "PartyNotFound");
      })
    );
  });
});
