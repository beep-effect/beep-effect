/**
 * VSCO, as a rule for the feed engine.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { dual, pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { Installed } from "../catalog.ts";
import { Profile } from "../content.ts";
import { browsed, FeedPage, mapper, nodes, Options, pixels, reader, served, trees, within } from "../feed.ts";
import { VscoTarget } from "../locator.ts";
import { VscoMapper } from "../mapper.ts";
import { VscoReader } from "../reader.ts";
import { Session } from "../session.ts";
import type { FeedPart, FeedRule } from "../feed.ts";
import type { Sessions } from "../session.ts";

const canonical = "https://vsco.co";

const at = browsed(canonical);

const maybe = S.OptionFromOptionalNullOr;

const WireImage = S.Struct({
  _id: S.String,
  responsive_url: S.String,
  is_video: maybe(S.Boolean),
  video_url: maybe(S.String),
  width: maybe(S.Finite),
  height: maybe(S.Finite),
  upload_date: maybe(S.Finite),
  description: maybe(S.String),
  perma_subdomain: maybe(S.String),
});

const WireVideo = S.Struct({
  id: S.String,
  playback_url: S.String,
  width: maybe(S.Finite),
  height: maybe(S.Finite),
  created_date: maybe(S.Finite),
  description: maybe(S.String),
});

const WireSite = S.Struct({ id: S.Finite, name: maybe(S.String), description: maybe(S.String) });

const asImage = (found: unknown) => S.decodeUnknownOption(WireImage)(found);

const asVideo = (found: unknown) => S.decodeUnknownOption(WireVideo)(found);

const asSite = (found: unknown) => S.decodeUnknownOption(WireSite)(found);

const nothing: ReadonlyArray<FeedPart> = [];

const listing: ReadonlyArray<FeedPart> = ["timeline"];

const alone: ReadonlyArray<FeedPart> = ["post"];

const whole: ReadonlyArray<FeedPart> = ["owner", "timeline"];

const routed = Str.match(/^[^/]*\/(([^/]+)\/(.*))$/);

const numbered = Str.match(/^\d+$/);

const address = (responsive: string): string =>
  pipe(
    routed(responsive),
    O.flatMap(([, base, cdn, path]) =>
      Str.startsWith("aws")(cdn ?? "")
        ? O.some(`https://image-${cdn}.vsco.co/${path}`)
        : O.map(numbered(cdn ?? ""), () => `https://image.vsco.co/${base}`)
    ),
    O.getOrElse(() => (Str.startsWith("http")(responsive) ? responsive : `https://${responsive}`))
  );

const own = (host: string) => host === "vsco.co" || Str.endsWith(".vsco.co")(host);

const worded = (text: O.Option<string>) =>
  R.getSomes({
    body: O.map(O.filter(text, Str.isNonEmpty), (written) => ({ text: written })),
  });

const posts = (options: Options) => {
  const file = served(own)(options);
  const fetched = (found: O.Option<string>, size: { readonly height?: number; readonly width?: number }) =>
    pipe(
      O.flatMap(found, file),
      O.map(({ href }) => ({ url: href, ...size })),
      O.toArray
    );

  const still = (user: string) => (image: typeof WireImage.Type) => {
    const size = pixels(image);
    const moving = O.contains(image.is_video, true);
    return {
      source: `${canonical}/${user}/media/${image._id}`,
      id: image._id,
      author: { by: "handle", handle: user },
      media: [
        {
          kind: moving ? "video" : "image",
          id: image._id,
          ...size,
          access: {
            kind: "full",
            renditions: fetched(moving ? image.video_url : O.some(address(image.responsive_url)), size),
          },
        },
      ],
      ...worded(image.description),
      ...R.getSomes({ publishedAt: image.upload_date }),
    };
  };

  const clip = (user: string) => (video: typeof WireVideo.Type) => ({
    source: `${canonical}/${user}/video/${video.id}`,
    id: video.id,
    author: { by: "handle", handle: user },
    media: [{ kind: "video", id: video.id, ...pixels(video), access: { kind: "full", renditions: [] } }],
    ...worded(video.description),
    ...R.getSomes({ publishedAt: video.created_date }),
  });

  return (user: string, body: unknown) => {
    const found = A.flatMap(trees(body), nodes);
    const theirs = ({ perma_subdomain }: typeof WireImage.Type) =>
      O.match(perma_subdomain, { onNone: () => true, onSome: (name) => Str.toLowerCase(name) === user });
    return A.dedupeWith(
      A.appendAll(
        A.map(A.filter(A.getSomes(A.map(found, asImage)), theirs), still(user)),
        A.map(A.getSomes(A.map(found, asVideo)), clip(user))
      ),
      (one: { readonly id: string }, other: { readonly id: string }) => one.id === other.id
    );
  };
};

const cursors = (tree: unknown) => A.appendAll(within("next_cursor")(tree), within("nextCursor")(tree));

const continued = (body: unknown) =>
  A.some(A.flatMap(trees(body), cursors), (cursor) => P.isString(cursor) && Str.isNonEmpty(cursor));

const forms = { image: "media", video: "video" };

/**
 * Describes VSCO to the feed engine.
 *
 * **Details**
 *
 * A gallery page embeds the account and its first images in its HTML and
 * fetches the rest from the profile-media address as it is scrolled, each
 * answer naming the cursor of the next. An image is offered for download
 * from VSCO's own image hosts only. No sign-in is needed.
 *
 * **Gotchas**
 *
 * A video is served as a stream of segments and not as one file, so it
 * reads as a viewable item with nothing to fetch.
 *
 * **Example** (Recognise the answers of a gallery page)
 *
 * ```ts import.meta.vitest name="Recognise the answers of a gallery page"
 * import { VscoTarget } from "@/core/locator"
 * import { rule } from "@/core/sites/vsco"
 *
 * const target = VscoTarget.cases.collection.make({ user: "example" })
 * rule().parts(new URL("https://vsco.co/api/3.0/medias/profile?site_id=7"), target) // => ["timeline"]
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const rule = (options: Options = Options.make({})): FeedRule<VscoTarget> => {
  const origin = at(options);
  const encoded = posts(options);
  const entry = VscoTarget.match({
    collection: ({ user }) => new URL(`/${user}/gallery`, origin),
    post: ({ form, id, user }) => new URL(`/${user}/${forms[form]}/${id}`, origin),
  });
  return {
    platform: "vsco",
    origin,
    signedIn: [],
    pace: { moved: options.moved, quiet: options.quiet, still: options.still },
    entry,
    parts: dual(
      2,
      (url, target): ReadonlyArray<FeedPart> =>
        url.origin !== origin.origin
          ? nothing
          : url.pathname === entry(target).pathname
            ? VscoTarget.match(target, {
                collection: () => whole,
                post: () => alone,
              })
            : VscoTarget.guards.collection(target) && url.pathname === "/api/3.0/medias/profile"
              ? listing
              : nothing
    ),
    page: dual(2, (body, target) =>
      VscoTarget.match(target, {
        collection: ({ user }) =>
          S.decodeUnknownEffect(FeedPage)({ posts: encoded(user, body), more: continued(body) }).pipe(Effect.asSome),
        post: ({ id, user }) =>
          O.match(
            A.findFirst(encoded(user, body), (post) => Str.toLowerCase(post.id) === Str.toLowerCase(id)),
            {
              onNone: () => Effect.succeedNone,
              onSome: (post) => S.decodeUnknownEffect(FeedPage)({ posts: [post], more: false }).pipe(Effect.asSome),
            }
          ),
      })
    ),
    profile: dual(2, (body, { user }) =>
      O.match(A.findFirst(A.flatMap(trees(body), within("site")), asSite), {
        onNone: () => Effect.succeedNone,
        onSome: ({ description, id, name }) =>
          S.decodeEffect(Profile)({
            source: `${canonical}/${user}/gallery`,
            account: {
              by: "id",
              id: `${id}`,
              handle: user,
              ...R.getSomes({ name: O.filter(name, Str.isNonEmpty) }),
            },
            ...R.getSomes({ bio: O.map(O.filter(description, Str.isNonEmpty), (text) => ({ text })) }),
          }).pipe(Effect.asSome),
      })
    ),
  };
};

const account = Session.make({ platform: "vsco" });

/**
 * Maps and reads VSCO through a browser session.
 *
 * **Example** (Provide VSCO to a program)
 *
 * ```ts import.meta.vitest name="Provide VSCO to a program"
 * import { layer } from "@/core/sites/vsco"
 *
 * const site = layer()
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const layer = (options: Options = Options.make({})): Layer.Layer<VscoMapper | VscoReader, never, Sessions> =>
  Layer.merge(
    Layer.effect(VscoMapper, mapper(rule(options), account)),
    Layer.effect(VscoReader, reader(rule(options), account))
  );

/**
 * **Example** (Find where a VSCO sign-in begins)
 *
 * ```ts import.meta.vitest name="Find where a VSCO sign-in begins"
 * import { installed } from "@/core/sites/vsco"
 *
 * installed().entry.href // => "https://vsco.co/"
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const installed = (options: Options = Options.make({})): Installed =>
  Installed.make({ platform: "vsco", entry: new URL(options.entry, at(options)) });
