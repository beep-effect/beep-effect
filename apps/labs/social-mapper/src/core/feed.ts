/**
 * Maps a site by watching what its own pages fetch in a signed-in browser.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import { Fn } from "@beep/schema/Fn";
import { LiteralKit } from "@beep/schema/LiteralKit";
import * as O from "@beep/utils/Option";
import * as A from "effect/Array";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import { constVoid, dual, flow } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as Match from "effect/Match";
import * as Num from "effect/Number";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import { ConnectionsHidden, Post } from "./content.ts";
import { AuthRequired, MappedItem, MapperFailed, Page, RateLimited, Unavailable } from "./locator.ts";
import { Sessions } from "./session.ts";
import type { BrowserFailed, Exchange } from "./browser.ts";
import type { Profile } from "./content.ts";
import type { MapFailure, Platform } from "./locator.ts";
import type { SiteMapper } from "./mapper.ts";
import type { SiteReader } from "./reader.ts";
import type { Session } from "./session.ts";

const $I = $SocialMapperId.create("core/feed");

const FeedPart = LiteralKit(["owner", "timeline", "aside", "post"]).pipe(
  $I.annoteSchema("FeedPart", { description: "What one answer of a site contributes to a mapping run." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type FeedPart = typeof FeedPart.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace FeedPart {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = typeof FeedPart.Encoded;
}

/**
 * **Details**
 *
 * `more` is what the site says about the listing after this page. A site
 * that says nothing leaves it `true`, and the run then ends only by its
 * limits.
 *
 * **Example** (Mark the last page of a listing)
 *
 * ```ts import.meta.vitest name="Mark the last page of a listing"
 * import { FeedPage } from "@/core/feed"
 *
 * FeedPage.make({ more: false }).posts // => []
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class FeedPage extends S.Opaque<
  FeedPage,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({
    posts: S.Array(Post).pipe(
      S.annotateKey({ description: "Posts the answer carried, in the site's order." }),
      S.withDecodingDefaultTypeKey(Effect.succeed([])),
      S.withConstructorDefault(Effect.succeed([]))
    ),
    more: S.Boolean.pipe(
      S.annotateKey({ description: "Whether the site reports further pages after this one." }),
      S.withDecodingDefaultTypeKey(Effect.succeed(true)),
      S.withConstructorDefault(Effect.succeed(true))
    ),
  }).pipe($I.annoteSchema("FeedPage", { description: "The posts one answer of a site carried." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace FeedPage {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly more?: boolean;
    readonly posts?: ReadonlyArray<Post.Encoded>;
  }
}

/**
 * **Details**
 *
 * `origin` is where the site is browsed, when that is not the site itself,
 * and `media` lists hosts trusted to serve files besides the site's own.
 * Both exist so a rule can be pointed at a stand-in; a post's identity is
 * always its address on the real site.
 *
 * **Example** (Slow the scrolling down)
 *
 * ```ts import.meta.vitest name="Slow the scrolling down"
 * import { Options } from "@/core/feed"
 * import * as Duration from "effect/Duration"
 *
 * Options.make({ moved: Duration.seconds(3) }).entry // => "/"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Options extends S.Opaque<
  Options,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({
    origin: S.URLFromString.pipe(
      S.annotateKey({ description: "Where the site is browsed, when not at its own address." }),
      S.OptionFromOptionalKey,
      S.withConstructorDefault(Effect.succeedNone)
    ),
    entry: S.String.pipe(
      S.annotateKey({ description: "Path, under the origin, that a sign-in window opens at." }),
      S.withDecodingDefaultTypeKey(Effect.succeed("/")),
      S.withConstructorDefault(Effect.succeed("/"))
    ),
    media: S.Array(S.NonEmptyString).pipe(
      S.annotateKey({ description: "Hosts trusted to serve files besides the site's own." }),
      S.withDecodingDefaultTypeKey(Effect.succeed([])),
      S.withConstructorDefault(Effect.succeed([]))
    ),
    moved: S.DurationFromMillis.pipe(
      S.annotateKey({ description: "Pause after a scroll that moved the page." }),
      S.withDecodingDefaultTypeKey(Effect.succeed(Duration.millis(1500))),
      S.withConstructorDefault(Effect.succeed(Duration.millis(1500)))
    ),
    quiet: S.DurationFromMillis.pipe(
      S.annotateKey({ description: "How long a page may fetch nothing that matters before the run is given up." }),
      S.withDecodingDefaultTypeKey(Effect.succeed(Duration.seconds(45))),
      S.withConstructorDefault(Effect.succeed(Duration.seconds(45)))
    ),
    still: S.DurationFromMillis.pipe(
      S.annotateKey({ description: "Pause after a scroll that left the page where it was." }),
      S.withDecodingDefaultTypeKey(Effect.succeed(Duration.seconds(4))),
      S.withConstructorDefault(Effect.succeed(Duration.seconds(4)))
    ),
  }).pipe($I.annoteSchema("Options", { description: "Where and how fast a site is browsed." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Options {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly entry?: string;
    readonly media?: ReadonlyArray<string>;
    readonly moved?: number;
    readonly origin?: string;
    readonly quiet?: number;
    readonly still?: number;
  }
}

const scripted = Str.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g);

const assigned = Str.match(/^\s*[\w$.]+\s*=\s*([\s\S]+?);?\s*$/);

const parsed = S.decodeUnknownOption(S.fromJsonString(S.Unknown));

const quoted = /("(?:[^"\\]|\\.)*")/;

const unset = Str.replaceAll(/\bundefined\b/g, "null");

const nulled = (text: string) =>
  A.join(
    A.map(Str.split(quoted)(text), (piece, at) => (at % 2 === 0 ? unset(piece) : piece)),
    ""
  );

const literal = (text: string) => O.orElse(parsed(text), () => parsed(nulled(text)));

const captured = (match: O.Option<RegExpMatchArray>) => O.flatMap(match, A.get(1));

/**
 * Every JSON value a body holds: the body itself, or what a page embeds.
 *
 * **Details**
 *
 * A page hands its first screen of data to its own scripts inside the HTML,
 * as a script element that is JSON or one that assigns JSON to a name. Both
 * forms are read; a script that is neither is passed over. A site that prints
 * the value as a script literal leaves `undefined` where JSON has `null`
 * (VSCO does), and that is read as `null`.
 *
 * **Example** (Read the data a page embeds)
 *
 * ```ts import.meta.vitest name="Read the data a page embeds"
 * import { trees } from "@/core/feed"
 *
 * const page = '<script type="application/json">{"a":1}</script><script>window.s = {"b":2}</script>'
 * trees(page) // => [{ a: 1 }, { b: 2 }]
 * ```
 *
 * **Example** (Read a script literal that leaves a value undefined)
 *
 * ```ts import.meta.vitest name="Read a script literal that leaves a value undefined"
 * import { trees } from "@/core/feed"
 *
 * const page = '<script>window.s = {"unused":undefined,"caption":"[undefined]"}</script>'
 * trees(page) // => [{ unused: null, caption: "[undefined]" }]
 * ```
 *
 * @category getters
 * @since 0.0.0
 */
