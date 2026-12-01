import * as Identifier from "@beep/party-domain/Identifier";
import * as Ids from "@beep/party-domain/Ids";
import { expect, it } from "@effect/vitest";
import { assertNone } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import { constant, flow } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";
import { Account, AccountIdentity, AccountNotFound, Accounts, AccountUnresolved } from "@/core/account";
import { Access, Media, Post, Rendition, Account as SiteAccount } from "@/core/content";
import {
  AuthRequired,
  Cursor,
  Locator,
  MappedItem,
  MapperFailed,
  Page,
  PostLocator,
  RedGifsTarget,
} from "@/core/locator";
import {
  DzenMapper,
  FacebookMapper,
  FanslyMapper,
  InstagramMapper,
  OnlyFansMapper,
  PinterestMapper,
  RedditMapper,
  RedGifsMapper,
  SnapchatMapper,
  ThreadsMapper,
  TikTokMapper,
  VscoMapper,
  XMapper,
  YouTubeMapper,
} from "@/core/mapper";
import { MediaSlot, PostId, Posts, StoredPost } from "@/core/post";
import {
  DzenReader,
  FacebookReader,
  FanslyReader,
  InstagramReader,
  OnlyFansReader,
  PinterestReader,
  RedditReader,
  RedGifsReader,
  SnapchatReader,
  ThreadsReader,
  TikTokReader,
  VscoReader,
  XReader,
  YouTubeReader,
} from "@/core/reader";
import { Limits } from "@/core/runs";
import { Standing } from "@/core/standing";
import { StorageFailed } from "@/core/storage";
import { Surface, SurfaceKey, SurfaceListing } from "@/core/surface";
import { SurfaceRuns } from "@/core/surface.runs";
import type { MapFailure, Platform } from "@/core/locator";

const owner = Ids.AccountId.make("party-acct:owner");

const key = SurfaceKey.make({ account: owner, listing: SurfaceListing.cases.redgifs.make({}) });

const nameless = SurfaceKey.make({
  account: Ids.AccountId.make("party-acct:nameless"),
  listing: SurfaceListing.cases.redgifs.make({}),
});

const stranger = SurfaceKey.make({
  account: Ids.AccountId.make("party-acct:stranger"),
  listing: SurfaceListing.cases.redgifs.make({}),
});

const absorbed = SurfaceKey.make({
  account: Ids.AccountId.make("party-acct:absorbed"),
  listing: SurfaceListing.cases.redgifs.make({}),
});

const sameKey = S.toEquivalence(SurfaceKey);

const isMapperFailed = S.is(MapperFailed);

const post = (id: string) =>
  PostLocator.make(Locator.cases.redgifs.make({ target: RedGifsTarget.cases.post.make({ id }) }));

const idOf = (locator: PostLocator) => (RedGifsTarget.guards.post(locator.target) ? locator.target.id : "");

const page = (ids: ReadonlyArray<string>, next: O.Option<string> = O.none()) =>
  Page.make({
    items: A.map(ids, (id) => MappedItem.make({ source: post(id), videos: 1 })),
    next: O.map(next, Cursor.make),
  });

class Recorded extends Context.Service<Recorded, Ref.Ref<ReadonlyArray<string>>>()(
  "@beep/social-mapper/test/surface.runs.test/Recorded"
) {}

const refusals = HashMap.make(
  ["dbdown", StorageFailed.make({ detail: "database is locked" })],
  ["unkeyed", AccountUnresolved.make({ platform: "redgifs", detail: "no handle" })],
  ["orphan", AccountNotFound.make({ account: Ids.AccountId.make("party-acct:orphan") })]
);

