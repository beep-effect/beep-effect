/**
 * Instagram, as a rule for the feed engine.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { dual } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { Installed } from "../catalog.ts";
import { Profile } from "../content.ts";
import { browsed, FeedPage, mapper, nodes, Options, pixels, reader, served, trees, within } from "../feed.ts";
import { InstagramTarget } from "../locator.ts";
import { InstagramMapper } from "../mapper.ts";
import { InstagramReader } from "../reader.ts";
import { Session } from "../session.ts";
import type { FeedPart, FeedRule } from "../feed.ts";
import type { Sessions } from "../session.ts";

const canonical = "https://www.instagram.com";

const at = browsed(canonical);

const maybe = S.OptionFromOptionalNullOr;

const Key = S.Union([S.String, S.Finite]);

const WireFile = S.Struct({
  url: S.String,
  width: maybe(S.Finite),
  height: maybe(S.Finite),
});

const itemFields = {
  pk: Key,
  original_width: maybe(S.Finite),
  original_height: maybe(S.Finite),
  video_duration: maybe(S.Finite),
  image_versions2: maybe(S.Struct({ candidates: WireFile.pipe(S.Array, maybe) })),
  video_versions: WireFile.pipe(S.Array, maybe),
};

const WireItem = S.Struct(itemFields);

const WireUser = S.Struct({
  pk: maybe(Key),
  id: maybe(Key),
  username: S.String,
  full_name: maybe(S.String),
  biography: maybe(S.String),
  is_verified: maybe(S.Boolean),
});

const WireMedia = S.Struct({
  ...itemFields,
  code: S.String,
  user: WireUser,
  taken_at: maybe(S.Finite),
  product_type: maybe(S.String),
  caption: maybe(S.Struct({ text: maybe(S.String) })),
  carousel_media: WireItem.pipe(S.Array, maybe),
});

const WireConnection = S.Struct({
  edges: S.Array(S.Unknown),
  page_info: maybe(S.Struct({ has_next_page: maybe(S.Boolean) })),
});

const listings = [
  "xdt_api__v1__feed__user_timeline_graphql_connection",
  "xdt_api__v1__clips__user__connection_v2",
  "xdt_api__v1__usertags__user_id__feed_connection",
];

const asMedia = (found: unknown) => S.decodeUnknownOption(WireMedia)(found);

const asUser = (found: unknown) => S.decodeUnknownOption(WireUser)(found);

const asConnection = (found: unknown) => S.decodeUnknownOption(WireConnection)(found);

const own = (host: string) => Str.endsWith(".cdninstagram.com")(host) || Str.endsWith(".fbcdn.net")(host);

const numbered = (user: typeof WireUser.Type) => O.orElse(user.pk, () => user.id);

const named = (user: typeof WireUser.Type) =>
  O.match(numbered(user), {
    onNone: () => ({ by: "handle", handle: Str.toLowerCase(user.username) }),
    onSome: (number) => ({
      by: "id",
      id: `${number}`,
      handle: Str.toLowerCase(user.username),
      ...R.getSomes({ name: O.filter(user.full_name, Str.isNonEmpty) }),
    }),
  });

const posts = (options: Options) => {
  const file = served(own)(options);
  const fetched = (files: O.Option<ReadonlyArray<typeof WireFile.Type>>) =>
    A.getSomes(
      A.map(O.getOrElse(files, A.empty), (found) =>
        O.map(file(found.url), ({ href }) => ({ url: href, ...pixels(found) }))
      )
    );

  const item = (wire: typeof WireItem.Type) => {
    const size = pixels({
      width: wire.original_width,
      height: wire.original_height,
    });
    const films = fetched(wire.video_versions);
    const moving = O.exists(wire.video_versions, A.isReadonlyArrayNonEmpty);
    return {
      kind: moving ? "video" : "image",
      id: `${wire.pk}`,
      ...size,
      ...R.getSomes({
        duration: O.filter(
          O.map(wire.video_duration, (seconds) => seconds * 1000),
          () => moving
        ),
      }),
      access: {
        kind: "full",
        renditions: moving ? films : fetched(O.flatMap(wire.image_versions2, ({ candidates }) => candidates)),
      },
    };
  };

  return (media: typeof WireMedia.Type) => ({
    source: `${canonical}/${O.contains(media.product_type, "clips") ? "reel" : "p"}/${media.code}/`,
    id: `${media.pk}`,
    author: named(media.user),
    media: A.map(
      O.getOrElse(O.filter(media.carousel_media, A.isReadonlyArrayNonEmpty), () => A.of<typeof WireItem.Type>(media)),
      item
    ),
    ...R.getSomes({
      body: O.map(
        O.filter(
          O.flatMap(media.caption, ({ text }) => text),
          Str.isNonEmpty
        ),
        (text) => ({ text })
      ),
    }),
    ...R.getSomes({ publishedAt: O.map(media.taken_at, (seconds) => seconds * 1000) }),
  });
};

const shown = (found: unknown) => A.findFirst(nodes(found), asMedia);

const nothing: ReadonlyArray<FeedPart> = [];

const alone: ReadonlyArray<FeedPart> = ["post"];

const whole: ReadonlyArray<FeedPart> = ["owner", "timeline"];

const tabs = { posts: "", reels: "reels/", tagged: "tagged/" };

const forms = { post: "p", reel: "reel" };

const asked = (pathname: string) =>
  pathname === "/graphql/query" ||
  pathname === "/api/graphql" ||
  Str.startsWith("/api/v1/feed/user/")(pathname) ||
  Str.startsWith("/api/v1/users/web_profile_info")(pathname) ||
  Str.startsWith("/api/v1/media/")(pathname);

const closed = (pathname: string) => (Str.endsWith("/")(pathname) ? pathname : `${pathname}/`);

/**
 * Describes Instagram to the feed engine.
 *
 * **Details**
 *
 * Instagram serves nearly everything a page asks for from one address, so
 * an answer is recognised by what it holds and not by where it came from:
 * a listing is the answer that carries one of the grid connections, and the
 * account is the first user record that bears the profile's name. The page
 * itself embeds the same records for its first screen. A file is offered
 * for download from Instagram's own file hosts only.
 *
 * **Gotchas**
 *
 * Stories and highlights are not read: a run for one hears nothing and is
 * given up after the quiet time.
 *
 * **Example** (Recognise the address Instagram answers from)
 *
 * ```ts import.meta.vitest name="Recognise the address Instagram answers from"
 * import { InstagramTarget } from "@/core/locator"
 * import { rule } from "@/core/sites/instagram"
 *
 * const target = InstagramTarget.cases.collection.make({ user: "example", tab: "posts" })
 * rule().parts(new URL("https://www.instagram.com/graphql/query"), target) // => ["owner", "timeline"]
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const rule = (options: Options = Options.make({})): FeedRule<InstagramTarget> => {
  const origin = at(options);
  const encoded = posts(options);
  const entry = InstagramTarget.match({
    collection: ({ tab, user }) => new URL(`/${user}/${tabs[tab]}`, origin),
    stories: ({ user }) => new URL(`/stories/${user}/`, origin),
    highlight: ({ id }) => new URL(`/stories/highlights/${id}/`, origin),
    post: ({ form, shortcode }) => new URL(`/${forms[form]}/${shortcode}/`, origin),
  });
  return {
    platform: "instagram",
    origin,
    signedIn: ["sessionid", "ds_user_id"],
    pace: { moved: options.moved, quiet: options.quiet, still: options.still },
    entry,
    parts: dual(
      2,
      (url, target): ReadonlyArray<FeedPart> =>
        url.origin === origin.origin && (asked(url.pathname) || closed(url.pathname) === entry(target).pathname)
          ? InstagramTarget.match(target, {
              collection: () => whole,
              stories: () => nothing,
              highlight: () => nothing,
              post: () => alone,
            })
          : nothing
    ),
    page: dual(2, (body, target) =>
      InstagramTarget.match(target, {
        collection: () => {
          const found = trees(body);
          const connections = A.getSomes(
            A.map(
              A.flatMap(listings, (name) => A.flatMap(found, within(name))),
              asConnection
            )
          );
          return A.match(connections, {
            onEmpty: () => Effect.succeedNone,
            onNonEmpty: (held) =>
              S.decodeUnknownEffect(FeedPage)({
                posts: A.map(A.getSomes(A.flatMap(held, ({ edges }) => A.map(edges, shown))), encoded),
                more: A.some(
                  held,
                  ({ page_info }) =>
                    !O.contains(
                      O.flatMap(page_info, ({ has_next_page }) => has_next_page),
                      false
                    )
                ),
              }).pipe(Effect.asSome),
          });
        },
        stories: () => Effect.succeedNone,
        highlight: () => Effect.succeedNone,
        post: ({ shortcode }) =>
          O.match(
            A.findFirst(A.getSomes(A.map(A.flatMap(trees(body), nodes), asMedia)), ({ code }) => code === shortcode),
            {
              onNone: () => Effect.succeedNone,
              onSome: (media) =>
                S.decodeUnknownEffect(FeedPage)({
                  posts: [encoded(media)],
                  more: false,
                }).pipe(Effect.asSome),
            }
          ),
      })
    ),
    profile: dual(2, (body, target) =>
      O.match(
        O.flatMap(O.liftPredicate(target, InstagramTarget.guards.collection), ({ user }) =>
          A.findFirst(
            A.getSomes(A.map(A.flatMap(trees(body), within("user")), asUser)),
            (found) => Str.toLowerCase(found.username) === user && O.isSome(numbered(found))
          )
        ),
        {
          onNone: () => Effect.succeedNone,
          onSome: (owner) =>
            S.decodeUnknownEffect(Profile)({
              source: `${canonical}/${Str.toLowerCase(owner.username)}/`,
              account: named(owner),
              verified: O.getOrElse(owner.is_verified, () => false),
              ...R.getSomes({ bio: O.map(O.filter(owner.biography, Str.isNonEmpty), (text) => ({ text })) }),
            }).pipe(Effect.asSome),
        }
      )
    ),
  };
};

const account = Session.make({ platform: "instagram" });

/**
 * Maps and reads Instagram through a signed-in browser session.
 *
 * **Example** (Provide Instagram to a program)
 *
 * ```ts import.meta.vitest name="Provide Instagram to a program"
 * import { layer } from "@/core/sites/instagram"
 *
 * const site = layer()
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const layer = (
  options: Options = Options.make({})
): Layer.Layer<InstagramMapper | InstagramReader, never, Sessions> =>
  Layer.merge(
    Layer.effect(InstagramMapper, mapper(rule(options), account)),
    Layer.effect(InstagramReader, reader(rule(options), account))
  );

/**
 * **Example** (Find where an Instagram sign-in begins)
 *
 * ```ts import.meta.vitest name="Find where an Instagram sign-in begins"
 * import { installed } from "@/core/sites/instagram"
 *
 * installed().entry.href // => "https://www.instagram.com/"
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const installed = (options: Options = Options.make({})): Installed =>
  Installed.make({
    platform: "instagram",
    entry: new URL(options.entry, at(options)),
  });