export const trees = (body: unknown): ReadonlyArray<unknown> =>
  P.isString(body)
    ? A.getSomes(
        A.map(A.fromIterable(scripted(body)), (found) =>
          O.flatMap(A.get(found, 1), (text) =>
            O.orElse(literal(text), () => O.flatMap(captured(assigned(text)), literal))
          )
        )
      )
    : A.of(body);

/**
 * Every value kept under one key, anywhere in a JSON value.
 *
 * **Example** (Find a key at any depth)
 *
 * ```ts import.meta.vitest name="Find a key at any depth"
 * import { within } from "@/core/feed"
 *
 * within("user")({ data: [{ user: 1 }, { nested: { user: 2 } }] }) // => [1, 2]
 * ```
 *
 * @category getters
 * @since 0.0.0
 */
export const within =
  (key: string) =>
  (value: unknown): ReadonlyArray<unknown> =>
    A.isArray(value)
      ? A.flatMap(value, within(key))
      : P.isReadonlyObject(value)
        ? A.appendAll(O.toArray(R.get(value, key)), A.flatMap(R.values(value), within(key)))
        : A.empty();

/**
 * Every object inside a JSON value, the value itself included.
 *
 * **Example** (List the objects of a value)
 *
 * ```ts import.meta.vitest name="List the objects of a value"
 * import { nodes } from "@/core/feed"
 *
 * nodes({ a: [{ b: 1 }] }) // => [{ a: [{ b: 1 }] }, { b: 1 }]
 * ```
 *
 * @category getters
 * @since 0.0.0
 */