const MemoryPosts = Layer.effect(
  Posts,
  Effect.gen(function* () {
    const recorded = yield* Recorded;
    const surfaces = yield* Ref.make(HashMap.empty<SurfaceKey, Surface>());
    const stored = yield* Ref.make(HashMap.empty<PostLocator, StoredPost>());
    const on = (target: SurfaceKey) =>
      Ref.get(stored).pipe(
        Effect.map(
          flow(
            HashMap.values,
            A.fromIterable,
            A.filter(({ discoveredOn }: StoredPost) => A.some(discoveredOn, (found) => sameKey(found, target))),
            Stream.fromIterable
          )
        ),
        Stream.unwrap
      );
    return {
      surfaces: constant(Effect.succeed([])),
      surface: Effect.fn("MemoryPosts.surface")(function* (target: SurfaceKey) {
        const held = yield* Ref.get(surfaces);
        return HashMap.get(held, target);
      }),
      putSurface: Effect.fn("MemoryPosts.putSurface")(function* (surface: Surface) {
        yield* Ref.update(surfaces, HashMap.set(surface.key, surface));
      }),
      record: Effect.fn("MemoryPosts.record")(function* (target: SurfaceKey, found: Post) {
        const id = idOf(found.source);
        const refused = HashMap.get(refusals, id);
        if (O.isSome(refused)) {
          return yield* refused.value;
        }
        yield* Ref.update(recorded, A.append(id));
        const kept = StoredPost.make({
          id: PostId.make(`post:${id}`),
          source: found.source,
          author: owner,
          discoveredOn: [target],
          observedAt: DateTime.makeUnsafe(0),
          slots: A.map(found.media, ({ kind }, ordinal) => MediaSlot.make({ ordinal, kind })),
        });
        yield* Ref.update(stored, HashMap.set(found.source, kept));
        return kept;
      }),
      post: constant(Effect.succeedNone),
      postsOn: on,
      edges: constant(Stream.empty),
      touching: constant(Effect.succeed([])),
      holding: constant(Effect.succeed([])),
    };
  })
).pipe(Layer.provideMerge(Layer.effect(Recorded, Ref.make<ReadonlyArray<string>>([]))));

const ownerAccount = Account.make({
  id: owner,
  platform: "redgifs",
  identity: AccountIdentity.cases.handle.make({ handle: Identifier.NormalizedHandle.make("example") }),
});

const held = HashMap.make(
  [owner, ownerAccount],
  [absorbed.account, ownerAccount],
  [
    nameless.account,
    Account.make({
      id: nameless.account,
      platform: "redgifs",
      identity: AccountIdentity.cases.native.make({ native: Identifier.IdentifierValue.make("1234") }),
    }),
  ]
);

const HeldAccounts = Layer.succeed(Accounts, {
  observe: Effect.fn("HeldAccounts.observe")(function* (platform: Platform) {
    return yield* AccountUnresolved.make({ platform, detail: "not in this test" });
  }),
  resolve: constant(Effect.fail(AccountUnresolved.make({ platform: "redgifs", detail: "not in this test" }))),
  get: Effect.fn("HeldAccounts.get")(function* (account: Ids.AccountId) {
    const found = HashMap.get(held, account);
    if (O.isNone(found)) {
      return yield* AccountNotFound.make({ account });
    }
    return found.value;
  }),
  recordHandleChange: Effect.fn("HeldAccounts.recordHandleChange")(function* (account: Ids.AccountId) {
    return yield* AccountNotFound.make({ account });
  }),
});

const silent = (platform: Platform) => ({
  posts: () => Stream.empty,
  profile: () => Effect.fail(AuthRequired.make({ platform })),
  connections: () => Stream.empty,
});

const read = (target: RedGifsTarget) =>
  Stream.fromIterable(
    RedGifsTarget.guards.post(target) && target.id !== "gone"
      ? [
          Post.make({
            source: post(target.id),
            author: SiteAccount.cases.handle.make({ handle: "example" }),
            media: [
              Media.cases.video.make({
                access: Access.cases.full.make({
                  renditions: [Rendition.make({ url: new URL(`https://cdn.example/${target.id}.mp4`) })],
                }),
              }),
            ],
          }),
        ]
      : []
  );

