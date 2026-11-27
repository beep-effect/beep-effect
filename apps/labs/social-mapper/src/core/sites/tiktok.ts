/**
 * TikTok, as a rule for the feed engine.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { dual, flow, pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { Installed } from "../catalog.ts";
import { Profile } from "../content.ts";
import { browsed, FeedPage, mapper, Options, pixels, reader, served, trees, within } from "../feed.ts";
import { TikTokTarget } from "../locator.ts";
import { TikTokMapper } from "../mapper.ts";
import { TikTokReader } from "../reader.ts";
import { Session } from "../session.ts";
import type { FeedPart, FeedRule } from "../feed.ts";
import type { Sessions } from "../session.ts";

const canonical = "https://www.tiktok.com";

const at = browsed(canonical);

const maybe = S.OptionFromOptionalNullOr;

const WireAddress = S.Struct({
  UrlList: S.String.pipe(S.Array, maybe),
  Width: maybe(S.Finite),
  Height: maybe(S.Finite),
});

const WireVideo = S.Struct({
  width: maybe(S.Finite),
  height: maybe(S.Finite),
  duration: maybe(S.Finite),
  playAddr: maybe(S.String),
  bitrateInfo: S.Struct({ PlayAddr: maybe(WireAddress) }).pipe(S.Array, maybe),
});

const WireImage = S.Struct({
  imageURL: maybe(S.Struct({ urlList: S.String.pipe(S.Array, maybe) })),
  imageWidth: maybe(S.Finite),
  imageHeight: maybe(S.Finite),
});

const WireItem = S.Struct({
  id: S.String,
  desc: maybe(S.String),
  createTime: maybe(S.Union([S.Finite, S.FiniteFromString])),
  author: S.Struct({ id: maybe(S.String), uniqueId: S.String, nickname: maybe(S.String) }),
  video: maybe(WireVideo),
  imagePost: maybe(S.Struct({ images: WireImage.pipe(S.Array, maybe) })),
});

const WireList = S.Struct({ itemList: WireItem.pipe(S.Array, maybe), hasMore: maybe(S.Boolean) });

const WireOwner = S.Struct({
  userInfo: S.Struct({
    user: S.Struct({
      id: S.String,
      uniqueId: S.String,
      nickname: maybe(S.String),
      signature: maybe(S.String),
      verified: maybe(S.Boolean),
    }),
  }),
});

const asItem = (found: unknown) => S.decodeUnknownOption(WireItem)(found);

const asOwner = (found: unknown) => S.decodeUnknownOption(WireOwner)(found);

const nothing: ReadonlyArray<FeedPart> = [];

const listing: ReadonlyArray<FeedPart> = ["timeline"];

const alone: ReadonlyArray<FeedPart> = ["post"];

const owned: ReadonlyArray<FeedPart> = ["owner"];

const own = (host: string) =>
  O.isSome(Str.match(/(^|\.)(tiktok|tiktokv|tiktokcdn(-[a-z]+)?|byteimg|ibyteimg|muscdn)\.com$/)(host));

const named = ({ id, nickname, uniqueId }: typeof WireItem.Type.author) =>
  O.match(id, {
    onNone: () => ({ by: "handle", handle: Str.toLowerCase(uniqueId) }),
    onSome: (number) => ({
      by: "id",
      id: number,
      handle: Str.toLowerCase(uniqueId),
      ...R.getSomes({ name: O.filter(nickname, Str.isNonEmpty) }),
    }),
  });

const posts = (options: Options) => {
  const file = served(own)(options);
  const first: (addresses: O.Option<ReadonlyArray<string>>) => O.Option<URL> = flow(O.flatMap(A.head), O.flatMap(file));

  const picture = (image: typeof WireImage.Type) => {
    const size = pixels({ width: image.imageWidth, height: image.imageHeight });
    return {
      kind: "image",
      ...size,
      access: {
        kind: "full",
        renditions: pipe(
          first(O.flatMap(image.imageURL, ({ urlList }) => urlList)),
          O.map(({ href }) => ({ url: href, ...size })),
          O.toArray
        ),
      },
    };
  };

  const film = (id: string, video: typeof WireVideo.Type) => {
    const size = pixels(video);
    return {
      kind: "video",
      id,
      ...size,
      ...R.getSomes({ duration: O.map(video.duration, (seconds) => seconds * 1000) }),
      access: {
        kind: "full",
        renditions: A.appendAll(
          pipe(
            O.flatMap(video.playAddr, file),
            O.map(({ href }) => ({ url: href, ...size })),
            O.toArray
          ),
          A.getSomes(
            A.map(O.getOrElse(video.bitrateInfo, A.empty), ({ PlayAddr }) =>
              O.flatMap(PlayAddr, ({ Height, UrlList, Width }) =>
                O.map(first(UrlList), ({ href }) => ({ url: href, ...pixels({ width: Width, height: Height }) }))
              )
            )
          )
        ),
      },
    };
  };

  return (item: typeof WireItem.Type) => {
    const images = O.getOrElse(
      O.flatMap(item.imagePost, ({ images: shown }) => shown),
      A.empty
    );
    const photo = A.isReadonlyArrayNonEmpty(images);
    return {
      source: `${canonical}/@${Str.toLowerCase(item.author.uniqueId)}/${photo ? "photo" : "video"}/${item.id}`,
      id: item.id,
      author: named(item.author),
      media: photo ? A.map(images, picture) : A.map(O.toArray(item.video), (video) => film(item.id, video)),
      ...R.getSomes({ body: O.map(O.filter(item.desc, Str.isNonEmpty), (text) => ({ text })) }),
      ...R.getSomes({ publishedAt: O.map(item.createTime, (seconds) => seconds * 1000) }),
    };
  };
};

/**
 * Describes TikTok to the feed engine.
 *
 * **Details**
 *
 * A profile page embeds the account in its HTML and fetches its posts from
 * the item-list address as it is scrolled. A post opened on its own embeds
 * that one post. A file is offered for download from TikTok's own file
 * hosts only.
 *
 * **Gotchas**
 *
 * TikTok serves a video file only to the browser session that was handed
 * its address, so a download made outside the browser can be refused.
 *
 * **Example** (Recognise the answers of a profile page)
 *
 * ```ts import.meta.vitest name="Recognise the answers of a TikTok profile page"
 * import { TikTokTarget } from "@/core/locator"
 * import { rule } from "@/core/sites/tiktok"
 *
 * const target = TikTokTarget.cases.collection.make({ user: "example" })
 * rule().parts(new URL("https://www.tiktok.com/api/post/item_list/?cursor=0"), target) // => ["timeline"]
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const rule = (options: Options = Options.make({})): FeedRule<TikTokTarget> => {
  const origin = at(options);
  const encoded = posts(options);
  const entry = TikTokTarget.match({
    collection: ({ user }) => new URL(`/@${user}`, origin),
    post: ({ form, id, user }) => new URL(`/@${user}/${form}/${id}`, origin),
  });
  return {
    platform: "tiktok",
    origin,
    signedIn: ["sessionid"],
    pace: { moved: options.moved, quiet: options.quiet, still: options.still },
    entry,
    parts: dual(
      2,
      (url, target): ReadonlyArray<FeedPart> =>
        url.origin !== origin.origin
          ? nothing
          : Str.toLowerCase(url.pathname) === entry(target).pathname
            ? TikTokTarget.match(target, { collection: () => owned, post: () => alone })
            : TikTokTarget.guards.collection(target) && url.pathname === "/api/post/item_list/"
              ? listing
              : nothing
    ),
    page: dual(2, (body, target) =>
      TikTokTarget.match(target, {
        collection: () =>
          S.decodeUnknownEffect(WireList)(body).pipe(
            Effect.map(({ hasMore, itemList }) => ({
              posts: A.map(O.getOrElse(itemList, A.empty), encoded),
              more: O.getOrElse(hasMore, () => true),
            })),
            Effect.flatMap(S.decodeUnknownEffect(FeedPage)),
            Effect.asSome
          ),
        post: ({ id }) =>
          O.match(
            A.findFirst(
              A.getSomes(A.map(A.flatMap(trees(body), within("itemStruct")), asItem)),
              (item) => item.id === id
            ),
            {
              onNone: () => Effect.succeedNone,
              onSome: (item) =>
                S.decodeUnknownEffect(FeedPage)({ posts: [encoded(item)], more: false }).pipe(Effect.asSome),
            }
          ),
      })
    ),
    profile: dual(2, (body, { user }) =>
      O.match(A.findFirst(A.flatMap(trees(body), within("webapp.user-detail")), asOwner), {
        onNone: () => Effect.succeedNone,
        onSome: ({ userInfo: { user: owner } }) =>
          S.decodeEffect(Profile)({
            source: `${canonical}/@${user}`,
            account: {
              by: "id",
              id: owner.id,
              handle: Str.toLowerCase(owner.uniqueId),
              ...R.getSomes({ name: O.filter(owner.nickname, Str.isNonEmpty) }),
            },
            verified: O.getOrElse(owner.verified, () => false),
            ...R.getSomes({ bio: O.map(O.filter(owner.signature, Str.isNonEmpty), (text) => ({ text })) }),
          }).pipe(Effect.asSome),
      })
    ),
  };
};

const account = Session.make({ platform: "tiktok" });

/**
 * Maps and reads TikTok through a signed-in browser session.
 *
 * **Example** (Provide TikTok to a program)
 *
 * ```ts import.meta.vitest name="Provide TikTok to a program"
 * import { layer } from "@/core/sites/tiktok"
 *
 * const site = layer()
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const layer = (options: Options = Options.make({})): Layer.Layer<TikTokMapper | TikTokReader, never, Sessions> =>
  Layer.merge(
    Layer.effect(TikTokMapper, mapper(rule(options), account)),
    Layer.effect(TikTokReader, reader(rule(options), account))
  );

/**
 * **Example** (Find where a TikTok sign-in begins)
 *
 * ```ts import.meta.vitest name="Find where a TikTok sign-in begins"
 * import { installed } from "@/core/sites/tiktok"
 *
 * installed().entry.href // => "https://www.tiktok.com/"
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const installed = (options: Options = Options.make({})): Installed =>
  Installed.make({ platform: "tiktok", entry: new URL(options.entry, at(options)) });