export const nodes = (value: unknown): ReadonlyArray<unknown> =>
  A.isArray(value)
    ? A.flatMap(value, nodes)
    : P.isReadonlyObject(value)
      ? A.prepend(A.flatMap(R.values(value), nodes), value)
      : A.empty();

const Pixels = S.Int.check(S.isGreaterThan(0)).pipe(
  $I.annoteSchema("Pixels", { description: "A positive length in pixels." })
);

const WireSize = S.Struct({
  width: S.Option(S.Finite).pipe(S.annotateKey({ description: "Width the site printed, when it printed one." })),
  height: S.Option(S.Finite).pipe(S.annotateKey({ description: "Height the site printed, when it printed one." })),
}).pipe($I.annoteSchema("WireSize", { description: "The width and height a site printed on a wire object." }));

type WireSize = typeof WireSize.Type;

const Size = S.Struct({
  width: S.optionalKey(Pixels).pipe(S.annotateKey({ description: "Width in pixels, left out when unusable." })),
  height: S.optionalKey(Pixels).pipe(S.annotateKey({ description: "Height in pixels, left out when unusable." })),
}).pipe($I.annoteSchema("Size", { description: "The usable pixel counts of a wire object's size." }));

type Size = typeof Size.Type;

const PixelsOf = Fn({ input: WireSize, output: Size }).pipe(
  $I.annoteSchema("PixelsOf", { description: "Keeps the usable pixel counts of a printed size." })
);

/**
 * The width and height of a wire object that are usable pixel counts.
 *
 * **Example** (Drop a size the site left at zero)
 *
 * ```ts import.meta.vitest name="Drop a size the site left at zero"
 * import { pixels } from "@/core/feed"
 * import * as O from "effect/Option"
 *
 * pixels({ width: O.some(800), height: O.some(0) }) // => { width: 800 }
 * ```
 *
 * @category getters
 * @since 0.0.0
 */
export const pixels: (size: WireSize) => Size = PixelsOf.implementSync(({ height, width }) =>
  O.getSomesStruct({
    width: O.filter(width, S.is(Pixels)),
    height: O.filter(height, S.is(Pixels)),
  })
);

/**
 * The `bio` of a profile from the text a site shows, left out when the site shows none.
 *
 * **Example** (Drop an empty bio)
 *
 * ```ts import.meta.vitest name="Drop an empty bio"
 * import { biography } from "@/core/feed"
 * import * as O from "effect/Option"
 *
 * biography(O.some("")) // => {}
 * biography(O.some("hello")) // => { bio: { text: "hello" } }
 * ```
 *
 * @category getters
 * @since 0.0.0
 */
export const biography = (text: O.Option<string>) =>
  O.getSomesStruct({ bio: O.map(O.filter(text, Str.isNonEmpty), (shown) => ({ text: shown })) });