const Readers = Layer.mergeAll(
  Layer.succeed(RedGifsReader, { ...silent("redgifs"), posts: read }),
  Layer.succeed(XReader, silent("x")),
  Layer.succeed(YouTubeReader, silent("youtube")),
  Layer.succeed(FacebookReader, silent("facebook")),
  Layer.succeed(FanslyReader, silent("fansly")),
  Layer.succeed(InstagramReader, silent("instagram")),
  Layer.succeed(OnlyFansReader, silent("onlyfans")),
  Layer.succeed(PinterestReader, silent("pinterest")),
  Layer.succeed(SnapchatReader, silent("snapchat")),
  Layer.succeed(ThreadsReader, silent("threads")),
  Layer.succeed(TikTokReader, silent("tiktok")),
  Layer.succeed(VscoReader, silent("vsco")),
  Layer.succeed(RedditReader, silent("reddit")),
  Layer.succeed(DzenReader, silent("dzen"))
);

const runs = (
  listing: (from: O.Option<Cursor>) => Stream.Stream<Page, MapFailure>,
  limits: Limits = Limits.make({ caughtUpAfter: 2 })
) =>
  SurfaceRuns.layer(limits).pipe(
    Layer.provideMerge(MemoryPosts),
    Layer.provide(
      Layer.mergeAll(
        HeldAccounts,
        Readers,
        Layer.succeed(RedGifsMapper, { pages: (_, from) => listing(from) }),
        Layer.succeed(DzenMapper, { pages: () => Stream.empty }),
        Layer.succeed(FacebookMapper, { pages: () => Stream.empty }),
        Layer.succeed(FanslyMapper, { pages: () => Stream.empty }),
        Layer.succeed(InstagramMapper, { pages: () => Stream.empty }),
        Layer.succeed(OnlyFansMapper, { pages: () => Stream.empty }),
        Layer.succeed(PinterestMapper, { pages: () => Stream.empty }),
        Layer.succeed(RedditMapper, { pages: () => Stream.empty }),
        Layer.succeed(SnapchatMapper, { pages: () => Stream.empty }),
        Layer.succeed(ThreadsMapper, { pages: () => Stream.empty }),
        Layer.succeed(TikTokMapper, { pages: () => Stream.empty }),
        Layer.succeed(VscoMapper, { pages: () => Stream.empty }),
        Layer.succeed(XMapper, { pages: () => Stream.empty }),
        Layer.succeed(YouTubeMapper, { pages: () => Stream.empty })
      )
    )
  );

const scenario = <E>(
  name: string,
  layer: Layer.Layer<SurfaceRuns | Posts | Recorded>,
  body: Effect.Effect<void, E, SurfaceRuns | Posts | Recorded>
) =>
  it.layer(layer, { timeout: "10 seconds" })((it) => {
    it.effect(name, () => body);
  });

const finished = (target: SurfaceKey) =>
  SurfaceRuns.use((service) => Stream.runLast(service.watch(target))).pipe(Effect.map(O.getOrThrow));

const kept = (target: SurfaceKey) =>
  Posts.use((posts) => Stream.runCollect(posts.postsOn(target))).pipe(
    Effect.map((stored) =>
      A.sort(
        A.map(stored, ({ source }) => idOf(source)),
        Str.Order
      )
    )
  );

const recorded = Recorded.use(Ref.get);

const failure = (surface: Surface) =>
  Standing.guards.failed(surface.standing) ? O.some(surface.standing.failure) : O.none();

