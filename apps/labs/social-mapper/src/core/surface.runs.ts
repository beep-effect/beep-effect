/**
 * Runs that read the listing of one account into its surface: the crawl state
 * stays on the surface and every post found is read and stored.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as HashSet from "effect/HashSet";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import { Accounts, AccountUnresolved } from "./account.ts";
import { reread } from "./fetch.ts";
import { Standing } from "./inventory.ts";
import { MapperFailed, Unavailable } from "./locator.ts";
import { pages } from "./mapper.ts";
import { Posts } from "./post.ts";
import { Limits, ledger } from "./runs.ts";
import { SkippedPost, Surface, SurfaceKey } from "./surface.ts";
import type * as DateTime from "effect/DateTime";
import type { AccountNotFound } from "./account.ts";
import type { MapFailure, Page, Platform, PostLocator } from "./locator.ts";
import type { Mappers } from "./mapper.ts";
import type { Readers } from "./reader.ts";
import type { MapMode } from "./runs.ts";
import type { StorageFailed } from "./storage.ts";

const $I = $SocialMapperId.create("core/surface.runs");

/**
 * **Example** (Wait for a surface run that is in the way)
 *
 * ```ts import.meta.vitest name="Wait for a surface run that is in the way"
 * import { SurfaceBusy } from "@/core/surface.runs"
 * import { SurfaceKey, SurfaceListing } from "@/core/surface"
 * import * as Ids from "@beep/party-domain/Ids"
 * import * as Effect from "effect/Effect"
 *
 * const key = SurfaceKey.make({
 *   account: Ids.AccountId.make("party-acct:1"),
 *   listing: SurfaceListing.cases.redgifs.make({}),
 * })
 * const outcome = Effect.fail(SurfaceBusy.make({ key })).pipe(
 *   Effect.catchTag("SurfaceBusy", ({ key }) => Effect.succeed(key.listing.platform))
 * )
 * Effect.runSync(outcome) // => "redgifs"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class SurfaceBusy extends S.TaggedError<SurfaceBusy, { readonly brand: unique symbol }>($I`SurfaceBusy`)(
  "SurfaceBusy",
  { key: SurfaceKey },
  $I.annoteError<SurfaceBusy>("SurfaceBusy", { description: "A run is already reading this surface." })
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace SurfaceBusy {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly _tag: "SurfaceBusy";
    readonly key: SurfaceKey.Encoded;
  }
}

/**
 * **Details**
 *
 * A listing is addressed from the account's current handle, or its native id
 * on the sites that take one. An account the lab holds by neither for this
 * listing, such as an Instagram account known only by id, has no address yet.
 *
 * **Example** (Report a surface no address can be built for)
 *
 * ```ts import.meta.vitest name="Report a surface no address can be built for"
 * import { SurfaceUnaddressable } from "@/core/surface.runs"
 * import { SurfaceKey, SurfaceListing } from "@/core/surface"
 * import * as Ids from "@beep/party-domain/Ids"
 *
 * const key = SurfaceKey.make({
 *   account: Ids.AccountId.make("party-acct:1"),
 *   listing: SurfaceListing.cases.redgifs.make({}),
 * })
 * SurfaceUnaddressable.make({ key })._tag // => "SurfaceUnaddressable"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class SurfaceUnaddressable extends S.TaggedError<SurfaceUnaddressable, { readonly brand: unique symbol }>(
  $I`SurfaceUnaddressable`
)(
  "SurfaceUnaddressable",
  { key: SurfaceKey },
  $I.annoteError<SurfaceUnaddressable>("SurfaceUnaddressable", {
    description: "The account of the surface holds no handle or id its listing address can be built from.",
  })
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace SurfaceUnaddressable {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly _tag: "SurfaceUnaddressable";
    readonly key: SurfaceKey.Encoded;
  }
}

const sameKey = S.toEquivalence(SurfaceKey);

const begin = (surface: Surface, startedAt: DateTime.Utc, resumed: boolean): Surface =>
  Surface.make({
    key: surface.key,
    standing: Standing.cases.mapping.make({ startedAt, resumed }),
    cursor: resumed ? surface.cursor : O.none(),
    pages: resumed ? surface.pages : 0,
    skipped: resumed ? surface.skipped : [],
  });

const settle = (surface: Surface, standing: Standing): Surface =>
  Surface.make({
    key: surface.key,
    standing,
    cursor: Standing.guards.complete(standing) ? O.none() : surface.cursor,
    pages: surface.pages,
    skipped: surface.skipped,
  });

const absorb = (surface: Surface, page: Page, skipped: ReadonlyArray<SkippedPost>): Surface =>
  Surface.make({
    key: surface.key,
    standing: surface.standing,
    cursor: page.aside ? surface.cursor : page.next,
    pages: surface.pages + 1,
    skipped: A.appendAll(surface.skipped, skipped),
  });

type StepFailure = MapFailure | StorageFailed | AccountNotFound | AccountUnresolved;

const isUnavailable = S.is(Unavailable);

const isUnresolved = S.is(AccountUnresolved);

const passable = (failure: StepFailure): failure is Unavailable | AccountUnresolved =>
  isUnresolved(failure) || (isUnavailable(failure) && failure.reason !== "challenged");

const classify = (platform: Platform): ((error: StepFailure) => MapFailure) =>
  Match.type<StepFailure>().pipe(
    Match.tags({
      StorageFailed: ({ detail }) => MapperFailed.make({ platform, detail }),
      AccountUnresolved: ({ detail }) => MapperFailed.make({ platform, detail }),
      AccountNotFound: ({ account }) => MapperFailed.make({ platform, detail: `account ${account} is not held` }),
    }),
    Match.orElse((failure): MapFailure => failure)
  );

/**
 * The runs that read the listings of accounts into their surfaces.
 *
 * **Details**
 *
 * The run API is the library's, keyed by {@link SurfaceKey}: `map` starts a
 * run and returns the surface as it begins, `watch` follows it and `stop`
 * ends it. The address of the listing is built from the account as the lab
 * holds it when the run starts, so a renamed account is read under its new
 * handle. Each item a page lists is read through its platform's reader and
 * recorded with {@link Posts}; an incremental or resumed run skips the posts
 * the surface already held when it began. A post that is gone, private, or
 * names an account the lab cannot key is passed over and listed in the
 * surface's `skipped`, so it cannot hold a run back for good; any other
 * failure ends the run. A run's standing, cursor, page count and skipped
 * posts are stored on the surface after every page. A key naming an account
 * that was folded into another one acts on the account that absorbed it.
 *
 * **Gotchas**
 *
 * These runs keep their own locks: a surface run and a library run of the
 * same platform do not wait for each other.
 *
 * **Example** (Map the posts grid of an account)
 *
 * ```ts import.meta.vitest name="Map the posts grid of an account"
 * import { InstagramListing, SurfaceKey, SurfaceListing } from "@/core/surface"
 * import { SurfaceRuns } from "@/core/surface.runs"
 * import * as Ids from "@beep/party-domain/Ids"
 * import * as Effect from "effect/Effect"
 * import * as Stream from "effect/Stream"
 *
 * const key = SurfaceKey.make({
 *   account: Ids.AccountId.make("party-acct:1"),
 *   listing: SurfaceListing.cases.instagram.make({ listing: InstagramListing.cases.grid.make({ tab: "posts" }) }),
 * })
 * const mapped = Effect.gen(function* () {
 *   const runs = yield* SurfaceRuns
 *   yield* runs.map(key, "fresh")
 *   return yield* Stream.runLast(runs.watch(key))
 * })
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class SurfaceRuns extends Context.Service<
  SurfaceRuns,
  {
    readonly get: (key: SurfaceKey) => Effect.Effect<Surface, StorageFailed>;
    readonly map: (
      key: SurfaceKey,
      mode: MapMode
    ) => Effect.Effect<Surface, SurfaceBusy | SurfaceUnaddressable | AccountNotFound | StorageFailed>;
    readonly watch: (key: SurfaceKey) => Stream.Stream<Surface, StorageFailed>;
    readonly stop: (key: SurfaceKey) => Effect.Effect<Surface, StorageFailed>;
  }
>()($I`SurfaceRuns`) {
  static readonly layer = (
    limits: Limits = Limits.make({})
  ): Layer.Layer<SurfaceRuns, never, Posts | Accounts | Mappers | Readers> =>
    Layer.effect(
      SurfaceRuns,
      Effect.gen(function* () {
        const posts = yield* Posts;
        const accounts = yield* Accounts;
        const mappers = yield* Effect.context<Mappers>();
        const readers = yield* Effect.context<Readers>();
        const runs = yield* ledger(
          {
            name: "SurfaceRuns",
            same: sameKey,
            keyOf: ({ key }: Surface) => key,
            platform: ({ listing }: SurfaceKey) => listing.platform,
            empty: Surface.empty,
            standing: ({ standing }) => standing,
            cursor: ({ cursor }) => cursor,
            begin,
            settle,
            fold: absorb,
            fetch: posts.surface,
            put: posts.putSurface,
            known: ({ key }) =>
              Stream.runFold(posts.postsOn(key), HashSet.empty<PostLocator>, (held, { source }) =>
                HashSet.add(held, source)
              ),
            prepare: (key, page, skip) =>
              Effect.forEach(
                A.filter(page.items, ({ source }) => !HashSet.has(skip, source)),
                ({ source }) =>
                  reread(source).pipe(
                    Effect.flatMap((post) => posts.record(key, post)),
                    Effect.as(O.none<SkippedPost>()),
                    Effect.catchIf(passable, (failure) =>
                      Effect.logWarning("passed over a post that cannot be kept", failure).pipe(
                        Effect.as(SkippedPost.makeOption({ source, failure }))
                      )
                    )
                  ),
                { concurrency: 1 }
              ).pipe(Effect.map(A.getSomes), Effect.provide(readers)),
            classify: (key, error: StepFailure) => classify(key.listing.platform)(error),
            busy: (key) => SurfaceBusy.make({ key }),
          },
          limits
        );

        const canonical = (key: SurfaceKey) =>
          accounts.get(key.account).pipe(
            Effect.map(({ id }) => SurfaceKey.make({ account: id, listing: key.listing })),
            Effect.catchTag("AccountNotFound", () => Effect.succeed(key))
          );

        return {
          get: Effect.fn("SurfaceRuns.get")(function* (asked: SurfaceKey) {
            const key = yield* canonical(asked);
            return yield* runs.get(key);
          }),
          map: Effect.fn("SurfaceRuns.map")(function* (asked: SurfaceKey, mode: MapMode) {
            const account = yield* accounts.get(asked.account);
            const key = SurfaceKey.make({ account: account.id, listing: asked.listing });
            const locator = yield* Effect.mapError(
              Effect.fromOption(Surface.address(Surface.empty(key), account)),
              () => SurfaceUnaddressable.make({ key })
            );
            return yield* runs.map(key, mode, (from) => Stream.provideContext(pages(locator, from), mappers));
          }),
          watch: (key: SurfaceKey) => Stream.unwrap(Effect.map(canonical(key), runs.watch)),
          stop: Effect.fn("SurfaceRuns.stop")(function* (asked: SurfaceKey) {
            const key = yield* canonical(asked);
            return yield* runs.stop(key);
          }),
        };
      })
    );
}