/**
 * The page of a single post, or none when the body did not hold the post.
 *
 * **Example** (Answer a post the body lacks)
 *
 * ```ts import.meta.vitest name="Answer a post the body lacks"
 * import { lone } from "@/core/feed"
 * import * as Effect from "effect/Effect"
 * import * as O from "effect/Option"
 *
 * Effect.runSync(lone(O.none())) // => O.none()
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const lone = (post: O.Option<unknown>): Effect.Effect<O.Option<FeedPage>, S.SchemaError> =>
  O.match(post, {
    onNone: () => Effect.succeedNone,
    onSome: (found) => S.decodeUnknownEffect(FeedPage)({ posts: [found], more: false }).pipe(Effect.asSome),
  });

/**
 * Where a site is browsed: its own address unless the options name another.
 *
 * **Example** (Browse a site at its own address)
 *
 * ```ts import.meta.vitest name="Browse a site at its own address"
 * import { browsed, Options } from "@/core/feed"
 *
 * browsed("https://vsco.co")(Options.make({})).host // => "vsco.co"
 * ```
 *
 * @category getters
 * @since 0.0.0
 */
export const browsed =
  (canonical: string) =>
  ({ origin }: Options): URL =>
    O.getOrElse(origin, () => new URL(canonical));

/**
 * Keeps a file address only when a host the site trusts serves it.
 *
 * **Details**
 *
 * `own` recognises the site's file hosts. Any other address is dropped
 * unless the options list its host, which is how a stand-in serves files.
 *
 * **Example** (Drop a file from an unknown host)
 *
 * ```ts import.meta.vitest name="Drop a file from an unknown host"
 * import { Options, served } from "@/core/feed"
 * import * as O from "effect/Option"
 * import * as Str from "effect/String"
 *
 * const file = served(Str.endsWith(".vsco.co"))(Options.make({}))
 * file("https://elsewhere.example/a.jpg") // => O.none()
 * ```
 *
 * @category getters
 * @since 0.0.0
 */
export const served =
  (own: (host: string) => boolean) =>
  (options: Options) =>
  (address: string): O.Option<URL> =>
    O.filter(
      O.liftThrowable((text: string) => new URL(text))(address),
      ({ host, hostname }) => A.contains(options.media, host) || own(hostname)
    );

/**
 * Everything the engine needs to know about one site.
 *
 * **Details**
 *
 * A site mapped through the browser differs from the next one in five
 * places only: where a target's page lives, which cookies mean a sign-in,
 * which of the page's fetches matter, how their bodies read, and how fast
 * the page may be scrolled. `pace.quiet` is how long the page may go without
 * a fetch that matters before the run is given up. Sign-in checks, status
 * handling, scrolling, ending and the browser's lifetime belong to the engine
 * and are the same for every rule.
 *
 * One answer can carry several parts, so `parts` names all of them. A body
 * is the parsed JSON of a fetch, or the text of the page itself. `page` and
 * `profile` answer none for a body that turns out to hold nothing of theirs,
 * which is how a site that serves everything from one address is read.
 *
 * @category models
 * @since 0.0.0
 */
export interface FeedRule<Target> {
  readonly entry: (target: Target) => URL;
  readonly origin: URL;
  readonly pace: {
    readonly moved: Duration.Duration;
    readonly quiet: Duration.Duration;
    readonly still: Duration.Duration;
  };
  readonly page: {
    (body: unknown, target: Target): Effect.Effect<O.Option<FeedPage>, S.SchemaError>;
    (target: Target): (body: unknown) => Effect.Effect<O.Option<FeedPage>, S.SchemaError>;
  };
  readonly parts: {
    (url: URL, target: Target): ReadonlyArray<FeedPart>;
    (target: Target): (url: URL) => ReadonlyArray<FeedPart>;
  };
  readonly platform: Platform;
  readonly profile: {
    (body: unknown, target: Target): Effect.Effect<O.Option<Profile>, S.SchemaError>;
    (target: Target): (body: unknown) => Effect.Effect<O.Option<Profile>, S.SchemaError>;
  };
  readonly signedIn: ReadonlyArray<string>;
}

interface Heard {
  readonly body: unknown;
  readonly part: FeedPart;
}

const refused = (status: number) => status === 401 || status === 403;