scenario(
  "reads every post of a fresh run into the surface and ends complete",
  runs(() => Stream.make(page(["clipa", "clipb"], O.some("second")), page(["clipc"]))),
  Effect.gen(function* () {
    const service = yield* SurfaceRuns;
    const begun = yield* service.map(key, "fresh");
    const ended = yield* finished(key);
    expect(Standing.guards.mapping(begun.standing)).toBe(true);
    expect(ended.pages).toBe(2);
    expect(Standing.guards.complete(ended.standing) && !ended.standing.caughtUp).toBe(true);
    assertNone(ended.cursor);
    const first = yield* kept(key);
    expect(first).toEqual(["clipa", "clipb", "clipc"]);
    const stored = yield* Posts.use((posts) => posts.surface(key));
    expect(O.map(stored, ({ pages }) => pages)).toEqual(O.some(2));
    const again = yield* service.map(key, "resume");
    expect(again.pages).toBe(0);
    yield* finished(key);
    const reads = yield* recorded;
    expect(reads).toEqual(["clipa", "clipb", "clipc", "clipa", "clipb", "clipc"]);
  })
);

scenario(
  "ends an incremental run at posts the surface holds and reads only the new one",
  Layer.unwrap(
    Effect.map(Ref.make(0), (calls) =>
      runs(() =>
        Stream.unwrap(
          Effect.map(
            Ref.getAndUpdate(calls, (count) => count + 1),
            (count) =>
              count === 0
                ? Stream.make(page(["clipa", "clipb"]), page(["clipc"]))
                : Stream.make(page(["clipn", "clipa", "clipb"]), page(["clipc"]))
          )
        )
      )
    )
  ),
  Effect.gen(function* () {
    const service = yield* SurfaceRuns;
    yield* service.map(key, "incremental");
    yield* finished(key);
    yield* service.map(key, "incremental");
    const ended = yield* finished(key);
    expect(ended.pages).toBe(1);
    expect(Standing.guards.complete(ended.standing) && ended.standing.caughtUp).toBe(true);
    const reads = yield* recorded;
    const held = yield* kept(key);
    expect(reads).toEqual(["clipa", "clipb", "clipc", "clipn"]);
    expect(held).toEqual(["clipa", "clipb", "clipc", "clipn"]);
  })
);

scenario(
  "refuses a second run of a surface and resumes a stopped one past the posts it holds",
  runs(
    O.match({
      onNone: () =>
        Stream.concat(
          Stream.make(page(["clipa"], O.some("second")), Page.make({ ...page(["clipz"]), aside: true })),
          Stream.never
        ),
      onSome: () => Stream.make(page(["clipa", "clipb"])),
    })
  ),
  Effect.gen(function* () {
    const service = yield* SurfaceRuns;
    yield* service.map(key, "fresh");
    const refused = yield* Effect.flip(service.map(key, "fresh"));
    yield* Stream.runHead(Stream.filter(service.watch(key), ({ pages }) => pages === 2));
    const stopped = yield* service.stop(key);
    yield* service.map(key, "resume");
    const ended = yield* finished(key);
    expect(refused._tag).toBe("SurfaceBusy");
    expect(Standing.guards.partial(stopped.standing) && stopped.standing.halt).toBe("stopped");
    expect(stopped.cursor).toEqual(Cursor.makeOption("second"));
    expect(ended.pages).toBe(3);
    expect(Standing.guards.complete(ended.standing)).toBe(true);
    const reads = yield* recorded;
    expect(reads).toEqual(["clipa", "clipz", "clipb"]);
  })
);

scenario(
  "reads a surface run that died with its process as stopped, and stops nothing when no run is live",
  runs(() => Stream.empty),
  Effect.gen(function* () {
    const startedAt = yield* DateTime.now;
    yield* Posts.use((posts) =>
      posts.putSurface(
        Surface.make({ key, standing: Standing.cases.mapping.make({ startedAt }), cursor: Cursor.makeOption("x") })
      )
    );
    const found = yield* SurfaceRuns.use((service) => service.stop(key));
    expect(Standing.guards.partial(found.standing) && found.standing.halt).toBe("stopped");
    const untouched = yield* SurfaceRuns.use((service) => service.get(stranger));
    expect(Standing.guards.unmapped(untouched.standing)).toBe(true);
  })
);

