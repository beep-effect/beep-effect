/**
 * Instagram, read through gallery-dl with the cookies of a signed-in profile.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import { flow } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import { Installed } from "../catalog.ts";
import { ConnectionsHidden, Post, Profile } from "../content.ts";
import { browsed, Options, pixels, served } from "../feed.ts";
import { GalleryDl, GalleryRequest } from "../gallery.ts";
import { AuthRequired, InstagramTarget, MappedItem, MapperFailed, Page, RateLimited, Unavailable } from "../locator.ts";
import { InstagramMapper } from "../mapper.ts";
import { InstagramReader } from "../reader.ts";
import { Session, Sessions } from "../session.ts";
import type { GalleryFailed } from "../gallery.ts";
import type { MapFailure } from "../locator.ts";

const canonical = "https://www.instagram.com";

const at = browsed(canonical);

const maybe = S.OptionFromOptionalNullOr;

const Key = S.Union([S.String, S.Finite]);

const WireFile = S.Struct({
  post_id: Key,
  post_url: S.String,
  owner_id: Key,
  username: maybe(S.String),
  fullname: maybe(S.String),
  description: maybe(S.String),
  post_date: maybe(S.String),
  pinned: maybe(S.Unknown),
  media_id: Key,
  display_url: S.String,
  video_url: maybe(S.String),
  width: maybe(S.Finite),
  height: maybe(S.Finite),
});

const WireUser = S.Struct({
  pk: maybe(Key),
  id: maybe(Key),
  username: S.String,
  full_name: maybe(S.String),
  biography: maybe(S.String),
  is_verified: maybe(S.Boolean),
});

const own = (host: string) => Str.endsWith(".cdninstagram.com")(host) || Str.endsWith(".fbcdn.net")(host);

const stamped = (printed: string) => O.map(DateTime.make(`${Str.replace(" ", "T")(printed)}Z`), DateTime.toEpochMillis);

const held = (pinned: O.Option<unknown>) =>
  O.exists(pinned, (mark) => mark === true || (A.isArray(mark) && A.isReadonlyArrayNonEmpty(mark)));

const account = Session.make({ platform: "instagram" });

const refused = (failure: GalleryFailed): MapFailure =>
  failure.unsigned
    ? AuthRequired.make({ platform: "instagram" })
    : failure.throttled
      ? RateLimited.make({ platform: "instagram" })
      : failure.missing
        ? Unavailable.make({ platform: "instagram", reason: "missing" })
        : MapperFailed.make({ platform: "instagram", detail: failure.detail });

const unread = ({ message }: { readonly message: string }): MapFailure =>
  MapperFailed.make({ platform: "instagram", detail: message });

const asFile = (line: unknown) => Effect.mapError(S.decodeUnknownEffect(WireFile)(line), unread);

const asUser = (line: unknown) => Effect.mapError(S.decodeUnknownEffect(WireUser)(line), unread);

const absent = Unavailable.make({ platform: "instagram", reason: "missing" });

const tabs = { posts: "posts", reels: "reels", tagged: "tagged" };

const forms = { post: "p", reel: "reel" };

const nowhere = (): O.Option<URL> => O.none();

const address = InstagramTarget.match({
  collection: ({ tab, user }) => O.some(new URL(`/${user}/${tabs[tab]}`, canonical)),
  stories: nowhere,
  highlight: nowhere,
  post: ({ form, shortcode }) => O.some(new URL(`/${forms[form]}/${shortcode}/`, canonical)),
});

const encoded = (options: Options) => {
  const file = served(own)(options);
  return (files: A.NonEmptyReadonlyArray<typeof WireFile.Type>) => {
    const first = A.headNonEmpty(files);
    const handle = O.map(O.filter(first.username, Str.isNonEmpty), Str.toLowerCase);
    return {
      source: first.post_url,
      id: `${first.post_id}`,
      author: {
        by: "id",
        id: `${first.owner_id}`,
        ...R.getSomes({ handle, name: O.filter(first.fullname, Str.isNonEmpty) }),
      },
      media: A.map(files, (found) => {
        const size = pixels(found);
        const film = O.filter(found.video_url, Str.isNonEmpty);
        return {
          kind: O.isSome(film) ? "video" : "image",
          id: `${found.media_id}`,
          ...size,
          access: {
            kind: "full",
            renditions: film.pipe(
              O.getOrElse(() => found.display_url),
              file,
              O.map(({ href }) => ({ url: href, ...size })),
              O.toArray
            ),
          },
        };
      }),
      ...R.getSomes({ body: O.map(O.filter(first.description, Str.isNonEmpty), (text) => ({ text })) }),
      ...R.getSomes({ publishedAt: O.flatMap(first.post_date, stamped) }),
    };
  };
};

const lines = Effect.fn("Instagram.lines")(function* (request: (profile: string) => GalleryRequest) {
  const sessions = yield* Sessions;
  const gallery = yield* GalleryDl;
  const profile = yield* Effect.mapError(sessions.directory(account), ({ detail }) =>
    MapperFailed.make({ platform: "instagram", detail })
  );
  return yield* O.match(profile, {
    onNone: () => Effect.fail(AuthRequired.make({ platform: "instagram" })),
    onSome: (directory) => Effect.succeed(Stream.mapError(gallery.run(request(directory)), refused)),
  });
});

const listed = (options: Options) => {
  const post = encoded(options);
  return (target: InstagramTarget): Stream.Stream<readonly [Post, boolean], MapFailure, GalleryDl | Sessions> =>
    O.match(address(target), {
      onNone: () =>
        Stream.fail(MapperFailed.make({ platform: "instagram", detail: "stories and highlights are not read yet" })),
      onSome: (found) =>
        Stream.unwrap(lines((profile) => GalleryRequest.make({ address: found, profile: O.some(profile) }))).pipe(
          Stream.mapEffect(asFile),
          Stream.groupAdjacentBy(({ post_id }) => `${post_id}`),
          Stream.mapEffect(([, files]) =>
            Effect.mapBoth(S.decodeUnknownEffect(Post)(post(files)), {
              onFailure: unread,
              onSuccess: (read) => [read, held(A.headNonEmpty(files).pinned)] as const,
            })
          )
        ),
    });
};

const owner = Effect.fn("Instagram.owner")(function* (target: InstagramTarget) {
  const { user } = yield* Effect.mapError(
    Effect.fromOption(O.liftPredicate(target, InstagramTarget.guards.collection)),
    () => absent
  );
  const printed = yield* lines((profile) =>
    GalleryRequest.make({ address: new URL(`/${user}/info`, canonical), profile: O.some(profile), unit: "post" })
  );
  const line = yield* Effect.flatMap(Stream.runHead(printed), Effect.fromOption).pipe(
    Effect.catchTag("NoSuchElementError", () => Effect.fail(absent))
  );
  const found = yield* asUser(line);
  const handle = Str.toLowerCase(found.username);
  return yield* Effect.mapError(
    S.decodeUnknownEffect(Profile)({
      source: `${canonical}/${handle}/`,
      account: O.match(
        O.orElse(found.pk, () => found.id),
        {
          onNone: () => ({ by: "handle", handle }),
          onSome: (number) => ({
            by: "id",
            id: `${number}`,
            handle,
            ...R.getSomes({ name: O.filter(found.full_name, Str.isNonEmpty) }),
          }),
        }
      ),
      verified: O.getOrElse(found.is_verified, () => false),
      ...R.getSomes({ bio: O.map(O.filter(found.biography, Str.isNonEmpty), (text) => ({ text })) }),
    }),
    unread
  );
});

/**
 * Maps and reads Instagram by running gallery-dl over the cookies of the
 * kept sign-in.
 *
 * **Details**
 *
 * No browser is driven. A profile tab or a single post is handed to
 * gallery-dl, which asks Instagram's own API and prints each file as it
 * finds it; the files of one post arrive together and become that post. A
 * post Instagram marks as pinned is mapped as pinned. The account comes
 * from gallery-dl's account listing. A file is offered for download from
 * Instagram's own file hosts only.
 *
 * **Gotchas**
 *
 * gallery-dl waits several seconds between requests so the account is not
 * throttled, which makes a long profile slow to map. Stories and highlights
 * are not read: a run for one fails at once and says so.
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
): Layer.Layer<InstagramMapper | InstagramReader, never, GalleryDl | Sessions> =>
  Layer.unwrap(
    Effect.map(Effect.context<GalleryDl | Sessions>(), (context) => {
      const posts = listed(options);
      return Layer.merge(
        Layer.succeed(InstagramMapper, {
          pages: (target) =>
            posts(target).pipe(
              Stream.groupedWithin(12, Duration.seconds(2)),
              Stream.map((found) =>
                Page.make({
                  items: A.map(found, ([post, pinned]) => MappedItem.make({ ...Post.summary(post), pinned })),
                })
              ),
              Stream.provide(context)
            ),
        }),
        Layer.succeed(InstagramReader, {
          posts: (target) =>
            posts(target).pipe(
              Stream.map(([post]) => post),
              Stream.provide(context)
            ),
          profile: flow(owner, Effect.provide(context)),
          connections: (_, connection) => Stream.fail(ConnectionsHidden.make({ platform: "instagram", connection })),
        })
      );
    })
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
  Installed.make({ platform: "instagram", entry: new URL(options.entry, at(options)) });