const heard = <Target>(rule: FeedRule<Target>, session: Session) => {
  const broken = (detail: string) =>
    MapperFailed.make({
      platform: rule.platform,
      detail,
    });
  const lost = ({ detail }: BrowserFailed) => broken(detail);

  const answer = (
    parts: ReadonlyArray<FeedPart>,
    { body, retryAfter, status }: Exchange
  ): Stream.Stream<Heard, MapFailure> => {
    const missing = (code: number) => code === 404 && !A.every(parts, FeedPart.is.aside);
    return Match.value(status).pipe(
      Match.when(refused, () => Stream.fail(AuthRequired.make({ platform: rule.platform }))),
      Match.when(429, () => Stream.fail(RateLimited.make({ platform: rule.platform, retryAfter }))),
      Match.when(missing, () => Stream.fail(Unavailable.make({ platform: rule.platform, reason: "missing" }))),
      Match.when(Num.isGreaterThanOrEqualTo(400), () => Stream.empty),
      Match.orElse(() =>
        Stream.fromEffect(Effect.mapError(body, lost)).pipe(
          Stream.flatMap((read) => Stream.fromIterable(A.map(parts, (part) => ({ part, body: read }))))
        )
      )
    );
  };

  return (target: Target): Stream.Stream<Heard, MapFailure, Sessions> =>
    Stream.unwrap(
      Effect.gen(function* () {
        const sessions = yield* Sessions;
        const tab = yield* Effect.mapError(sessions.tab(session), lost);
        const cookies = yield* Effect.mapError(tab.cookies(rule.origin), lost);
        yield* Effect.logInfo(`opened ${rule.platform}`, rule.entry(target).href);
        if (!A.every(rule.signedIn, (name) => HashSet.has(cookies, name))) {
          yield* Effect.logInfo(`${rule.platform} is not signed in`);
          return yield* AuthRequired.make({ platform: rule.platform });
        }
        yield* tab.scroll.pipe(
          Effect.orElseSucceed(() => false),
          Effect.flatMap((moved) => Effect.sleep(moved ? rule.pace.moved : rule.pace.still)),
          Effect.forever,
          Effect.forkScoped
        );
        return tab.visit(rule.entry(target)).pipe(
          Stream.mapError(lost),
          Stream.flatMap((exchange) =>
            A.match(rule.parts(exchange.url, target), {
              onEmpty: () =>
                Effect.logInfo("passed over", exchange.url.pathname, exchange.status).pipe(
                  Stream.fromEffect,
                  Stream.drain
                ),
              onNonEmpty: (parts) =>
                Stream.unwrap(
                  Effect.as(
                    Effect.logInfo(`heard ${A.join(parts, ", ")}`, exchange.url.pathname, exchange.status),
                    answer(parts, exchange)
                  )
                ),
            })
          ),
          Stream.timeoutOrElse({
            duration: rule.pace.quiet,
            orElse: () =>
              Stream.fail(
                broken(
                  `the page loaded no posts for ${Duration.format(rule.pace.quiet)}; this account may have no access to the profile`
                )
              ),
          }),
          Stream.interruptWhen(Effect.andThen(tab.closed, Effect.fail(broken("the browser window was closed"))))
        );
      })
    );
};

const read = <Target>(rule: FeedRule<Target>, session: Session) => {
  const listen = heard(rule, session);
  return (target: Target): Stream.Stream<readonly [FeedPart, FeedPage], MapFailure, Sessions> =>
    listen(target).pipe(
      Stream.filter(({ part }) => !FeedPart.is.owner(part)),
      Stream.mapEffect(({ body, part }) =>
        Effect.mapBoth(rule.page(body, target), {
          onSuccess: O.map((page) => [part, page] as const),
          onFailure: ({ message }) =>
            MapperFailed.make({
              platform: rule.platform,
              detail: message,
            }),
        })
      ),
      Stream.filterMap(Result.fromOption(constVoid)),
      Stream.takeUntil(([part, page]) => FeedPart.is.post(part) || (FeedPart.is.timeline(part) && !page.more))
    );
};

const summary = (pinned: boolean) => (post: Post) => {
  const { images, locked, publishedAt, source, videos } = Post.summary(post);
  return MappedItem.make({
    source,
    images,
    videos,
    locked,
    publishedAt,
    pinned,
  });
};