scenario(
  "refuses a surface whose account is not held or has no address",
  runs(() => Stream.empty),
  Effect.gen(function* () {
    const service = yield* SurfaceRuns;
    const unheld = yield* Effect.flip(service.map(stranger, "fresh"));
    const unaddressed = yield* Effect.flip(service.map(nameless, "fresh"));
    expect(unheld._tag).toBe("AccountNotFound");
    expect(unaddressed._tag).toBe("SurfaceUnaddressable");
  })
);

A.forEach(
  [
    ["dbdown", "MapperFailed", "database is locked"],
    ["orphan", "MapperFailed", "account party-acct:orphan is not held"],
  ] as const,
  ([id, tag, detail]) =>
    scenario(
      `stores a run whose post ${id} could not be kept as failed with ${tag}`,
      runs(() => Stream.make(page(["clipa", id]))),
      Effect.gen(function* () {
        const service = yield* SurfaceRuns;
        yield* service.map(key, "fresh");
        const ended = yield* finished(key);
        const failed = failure(ended);
        const held = yield* kept(key);
        expect(O.map(failed, ({ _tag }) => _tag)).toEqual(O.some(tag));
        expect(O.map(failed, (cause) => (isMapperFailed(cause) ? cause.detail : ""))).toEqual(O.some(detail));
        expect(held).toEqual(["clipa"]);
      })
    )
);

scenario(
  "passes over posts that fail the same way every time, lists them and ends complete",
  runs(() => Stream.make(page(["clipa", "unkeyed"]), page(["gone", "clipb"]))),
  Effect.gen(function* () {
    const service = yield* SurfaceRuns;
    yield* service.map(key, "fresh");
    const ended = yield* finished(key);
    expect(Standing.guards.complete(ended.standing)).toBe(true);
    expect(ended.pages).toBe(2);
    expect(A.map(ended.skipped, ({ source, failure: cause }) => [idOf(source), cause._tag])).toEqual([
      ["unkeyed", "AccountUnresolved"],
      ["gone", "Unavailable"],
    ]);
    const held = yield* kept(key);
    expect(held).toEqual(["clipa", "clipb"]);
    const stored = yield* Posts.use((posts) => posts.surface(key));
    expect(O.map(stored, ({ skipped }) => A.length(skipped))).toEqual(O.some(2));
    yield* service.map(key, "fresh");
    const again = yield* finished(key);
    expect(A.length(again.skipped)).toBe(2);
  })
);

scenario(
  "runs and follows a surface named by a folded account under the account that absorbed it",
  runs(() => Stream.make(page(["clipa"]))),
  Effect.gen(function* () {
    const service = yield* SurfaceRuns;
    const begun = yield* service.map(absorbed, "fresh");
    const ended = yield* finished(absorbed);
    expect(begun.key).toEqual(key);
    expect(ended.key).toEqual(key);
    expect(Standing.guards.complete(ended.standing)).toBe(true);
    const held = yield* kept(key);
    expect(held).toEqual(["clipa"]);
  })
);

scenario(
  "gives up on a run that outlives its deadline and keeps the surface partial",
  runs(() => Stream.never, Limits.make({ deadline: Duration.minutes(1) })),
  Effect.gen(function* () {
    const service = yield* SurfaceRuns;
    yield* service.map(key, "fresh");
    yield* TestClock.adjust(Duration.minutes(2));
    const ended = yield* finished(key);
    expect(Standing.guards.partial(ended.standing) && ended.standing.halt).toBe("deadline");
  })
);

scenario(
  "stores a run that died as failed with the rendered cause",
  runs(() => Stream.die("the mapper broke")),
  Effect.gen(function* () {
    const service = yield* SurfaceRuns;
    yield* service.map(key, "fresh");
    const ended = yield* finished(key);
    const failed = failure(ended);
    expect(O.map(failed, ({ _tag }) => _tag)).toEqual(O.some("MapperFailed"));
    expect(O.exists(failed, (cause) => isMapperFailed(cause) && Str.includes("the mapper broke")(cause.detail))).toBe(
      true
    );
  })
);