/**
 * Builds the mapper of a site from its rule.
 *
 * **Details**
 *
 * The listing has no cursor: a page loads its feed from the top and the
 * engine cannot ask for the middle of it, so a resumed run starts over and
 * leans on what the record already holds. Posts of a side list are marked
 * pinned, which keeps them out of the count that ends an incremental run.
 *
 * **Example** (Map a site from a rule)
 *
 * ```ts import.meta.vitest name="Map a site from a rule"
 * import { mapper } from "@/core/feed"
 * import type { FeedRule } from "@/core/feed"
 * import type { OnlyFansTarget } from "@/core/locator"
 * import { Session } from "@/core/session"
 *
 * const site = (rule: FeedRule<OnlyFansTarget>) => mapper(rule, Session.make({ platform: "onlyfans" }))
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const mapper: {
  (session: Session): <Target>(rule: FeedRule<Target>) => Effect.Effect<SiteMapper<Target>, never, Sessions>;
  <Target>(rule: FeedRule<Target>, session: Session): Effect.Effect<SiteMapper<Target>, never, Sessions>;
} = dual(
  2,
  <Target>(rule: FeedRule<Target>, session: Session): Effect.Effect<SiteMapper<Target>, never, Sessions> =>
    Effect.map(Effect.context<Sessions>(), (context) => {
      const pages = read(rule, session);
      return {
        pages: (target) =>
          pages(target).pipe(
            Stream.map(([part, { posts }]) =>
              Page.make({
                items: A.map(posts, summary(FeedPart.is.aside(part))),
                aside: FeedPart.is.aside(part),
              })
            ),
            Stream.provide(context)
          ),
      };
    })
);

/**
 * Builds the reader of a site from its rule.
 *
 * **Details**
 *
 * `posts` of a single post opens that post's own page, which is how a
 * signed media address that has expired is obtained again. No rule reads
 * follower lists, so `connections` always reports them hidden.
 *
 * **Example** (Read a site from a rule)
 *
 * ```ts import.meta.vitest name="Read a site from a rule"
 * import { reader } from "@/core/feed"
 * import type { FeedRule } from "@/core/feed"
 * import type { OnlyFansTarget } from "@/core/locator"
 * import { Session } from "@/core/session"
 *
 * const site = (rule: FeedRule<OnlyFansTarget>) => reader(rule, Session.make({ platform: "onlyfans" }))
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const reader: {
  (session: Session): <Target>(rule: FeedRule<Target>) => Effect.Effect<SiteReader<Target>, never, Sessions>;
  <Target>(rule: FeedRule<Target>, session: Session): Effect.Effect<SiteReader<Target>, never, Sessions>;
} = dual(
  2,
  <Target>(rule: FeedRule<Target>, session: Session): Effect.Effect<SiteReader<Target>, never, Sessions> =>
    Effect.map(Effect.context<Sessions>(), (context) => {
      const pages = read(rule, session);
      const listen = heard(rule, session);
      const missing = Unavailable.make({
        platform: rule.platform,
        reason: "missing",
      });
      return {
        posts: (target) =>
          pages(target).pipe(
            Stream.flatMap(([, { posts }]) => Stream.fromIterable(posts)),
            Stream.provide(context)
          ),
        profile: (target) =>
          listen(target).pipe(
            Stream.filter(({ part }) => FeedPart.is.owner(part)),
            Stream.mapEffect(({ body }) =>
              Effect.mapError(rule.profile(body, target), ({ message }) =>
                MapperFailed.make({ platform: rule.platform, detail: message })
              )
            ),
            Stream.filterMap(Result.fromOption(constVoid)),
            Stream.runHead,
            Effect.flatMap(
              O.match({
                onNone: () => Effect.fail(missing),
                onSome: Effect.succeed,
              })
            ),
            Effect.provide(context)
          ),
        connections: flow(
          (_: Target, connection) =>
            ConnectionsHidden.make({
              platform: rule.platform,
              connection,
            }),
          Stream.fail
        ),
      };
    })
);
