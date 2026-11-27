/**
 * Site-neutral posts, gallery items, profiles and follow connections, each
 * identified by the locator its URL decodes to.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema/LiteralKit";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Equivalence from "effect/Equivalence";
import { pipe } from "effect/Function";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as S from "effect/Schema";
import * as T from "effect/SchemaTransformation";
import * as Str from "effect/String";
import * as Tuple from "effect/Tuple";
import {
  CollectionLocatorFromUrl,
  Locator,
  LocatorFromUrl,
  landing,
  MappedItem,
  Platform,
  PostLocatorFromUrl,
} from "./locator.ts";
import type { CollectionLocator } from "./locator.ts";

const $I = $SocialMapperId.create("core/content");

const absent = <Schema extends S.Top>(schema: Schema, description: string) =>
  schema.pipe(S.OptionFromOptionalKey, S.annotateKey({ description }), S.withConstructorDefault(Effect.succeedNone));

const listed = <Schema extends S.Top>(schema: Schema, description: string) =>
  S.Array(schema).pipe(
    S.annotateKey({ description }),
    S.withDecodingDefaultTypeKey(Effect.succeed([])),
    S.withConstructorDefault(Effect.succeed([]))
  );

const SiteId = S.NonEmptyString.pipe(
  $I.annoteSchema("SiteId", {
    description: "Identifier a site assigns, kept as text because several sites exceed the safe integer range.",
  })
);

declare namespace SiteId {
  export type Encoded = string;
}

const Handle = S.NonEmptyString.pipe(
  $I.annoteSchema("Handle", {
    description: "Name an account chose for its URL, without a leading @; the owner can change it.",
  })
);

declare namespace Handle {
  export type Encoded = string;
}

const AccountBy = LiteralKit(["id", "handle"]).pipe(
  $I.annoteSchema("AccountBy", { description: "Strongest identifier a payload gives for an account." })
);

const displayName = absent(S.String, "Display name shown beside the handle.");

/**
 * @category models
 * @since 0.0.0
 */
export class AccountById extends S.Opaque<
  AccountById,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({
    by: S.tag("id"),
    id: SiteId,
    handle: absent(Handle, "Current URL name, when the payload also gives it."),
    name: displayName,
  }).pipe($I.annoteSchema("AccountById", { description: "An account known by an identifier that survives a rename." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace AccountById {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly by: "id";
    readonly handle?: Handle.Encoded;
    readonly id: SiteId.Encoded;
    readonly name?: string;
  }
}

/**
 * @category models
 * @since 0.0.0
 */
export class AccountByHandle extends S.Opaque<
  AccountByHandle,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ by: S.tag("handle"), handle: Handle, name: displayName }).pipe(
    $I.annoteSchema("AccountByHandle", { description: "An account known only by a URL name its owner can change." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace AccountByHandle {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly by: "handle";
    readonly handle: Handle.Encoded;
    readonly name?: string;
  }
}

/**
 * **Details**
 *
 * Two `id` references name the same account when their ids agree, whatever
 * their handles say. A `handle` reference is only as stable as the name. The
 * platform comes from the post or profile that holds the reference: no site
 * tags or mentions an account of another site.
 *
 * **Example** (Read the handle of either kind of reference)
 *
 * ```ts import.meta.vitest name="Read the handle of either kind of reference"
 * import { Account, handleOf } from "@/core/content"
 * import * as O from "effect/Option"
 *
 * handleOf(Account.cases.handle.make({ handle: "jack" })) // => O.some("jack")
 * handleOf(Account.cases.id.make({ id: "12" })) // => O.none()
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const Account = AccountBy.mapMembers(() => Tuple.make(AccountById, AccountByHandle)).pipe(
  S.toTaggedUnion("by"),
  $I.annoteSchema("Account", {
    description: "Reference to an account on the site of the enclosing value, discriminated by `by`.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Account = typeof Account.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Account {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = AccountById.Encoded | AccountByHandle.Encoded;
}

/**
 * The URL name of an account, when its reference carries one.
 *
 * **Example** (Read a handle from an id reference)
 *
 * ```ts import.meta.vitest name="Read a handle from an id reference"
 * import { Account, handleOf } from "@/core/content"
 * import * as O from "effect/Option"
 *
 * handleOf(Account.cases.id.make({ id: "12", handle: O.some("jack") })) // => O.some("jack")
 * ```
 *
 * @category getters
 * @since 0.0.0
 */
export const handleOf: (account: Account) => O.Option<string> = Account.match({
  id: ({ handle }) => handle,
  handle: ({ handle }) => O.some(handle),
});

const Offset = S.Int.check(S.isGreaterThanOrEqualTo(0)).pipe(
  $I.annoteSchema("Offset", { description: "UTF-16 code unit offset into a text." })
);

/**
 * @category models
 * @since 0.0.0
 */
export class Span extends S.Opaque<Span, { readonly brand: unique symbol }>()(
  S.Struct({ start: Offset, end: Offset })
    .check(
      S.makeFilter(
        ({ start, end }) => start < end,
        $I.annote("SpanNonEmpty", {
          title: "Non-empty span",
          description: "A span covers at least one code unit.",
          message: "Expected the end of a span after its start.",
        })
      )
    )
    .pipe($I.annoteSchema("Span", { description: "Half-open range of a text that an entity occupies." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Span {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly end: number;
    readonly start: number;
  }
}

const span = absent(
  Span,
  "Where the entity sits in the text, when the site reports ranges or the reader derived them."
);

const TextEntityKind = LiteralKit(["mention", "hashtag", "link"]).pipe(
  $I.annoteSchema("TextEntityKind", { description: "What a marked part of a text refers to." })
);

/**
 * @category models
 * @since 0.0.0
 */
export class Mention extends S.Opaque<Mention, { readonly brand: unique symbol }>()(
  S.Struct({ kind: S.tag("mention"), account: Account, span }).pipe(
    $I.annoteSchema("Mention", { description: "An account named in a text." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Mention {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly account: Account.Encoded;
    readonly kind: "mention";
    readonly span?: Span.Encoded;
  }
}

/**
 * @category models
 * @since 0.0.0
 */
export class Hashtag extends S.Opaque<Hashtag, { readonly brand: unique symbol }>()(
  S.Struct({ kind: S.tag("hashtag"), tag: S.NonEmptyString, span }).pipe(
    $I.annoteSchema("Hashtag", { description: "A hashtag in a text, without its leading #." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Hashtag {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly kind: "hashtag";
    readonly span?: Span.Encoded;
    readonly tag: string;
  }
}

/**
 * @category models
 * @since 0.0.0
 */
export class Link extends S.Opaque<Link, { readonly brand: unique symbol }>()(
  S.Struct({ kind: S.tag("link"), url: S.URLFromString, span }).pipe(
    $I.annoteSchema("Link", { description: "A URL in a text, expanded from any shortener the site applied." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Link {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly kind: "link";
    readonly span?: Span.Encoded;
    readonly url: string;
  }
}

/**
 * **Example** (Mark a hashtag)
 *
 * ```ts import.meta.vitest name="Mark a hashtag"
 * import { TextEntity } from "@/core/content"
 *
 * const entity = TextEntity.cases.hashtag.make({ tag: "sunset" })
 * TextEntity.guards.hashtag(entity) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const TextEntity = TextEntityKind.mapMembers(() => Tuple.make(Mention, Hashtag, Link)).pipe(
  S.toTaggedUnion("kind"),
  $I.annoteSchema("TextEntity", { description: "A mention, hashtag or link inside a text, discriminated by `kind`." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type TextEntity = typeof TextEntity.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace TextEntity {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = Mention.Encoded | Hashtag.Encoded | Link.Encoded;
}

/**
 * **Details**
 *
 * Sites disagree on whether entities are data. X, TikTok and Facebook send
 * ranges; Instagram and Threads send raw text only; OnlyFans, Fansly and
 * Pinterest list mentioned accounts without saying where. One shape holds all
 * three: the entity is always present and its span is optional.
 *
 * **Example** (Read a caption with a mention)
 *
 * ```ts import.meta.vitest name="Read a caption with a mention"
 * import { RichText } from "@/core/content"
 * import * as A from "effect/Array"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const caption = S.decodeUnknownOption(RichText)({
 *   text: "with @jack",
 *   entities: [{ kind: "mention", account: { by: "handle", handle: "jack" }, span: { start: 5, end: 10 } }],
 * })
 * O.map(caption, (text) => A.length(RichText.mentions(text))) // => O.some(1)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class RichText extends S.Opaque<
  RichText,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({
    text: S.String,
    entities: listed(TextEntity, "Mentions, hashtags and links found in the text."),
  })
    .check(
      S.makeFilter(
        ({ text, entities }) =>
          A.every(entities, (entity) =>
            pipe(
              entity.span,
              O.map(({ end }) => end <= Str.length(text)),
              O.getOrElse(() => true)
            )
          ),
        $I.annote("SpansWithinText", {
          title: "Spans within the text",
          description: "No entity span reaches past the end of the text.",
          message: "Expected every span to end inside the text.",
        })
      )
    )
    .pipe($I.annoteSchema("RichText", { description: "A caption, description or biography and what it refers to." }))
) {
  /**
   * Accounts a text mentions, in the order the site listed them.
   *
   * **Example** (List the accounts a caption mentions)
   *
   * ```ts import.meta.vitest name="List the accounts a caption mentions"
   * import { Account, RichText, TextEntity, handleOf } from "@/core/content"
   * import * as A from "effect/Array"
   * import * as O from "effect/Option"
   *
   * const jack = Account.cases.handle.make({ handle: "jack" })
   * const text = RichText.make({ text: "with @jack", entities: [TextEntity.cases.mention.make({ account: jack })] })
   * A.map(RichText.mentions(text), handleOf) // => [O.some("jack")]
   * ```
   *
   * @category getters
   * @since 0.0.0
   */
  static readonly mentions = (text: RichText): ReadonlyArray<Account> =>
    A.map(A.filter(text.entities, TextEntity.guards.mention), ({ account }) => account);

  /**
   * Hashtags a text carries, without their leading #.
   *
   * **Example** (List the hashtags of a caption)
   *
   * ```ts import.meta.vitest name="List the hashtags of a caption"
   * import { RichText, TextEntity } from "@/core/content"
   *
   * const text = RichText.make({ text: "#sunset", entities: [TextEntity.cases.hashtag.make({ tag: "sunset" })] })
   * RichText.hashtags(text) // => ["sunset"]
   * ```
   *
   * @category getters
   * @since 0.0.0
   */
  static readonly hashtags = (text: RichText): ReadonlyArray<string> =>
    A.map(A.filter(text.entities, TextEntity.guards.hashtag), ({ tag }) => tag);

  /**
   * Posts and accounts of supported sites that a text links to.
   *
   * **Details**
   *
   * A link to other material stays a plain link entity. Whether it names a
   * post is derived by decoding its URL, so the text never stores the same fact
   * twice.
   *
   * **Example** (Find a linked status in a caption)
   *
   * ```ts import.meta.vitest name="Find a linked status in a caption"
   * import { RichText } from "@/core/content"
   * import * as A from "effect/Array"
   * import * as O from "effect/Option"
   * import * as S from "effect/Schema"
   *
   * const text = S.decodeUnknownOption(RichText)({
   *   text: "see the original",
   *   entities: [
   *     { kind: "link", url: "https://twitter.com/jack/status/20?s=20" },
   *     { kind: "link", url: "https://example.org/essay" },
   *   ],
   * })
   * O.map(text, (t) => A.map(RichText.linked(t), ({ platform }) => platform)) // => O.some(["x"])
   * ```
   *
   * @category getters
   * @since 0.0.0
   */
  static readonly linked = (text: RichText): ReadonlyArray<Locator> =>
    pipe(
      A.filter(text.entities, TextEntity.guards.link),
      A.flatMap(({ url }) => A.fromOption(locatorOf(url.href)))
    );
}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace RichText {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly entities?: ReadonlyArray<TextEntity.Encoded>;
    readonly text: string;
  }
}

const Marks =
  /(?<url>https?:\/\/(?:(?![,;|]https?:\/\/)[^\s<>"])*[^\s<>".,;:!?)\]}'])|(?<![\p{L}\p{N}_.@#/])(?<www>www\.(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s<>"]*[^\s<>".,;:!?)\]}'])?)|(?<![\p{L}\p{N}_.@#/])(?<bare>(?:[a-z0-9-]+\.)+[a-z]{2,}\/[^\s<>"]*[^\s<>".,;:!?)\]}'])|(?:(?<![\p{L}\p{N}_&/])|(?<=(?<![\p{L}\p{N}_&/])(?:#[\p{L}\p{N}_]+)+))#(?<tag>[\p{L}\p{N}_]*[\p{L}_][\p{L}\p{N}_]*)|(?<![\p{L}\p{N}_./])@(?<handle>[A-Za-z0-9_]+(?:[.-][A-Za-z0-9_]+)*)(?![A-Za-z0-9_@])/giu;

const TopLevelDomain = LiteralKit([
  "com",
  "net",
  "org",
  "io",
  "co",
  "me",
  "ee",
  "ly",
  "gg",
  "tv",
  "app",
  "ai",
  "link",
  "bio",
  "to",
  "be",
  "it",
  "uk",
  "us",
  "ca",
  "de",
  "fr",
  "es",
  "ru",
  "jp",
  "au",
  "br",
  "in",
  "nl",
  "se",
  "no",
  "fi",
  "pl",
  "ch",
  "at",
  "mx",
  "kr",
  "cn",
  "tw",
  "hk",
  "sg",
  "nz",
  "za",
  "ie",
  "pt",
  "gr",
  "tr",
  "ua",
  "cz",
  "dk",
  "il",
  "ar",
  "cl",
  "id",
  "th",
  "vn",
  "ph",
  "my",
  "is",
  "xyz",
  "site",
  "online",
  "shop",
  "store",
  "club",
  "page",
  "dev",
  "info",
  "biz",
  "fans",
  "live",
  "fm",
  "cc",
  "la",
  "vip",
  "top",
  "one",
  "art",
  "blog",
  "social",
  "gl",
  "im",
  "st",
  "sh",
  "so",
  "ms",
  "ws",
  "ag",
  "ac",
  "pro",
  "tech",
  "world",
  "today",
  "news",
  "media",
  "studio",
  "design",
  "space",
  "zone",
  "life",
  "love",
  "fun",
]).pipe(
  $I.annoteSchema("TopLevelDomain", {
    description: "Top-level domains common enough in biographies to read a host without a scheme as a link.",
  })
);

const hasKnownDomain = (bare: string): boolean =>
  pipe(
    Str.split("/")(bare),
    A.head,
    O.flatMap((host) => A.last(Str.split(".")(Str.toLowerCase(host)))),
    O.exists(S.is(TopLevelDomain))
  );

const isUrlText = S.is(S.URLFromString.pipe(S.toEncoded));

const markOf = (match: RegExpMatchArray): O.Option<TextEntity.Encoded> =>
  O.flatMap(O.fromNullishOr(match.index), (start) => {
    const span = { start, end: start + Str.length(match[0]) };
    const group = (name: string) => O.flatMap(O.fromNullishOr(match.groups), (groups) => O.fromNullishOr(groups[name]));
    return O.firstSomeOf<TextEntity.Encoded>([
      pipe(
        group("url"),
        O.orElse(() =>
          pipe(
            group("www"),
            O.orElse(() => O.filter(group("bare"), hasKnownDomain)),
            O.map((host) => `https://${host}`)
          )
        ),
        O.filter(isUrlText),
        O.map((url) => ({ kind: "link", url, span }))
      ),
      O.map(group("tag"), (tag) => ({ kind: "hashtag", tag, span })),
      O.map(group("handle"), (handle) => ({
        kind: "mention",
        account: { by: "handle", handle },
        span,
      })),
    ]);
  });

/**
 * **Details**
 *
 * Most sites send a biography as bare text: Instagram, Threads, TikTok,
 * Snapchat, VSCO, OnlyFans and Fansly mark nothing in it. A reader names
 * that wire field with this codec and receives the same {@link RichText} a
 * site with entity data yields, every entity carrying the span it was found
 * at. Encoding prints the text alone, since the entities are derived from it.
 *
 * A link is an `http(s)` URL, a host beginning `www.`, or a bare host on a
 * common top-level domain followed by a path (`linktr.ee/jack`); the last two
 * are read as `https`. A hashtag needs one letter, so `#1` stays text, and
 * hashtags written without a space between them (`#a#b`) are each found. A
 * mention becomes a handle reference on the site of the enclosing value.
 *
 * **Gotchas**
 *
 * The mention rule is the widest any supported site allows: letters, digits,
 * `_`, and single inner `.` or `-`. An address of another network
 * (`@jack@mastodon.social`) is no mention and stays text. Where a site sends
 * its own entities, as X does for a profile description, decode those and
 * leave this codec out. A bare host without a path (`example.org`) or on an
 * uncommon top-level domain (`Mr.Smith/Jones`) is left as text, because
 * abbreviations and names read the same way.
 *
 * **Example** (Find what a bare biography refers to)
 *
 * ```ts import.meta.vitest name="Find what a bare biography refers to"
 * import { RichTextFromString, RichText } from "@/core/content"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const bio = S.decodeUnknownOption(RichTextFromString)("#vanlife with @jack, more at linktr.ee/jack")
 * O.map(bio, RichText.hashtags) // => O.some(["vanlife"])
 * ```
 *
 * @category codecs
 * @since 0.0.0
 */
export const RichTextFromString = S.String.pipe(
  S.decodeTo(
    RichText,
    T.transform({
      decode: (text): RichText.Encoded => ({
        text,
        entities: A.flatMap(A.fromIterable(Str.matchAll(Marks)(text)), (match) => A.fromOption(markOf(match))),
      }),
      encode: ({ text }) => text,
    })
  ),
  $I.annoteSchema("RichTextFromString", {
    description: "Reads bare text as rich text by finding its links, hashtags and mentions, and prints the text back.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type RichTextFromString = typeof RichTextFromString.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace RichTextFromString {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = string;
}

const plain = RichText.pipe(
  S.withDecodingDefaultTypeKey(Effect.sync(() => RichText.make({ text: "" }))),
  S.withConstructorDefault(Effect.sync(() => RichText.make({ text: "" })))
);

const Taxonomy = LiteralKit(["tag", "niche", "flair", "topic"]).pipe(
  $I.annoteSchema("Taxonomy", {
    description: "Vocabulary a label belongs to when the site keeps it apart from the text.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export class TagLabel extends S.Opaque<TagLabel, { readonly brand: unique symbol }>()(
  S.Struct({ taxonomy: S.tag("tag"), name: S.NonEmptyString }).pipe(
    $I.annoteSchema("TagLabel", { description: "A free-form keyword the author or site attached." })
  )
) {}

/**
 * @category models
 * @since 0.0.0
 */
export class NicheLabel extends S.Opaque<
  NicheLabel,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ taxonomy: S.tag("niche"), name: S.NonEmptyString }).pipe(
    $I.annoteSchema("NicheLabel", { description: "A curated category the site files the post under." })
  )
) {}

/**
 * @category models
 * @since 0.0.0
 */
export class FlairLabel extends S.Opaque<
  FlairLabel,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ taxonomy: S.tag("flair"), name: S.NonEmptyString }).pipe(
    $I.annoteSchema("FlairLabel", { description: "A label chosen from those a community defines." })
  )
) {}

/**
 * @category models
 * @since 0.0.0
 */
export class TopicLabel extends S.Opaque<
  TopicLabel,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ taxonomy: S.tag("topic"), name: S.NonEmptyString }).pipe(
    $I.annoteSchema("TopicLabel", { description: "The single subject a post declares." })
  )
) {}

/**
 * **Details**
 *
 * A label is classification the site stores outside the caption: RedGifs tags
 * and niches, Reddit flair, a Threads topic, YouTube keywords. A hashtag
 * written in the caption is a {@link TextEntity} instead.
 *
 * **Example** (Label a clip with a niche)
 *
 * ```ts import.meta.vitest name="Label a clip with a niche"
 * import { Label } from "@/core/content"
 *
 * const label = Label.cases.niche.make({ name: "Sunsets" })
 * Label.isAnyOf(["niche", "topic"])(label) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const Label = Taxonomy.mapMembers(() => Tuple.make(TagLabel, NicheLabel, FlairLabel, TopicLabel)).pipe(
  S.toTaggedUnion("taxonomy"),
  $I.annoteSchema("Label", {
    description: "One classification a site attaches to a post outside its text, discriminated by `taxonomy`.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Label = typeof Label.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Label {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly name: string;
    readonly taxonomy: "tag" | "niche" | "flair" | "topic";
  }
}

const Pixels = S.Int.check(S.isGreaterThan(0)).pipe(
  $I.annoteSchema("Pixels", { description: "A positive length in pixels." })
);

/**
 * **Details**
 *
 * Most sites sign media URLs and let them expire, so a rendition is a cache
 * entry and never an identity. `label` keeps whatever the site calls the
 * variant (`hd`, `236x`, `thumb`, `_400x400`) for sites that name sizes
 * instead of measuring them.
 *
 * **Example** (Record one size of an image)
 *
 * ```ts import.meta.vitest name="Record one size of an image"
 * import { Rendition } from "@/core/content"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const rendition = S.decodeUnknownOption(Rendition)({ url: "https://cdn.example/a.jpg", width: 1080 })
 * O.flatMap(rendition, ({ width }) => width) // => O.some(1080)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Rendition extends S.Opaque<
  Rendition,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({
    url: S.URLFromString,
    width: absent(Pixels, "Width of this variant, when the site reports it."),
    height: absent(Pixels, "Height of this variant, when the site reports it."),
    label: absent(S.NonEmptyString, "Name the site gives this variant."),
    expiresAt: absent(S.DateTimeUtcFromMillis, "Instant a signed URL stops working."),
  }).pipe($I.annoteSchema("Rendition", { description: "One downloadable variant of an image or video." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Rendition {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly expiresAt?: number;
    readonly height?: number;
    readonly label?: string;
    readonly url: string;
    readonly width?: number;
  }
}

/**
 * **Example** (Pick the largest profile picture)
 *
 * ```ts import.meta.vitest name="Pick the largest profile picture"
 * import { Picture } from "@/core/content"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const avatar = S.decodeUnknownOption(Picture)({
 *   renditions: [
 *     { url: "https://cdn.example/a_normal.jpg", width: 48 },
 *     { url: "https://cdn.example/a_400x400.jpg", width: 400 },
 *   ],
 * })
 * O.map(avatar, (picture) => Picture.largest(picture).url.href) // => O.some("https://cdn.example/a_400x400.jpg")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Picture extends S.Opaque<
  Picture,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ renditions: S.NonEmptyArray(Rendition) }).pipe(
    $I.annoteSchema("Picture", {
      description: "A still image that stands for something else: a profile picture, a banner or a video poster.",
    })
  )
) {
  /**
   * The rendition with the greatest reported width.
   *
   * **Gotchas**
   *
   * A rendition without a width ranks below every measured one, so a site that
   * only labels its sizes yields the first rendition it listed.
   *
   * **Example** (Choose among measured sizes)
   *
   * ```ts import.meta.vitest name="Choose among measured sizes"
   * import { Picture } from "@/core/content"
   * import * as O from "effect/Option"
   * import * as S from "effect/Schema"
   *
   * const picture = S.decodeUnknownOption(Picture)({
   *   renditions: [{ url: "https://cdn.example/s.jpg", width: 150 }, { url: "https://cdn.example/l.jpg", width: 320 }],
   * })
   * O.flatMap(picture, (p) => Picture.largest(p).width) // => O.some(320)
   * ```
   *
   * @category getters
   * @since 0.0.0
   */
  static readonly largest = (picture: Picture): Rendition => A.max(picture.renditions, widest);
}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Picture {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly renditions: readonly [Rendition.Encoded, ...Array<Rendition.Encoded>];
  }
}

const widest = Order.mapInput(Order.Number, ({ width }: Rendition) => O.getOrElse(width, () => 0));

const Unit = S.Finite.check(S.isBetween({ minimum: 0, maximum: 1 })).pipe(
  $I.annoteSchema("Unit", { description: "Fraction of a width or height, from 0 at the left or top edge to 1." })
);

/**
 * @category models
 * @since 0.0.0
 */
export class Point extends S.Opaque<Point, { readonly brand: unique symbol }>()(
  S.Struct({ x: Unit, y: Unit }).pipe(
    $I.annoteSchema("Point", { description: "Position on a media item, independent of its pixel size." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Point {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly x: number;
    readonly y: number;
  }
}

/**
 * **Details**
 *
 * A tag belongs to one gallery item, never to the post: Instagram pins each
 * tag to a point on one carousel child, and X lists tagged accounts per photo
 * without a position.
 *
 * **Example** (Tag an account at a point)
 *
 * ```ts import.meta.vitest name="Tag an account at a point"
 * import { PersonTag } from "@/core/content"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const tag = S.decodeUnknownOption(PersonTag)({ account: { by: "handle", handle: "jack" }, position: { x: 0.5, y: 0.25 } })
 * O.isSome(O.flatMap(tag, ({ position }) => position)) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PersonTag extends S.Opaque<
  PersonTag,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({
    account: Account,
    position: absent(Point, "Where on the item the tag is pinned, on sites that position tags."),
  }).pipe($I.annoteSchema("PersonTag", { description: "An account tagged on one media item." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace PersonTag {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly account: Account.Encoded;
    readonly position?: Point.Encoded;
  }
}

const MediaKind = LiteralKit(["image", "video"]).pipe(
  $I.annoteSchema("MediaKind", { description: "Whether a gallery item is a still image or a video." })
);

const AccessKind = LiteralKit(["full", "preview", "locked"]).pipe(
  $I.annoteSchema("AccessKind", {
    description: "How much of an item the viewer may fetch: all of it, a free preview, or nothing.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export class FullAccess extends S.Opaque<
  FullAccess,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({
    kind: S.tag("full"),
    renditions: listed(Rendition, "Variants of the original."),
  }).pipe($I.annoteSchema("FullAccess", { description: "The viewer may fetch the original." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace FullAccess {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly kind: "full";
    readonly renditions?: ReadonlyArray<Rendition.Encoded>;
  }
}

/**
 * @category models
 * @since 0.0.0
 */
export class PreviewAccess extends S.Opaque<
  PreviewAccess,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({
    kind: S.tag("preview"),
    renditions: listed(Rendition, "Variants of the free preview."),
  }).pipe(
    $I.annoteSchema("PreviewAccess", {
      description: "A paywall withholds the original and the viewer may fetch a preview of it.",
    })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace PreviewAccess {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly kind: "preview";
    readonly renditions?: ReadonlyArray<Rendition.Encoded>;
  }
}

/**
 * @category models
 * @since 0.0.0
 */
export class LockedAccess extends S.Opaque<
  LockedAccess,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ kind: S.tag("locked") }).pipe(
    $I.annoteSchema("LockedAccess", { description: "A paywall withholds the item and nothing of it can be fetched." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace LockedAccess {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly kind: "locked";
  }
}

/**
 * **Details**
 *
 * Only the variants that can be fetched have renditions, so a locked item
 * with a download URL cannot be written down.
 *
 * **Example** (List what a viewer may fetch)
 *
 * ```ts import.meta.vitest name="List what a viewer may fetch"
 * import { Access, Media, fetchable } from "@/core/content"
 * import * as A from "effect/Array"
 *
 * const item = Media.cases.video.make({ access: Access.cases.locked.make({}) })
 * A.length(fetchable(item)) // => 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const Access = AccessKind.mapMembers(() => Tuple.make(FullAccess, PreviewAccess, LockedAccess)).pipe(
  S.toTaggedUnion("kind"),
  $I.annoteSchema("Access", {
    description: "What of a media item the current viewer may fetch, discriminated by `kind`.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Access = typeof Access.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Access {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = FullAccess.Encoded | PreviewAccess.Encoded | LockedAccess.Encoded;
}

const open = Effect.sync(() => Access.cases.full.make({}));

const itemFields = {
  id: absent(SiteId, "Identifier of this item apart from its post."),
  access: Access.pipe(
    S.annotateKey({ description: "What a paywall leaves the viewer of the item." }),
    S.withDecodingDefaultTypeKey(open),
    S.withConstructorDefault(open)
  ),
  width: absent(Pixels, "Width of the original."),
  height: absent(Pixels, "Height of the original."),
  alt: absent(S.String, "Description for readers who cannot see the item."),
  caption: absent(RichText, "Text of this item alone, on sites that caption items separately."),
  link: absent(S.URLFromString, "Outbound URL attached to this item alone."),
  tags: listed(PersonTag, "Accounts tagged on this item."),
};

interface ItemEncoded {
  readonly access?: Access.Encoded;
  readonly alt?: string;
  readonly caption?: RichText.Encoded;
  readonly height?: number;
  readonly id?: SiteId.Encoded;
  readonly link?: string;
  readonly tags?: ReadonlyArray<PersonTag.Encoded>;
  readonly width?: number;
}

/**
 * @category models
 * @since 0.0.0
 */
export class Image extends S.Opaque<Image, { readonly brand: unique symbol }>()(
  S.Struct({ kind: S.tag("image"), ...itemFields }).pipe(
    $I.annoteSchema("Image", { description: "A still image in a post." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Image {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded extends ItemEncoded {
    readonly kind: "image";
  }
}

/**
 * @category models
 * @since 0.0.0
 */
export class Video extends S.Opaque<Video, { readonly brand: unique symbol }>()(
  S.Struct({
    kind: S.tag("video"),
    ...itemFields,
    duration: absent(S.DurationFromMillis, "Running time."),
    poster: absent(Picture, "Still shown before playback."),
  }).pipe($I.annoteSchema("Video", { description: "A video in a post." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Video {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded extends ItemEncoded {
    readonly duration?: number;
    readonly kind: "video";
    readonly poster?: Picture.Encoded;
  }
}

/**
 * **Details**
 *
 * A post is an ordered list of these. Each item owns its dimensions, alt
 * text, tags and, on some sites, its own caption and link, while the post
 * owns the shared caption and hashtags.
 *
 * **Example** (Describe a paywalled video)
 *
 * ```ts import.meta.vitest name="Describe a paywalled video"
 * import { Access, Media } from "@/core/content"
 *
 * const item = Media.cases.video.make({ access: Access.cases.locked.make({}) })
 * const described = Media.match(item, {
 *   image: () => "image",
 *   video: ({ access }) =>
 *     Access.match(access, {
 *       full: () => "video",
 *       preview: () => "preview of a video",
 *       locked: () => "locked video",
 *     }),
 * })
 * described // => "locked video"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const Media = MediaKind.mapMembers(() => Tuple.make(Image, Video)).pipe(
  S.toTaggedUnion("kind"),
  $I.annoteSchema("Media", { description: "One item of a post's gallery, discriminated by `kind`." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Media = typeof Media.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Media {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = Image.Encoded | Video.Encoded;
}

/**
 * Variants of a gallery item the current viewer may fetch: the original, a
 * preview of it, or none when the item is locked.
 *
 * **Example** (Fetch only what a paywall leaves)
 *
 * ```ts import.meta.vitest name="Fetch only what a paywall leaves"
 * import { Media, fetchable } from "@/core/content"
 * import * as A from "effect/Array"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const item = S.decodeUnknownOption(Media)({
 *   kind: "image",
 *   access: { kind: "preview", renditions: [{ url: "https://cdn.example/blurred.jpg" }] },
 * })
 * O.map(item, (media) => A.length(fetchable(media))) // => O.some(1)
 * ```
 *
 * @category getters
 * @since 0.0.0
 */
export const fetchable = ({ access }: Media): ReadonlyArray<Rendition> =>
  Access.match(access, {
    full: ({ renditions }) => renditions,
    preview: ({ renditions }) => renditions,
    locked: () => A.empty(),
  });

const TallyKind = LiteralKit(["exact", "rounded", "hidden"]).pipe(
  $I.annoteSchema("TallyKind", {
    description: "Whether a site reported a count in full, abbreviated it, or withheld it.",
  })
);

const Count = S.Int.check(S.isGreaterThanOrEqualTo(0)).pipe(
  $I.annoteSchema("Count", { description: "A whole number of accounts, posts or reactions." })
);

/**
 * @category models
 * @since 0.0.0
 */
export class ExactTally extends S.Opaque<
  ExactTally,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ kind: S.tag("exact"), count: Count }).pipe(
    $I.annoteSchema("ExactTally", { description: "A count the site reported in full." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace ExactTally {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly count: number;
    readonly kind: "exact";
  }
}

/**
 * @category models
 * @since 0.0.0
 */
export class RoundedTally extends S.Opaque<
  RoundedTally,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ kind: S.tag("rounded"), count: Count }).pipe(
    $I.annoteSchema("RoundedTally", {
      description: "A count the site abbreviated, such as 1.4K, expanded to the nearest whole number.",
    })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace RoundedTally {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly count: number;
    readonly kind: "rounded";
  }
}

/**
 * @category models
 * @since 0.0.0
 */
export class HiddenTally extends S.Opaque<
  HiddenTally,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ kind: S.tag("hidden") }).pipe(
    $I.annoteSchema("HiddenTally", { description: "A count the site keeps but the account or site withholds." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace HiddenTally {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly kind: "hidden";
  }
}

/**
 * **Details**
 *
 * `hidden` is a count that exists and is withheld, as when a creator turns
 * off a subscriber count. A site that has no such figure at all leaves the
 * tally absent on the enclosing value.
 *
 * **Example** (Tell an abbreviated count from a withheld one)
 *
 * ```ts import.meta.vitest name="Tell an abbreviated count from a withheld one"
 * import { Tally, counted } from "@/core/content"
 * import * as O from "effect/Option"
 *
 * counted(Tally.cases.rounded.make({ count: 1400 })) // => O.some(1400)
 * counted(Tally.cases.hidden.make({})) // => O.none()
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const Tally = TallyKind.mapMembers(() => Tuple.make(ExactTally, RoundedTally, HiddenTally)).pipe(
  S.toTaggedUnion("kind"),
  $I.annoteSchema("Tally", {
    description: "A count a site publishes about a post or an account, discriminated by `kind`.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Tally = typeof Tally.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Tally {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = ExactTally.Encoded | RoundedTally.Encoded | HiddenTally.Encoded;
}

/**
 * The number a tally reports, when the site shows one.
 *
 * **Example** (Read an exact count)
 *
 * ```ts import.meta.vitest name="Read an exact count"
 * import { Tally, counted } from "@/core/content"
 * import * as O from "effect/Option"
 *
 * counted(Tally.cases.exact.make({ count: 20 })) // => O.some(20)
 * ```
 *
 * @category getters
 * @since 0.0.0
 */
export const counted: (tally: Tally) => O.Option<number> = Tally.match({
  exact: ({ count }) => O.some(count),
  rounded: ({ count }) => O.some(count),
  hidden: () => O.none(),
});

/**
 * **Details**
 *
 * An absent tally means the site has no such figure. A figure it keeps but
 * withholds is a `hidden` tally. Neither is zero.
 *
 * **Example** (Record only what a site shows)
 *
 * ```ts import.meta.vitest name="Record only what a site shows"
 * import { Engagement, Tally } from "@/core/content"
 * import * as O from "effect/Option"
 *
 * const shown = Engagement.make({ likes: Tally.cases.exact.makeOption({ count: 12 }) })
 * O.isNone(shown.views) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Engagement extends S.Opaque<
  Engagement,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({
    likes: absent(Tally, "Likes, upvotes or hearts."),
    comments: absent(Tally, "Comments or replies."),
    shares: absent(Tally, "Reposts, repins or reshares."),
    views: absent(Tally, "Views or plays."),
    saves: absent(Tally, "Bookmarks or saves."),
  }).pipe($I.annoteSchema("Engagement", { description: "Audience reaction counts a site publishes for a post." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Engagement {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly comments?: Tally.Encoded;
    readonly likes?: Tally.Encoded;
    readonly saves?: Tally.Encoded;
    readonly shares?: Tally.Encoded;
    readonly views?: Tally.Encoded;
  }
}

/**
 * @category models
 * @since 0.0.0
 */
export class PostByLocator extends S.Opaque<
  PostByLocator,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ by: S.tag("locator"), locator: PostLocatorFromUrl }).pipe(
    $I.annoteSchema("PostByLocator", { description: "Another post whose URL the payload makes known." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace PostByLocator {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly by: "locator";
    readonly locator: PostLocatorFromUrl.Encoded;
  }
}

/**
 * @category models
 * @since 0.0.0
 */
export class PostById extends S.Opaque<PostById, { readonly brand: unique symbol }>()(
  S.Struct({ by: S.tag("id"), id: SiteId }).pipe(
    $I.annoteSchema("PostById", {
      description: "Another post of the same site known only by an identifier that prints no URL.",
    })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace PostById {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly by: "id";
    readonly id: SiteId.Encoded;
  }
}

const PostPointer = S.Union([PostByLocator, PostById]).pipe(
  S.toTaggedUnion("by"),
  $I.annoteSchema("PostPointer", { description: "How a payload names another post, discriminated by `by`." })
);

declare namespace PostPointer {
  export type Encoded = PostByLocator.Encoded | PostById.Encoded;
}

const Relation = LiteralKit(["reply", "quote", "repost", "crosspost", "remix"]).pipe(
  $I.annoteSchema("Relation", {
    description:
      "How a post builds on another: answers it, quotes it, repeats it, files it elsewhere, or reuses its media.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export class Reply extends S.Opaque<Reply, { readonly brand: unique symbol }>()(
  S.Struct({ relation: S.tag("reply"), post: PostPointer }).pipe(
    $I.annoteSchema("Reply", { description: "A post that answers another." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Reply {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly post: PostPointer.Encoded;
    readonly relation: "reply";
  }
}

/**
 * @category models
 * @since 0.0.0
 */
export class Quote extends S.Opaque<Quote, { readonly brand: unique symbol }>()(
  S.Struct({ relation: S.tag("quote"), post: PostPointer }).pipe(
    $I.annoteSchema("Quote", { description: "A post that shows another beneath its own text." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Quote {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly post: PostPointer.Encoded;
    readonly relation: "quote";
  }
}

/**
 * @category models
 * @since 0.0.0
 */
export class Repost extends S.Opaque<Repost, { readonly brand: unique symbol }>()(
  S.Struct({ relation: S.tag("repost"), post: PostPointer }).pipe(
    $I.annoteSchema("Repost", { description: "A post that repeats another without adding text." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Repost {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly post: PostPointer.Encoded;
    readonly relation: "repost";
  }
}

/**
 * @category models
 * @since 0.0.0
 */
export class Crosspost extends S.Opaque<
  Crosspost,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ relation: S.tag("crosspost"), post: PostPointer }).pipe(
    $I.annoteSchema("Crosspost", { description: "A post that files another in a different community." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Crosspost {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly post: PostPointer.Encoded;
    readonly relation: "crosspost";
  }
}

/**
 * @category models
 * @since 0.0.0
 */
export class Remix extends S.Opaque<Remix, { readonly brand: unique symbol }>()(
  S.Struct({ relation: S.tag("remix"), post: PostPointer }).pipe(
    $I.annoteSchema("Remix", { description: "A post that reuses the media of another, as a duet or stitch does." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Remix {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly post: PostPointer.Encoded;
    readonly relation: "remix";
  }
}

/**
 * **Details**
 *
 * A reference is a pointer, never an embedded copy. Sites that nest the whole
 * original (an X repost, a Reddit crosspost, a Threads quote) yield two posts
 * and one reference between them. Two layers discriminate it: `relation`
 * says how the post builds on the other, and `post.by` says how the payload
 * names it.
 *
 * **Example** (Describe a quoted post through both layers)
 *
 * ```ts import.meta.vitest name="Describe a quoted post through both layers"
 * import { PostReference } from "@/core/content"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const reference = S.decodeOption(PostReference)({
 *   relation: "quote",
 *   post: { by: "locator", locator: "https://twitter.com/jack/status/20" },
 * })
 * const described = O.map(
 *   reference,
 *   PostReference.matchOrElse(
 *     { quote: ({ post }) => `quotes a post named by ${post.by}` },
 *     ({ relation }) => relation
 *   )
 * )
 * described // => O.some("quotes a post named by locator")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const PostReference = Relation.mapMembers(() => Tuple.make(Reply, Quote, Repost, Crosspost, Remix)).pipe(
  S.toTaggedUnion("relation"),
  $I.annoteSchema("PostReference", {
    description: "Another post this one builds on, discriminated by `relation`.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type PostReference = typeof PostReference.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace PostReference {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = Reply.Encoded | Quote.Encoded | Repost.Encoded | Crosspost.Encoded | Remix.Encoded;
}

const Shelf = LiteralKit(["community", "board", "playlist", "story", "highlight", "collection"]).pipe(
  $I.annoteSchema("Shelf", { description: "Kind of place a site files a post in besides its author's timeline." })
);

const shelfId = absent(SiteId, "Identifier of the container.");
const shelfName = absent(S.NonEmptyString, "Name of the container as the site shows it.");

/**
 * @category models
 * @since 0.0.0
 */
export class Community extends S.Opaque<
  Community,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ kind: S.tag("community"), id: shelfId, name: shelfName }).pipe(
    $I.annoteSchema("Community", { description: "A subreddit or community the post was submitted to." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Community {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly id?: SiteId.Encoded;
    readonly kind: "community";
    readonly name?: string;
  }
}

/**
 * @category models
 * @since 0.0.0
 */
export class Playlist extends S.Opaque<Playlist, { readonly brand: unique symbol }>()(
  S.Struct({ kind: S.tag("playlist"), id: shelfId, name: shelfName }).pipe(
    $I.annoteSchema("Playlist", { description: "An ordered list of videos the post belongs to." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Playlist {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly id?: SiteId.Encoded;
    readonly kind: "playlist";
    readonly name?: string;
  }
}

/**
 * @category models
 * @since 0.0.0
 */
export class Highlight extends S.Opaque<
  Highlight,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ kind: S.tag("highlight"), id: shelfId, name: shelfName }).pipe(
    $I.annoteSchema("Highlight", { description: "A named set of kept stories." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Highlight {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly id?: SiteId.Encoded;
    readonly kind: "highlight";
    readonly name?: string;
  }
}

/**
 * @category models
 * @since 0.0.0
 */
export class Collection extends S.Opaque<
  Collection,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({ kind: S.tag("collection"), id: shelfId, name: shelfName }).pipe(
    $I.annoteSchema("Collection", { description: "A set of posts an account gathered." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Collection {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly id?: SiteId.Encoded;
    readonly kind: "collection";
    readonly name?: string;
  }
}

/**
 * @category models
 * @since 0.0.0
 */
export class Board extends S.Opaque<Board, { readonly brand: unique symbol }>()(
  S.Struct({
    kind: S.tag("board"),
    id: shelfId,
    name: shelfName,
    section: absent(S.NonEmptyString, "Section of the board the post sits in."),
  }).pipe(
    $I.annoteSchema("Board", { description: "A board, and optionally one of its sections, a post was saved to." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Board {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly id?: SiteId.Encoded;
    readonly kind: "board";
    readonly name?: string;
    readonly section?: string;
  }
}

/**
 * @category models
 * @since 0.0.0
 */
export class Story extends S.Opaque<Story, { readonly brand: unique symbol }>()(
  S.Struct({ kind: S.tag("story"), id: shelfId }).pipe(
    $I.annoteSchema("Story", { description: "The unnamed, expiring reel of an account." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Story {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly id?: SiteId.Encoded;
    readonly kind: "story";
  }
}

/**
 * **Example** (File a pin in a board section)
 *
 * ```ts import.meta.vitest name="File a pin in a board section"
 * import { Container } from "@/core/content"
 * import * as O from "effect/Option"
 *
 * const shelf = Container.cases.board.make({ name: O.some("Recipes"), section: O.some("Soups") })
 * Container.matchOrElse(shelf, { board: ({ section }) => section }, () => O.none()) // => O.some("Soups")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const Container = Shelf.mapMembers(() =>
  Tuple.make(Community, Board, Playlist, Story, Highlight, Collection)
).pipe(
  S.toTaggedUnion("kind"),
  $I.annoteSchema("Container", {
    description: "Where a post was filed besides its author's timeline, discriminated by `kind`.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Container = typeof Container.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Container {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded =
    | Community.Encoded
    | Board.Encoded
    | Playlist.Encoded
    | Story.Encoded
    | Highlight.Encoded
    | Collection.Encoded;
}

const instant = (description: string) => absent(S.DateTimeUtcFromMillis, description);

/**
 * **Details**
 *
 * `source` is the identity and already carries the platform. Everything else
 * is what that site happened to publish: a missing title, an empty gallery or
 * an absent count is a fact about the site or the viewer, so each has an
 * empty default rather than a per-site variant.
 *
 * **Example** (Read a two-item gallery with a tag on the second item)
 *
 * ```ts import.meta.vitest name="Read a two-item gallery with a tag on the second item"
 * import { Post } from "@/core/content"
 * import * as A from "effect/Array"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const post = S.decodeUnknownOption(Post)({
 *   source: "https://www.instagram.com/p/CxYz_12-ab",
 *   author: { by: "id", id: "25025320", handle: "example" },
 *   body: { text: "golden hour #sunset", entities: [{ kind: "hashtag", tag: "sunset" }] },
 *   media: [
 *     { kind: "image" },
 *     { kind: "image", tags: [{ account: { by: "handle", handle: "friend" }, position: { x: 0.4, y: 0.6 } }] },
 *   ],
 * })
 * O.map(post, (p) => A.length(Post.tagged(p))) // => O.some(1)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Post extends S.Opaque<Post, { readonly brand: unique symbol }>()(
  S.Struct({
    source: PostLocatorFromUrl,
    id: absent(SiteId, "Site identifier, where it differs from the one in the URL."),
    author: Account,
    collaborators: listed(Account, "Accounts credited as co-authors."),
    title: absent(S.NonEmptyString, "Headline, on sites that separate one from the body."),
    body: plain.pipe(S.annotateKey({ description: "Caption or description shared by every gallery item." })),
    media: listed(Media, "Gallery items in the order the site shows them."),
    labels: listed(Label, "Classification the site keeps outside the text."),
    links: listed(S.URLFromString, "Outbound URLs attached to the post rather than written in its text."),
    references: listed(PostReference, "Other posts this one builds on."),
    container: absent(Container, "Where the post was filed besides the author's timeline."),
    engagement: Engagement.pipe(
      S.annotateKey({ description: "Reaction counts the site publishes." }),
      S.withDecodingDefaultTypeKey(Effect.sync(() => Engagement.make({}))),
      S.withConstructorDefault(Effect.sync(() => Engagement.make({})))
    ),
    publishedAt: instant("Publication instant."),
    expiresAt: instant("Instant the site removes the post, for stories and timed posts."),
  }).pipe($I.annoteSchema("Post", { description: "One post as its site publishes it to the current viewer." }))
) {
  /**
   * Every account tagged on any gallery item of a post, in gallery order.
   *
   * **Example** (Collect tags across a gallery)
   *
   * ```ts import.meta.vitest name="Collect tags across a gallery"
   * import { Post, handleOf } from "@/core/content"
   * import * as A from "effect/Array"
   * import * as O from "effect/Option"
   * import * as S from "effect/Schema"
   *
   * const post = S.decodeUnknownOption(Post)({
   *   source: "https://x.com/jack/status/20",
   *   author: { by: "handle", handle: "jack" },
   *   media: [
   *     { kind: "image", tags: [{ account: { by: "handle", handle: "a" } }] },
   *     { kind: "video", tags: [{ account: { by: "handle", handle: "b" } }] },
   *   ],
   * })
   * O.map(post, (p) => A.map(Post.tagged(p), handleOf)) // => O.some([O.some("a"), O.some("b")])
   * ```
   *
   * @category getters
   * @since 0.0.0
   */
  static readonly tagged = (post: Post): ReadonlyArray<Account> =>
    A.flatMap(post.media, ({ tags }) => A.map(tags, ({ account }) => account));

  /**
   * The traversal row a post reduces to: its source, media counts and date.
   *
   * **Example** (Reduce a post to its traversal row)
   *
   * ```ts import.meta.vitest name="Reduce a post to its traversal row"
   * import { Post } from "@/core/content"
   * import * as O from "effect/Option"
   * import * as S from "effect/Schema"
   *
   * const post = S.decodeUnknownOption(Post)({
   *   source: "https://x.com/jack/status/20",
   *   author: { by: "handle", handle: "jack" },
   *   media: [{ kind: "image" }, { kind: "image" }, { kind: "video" }],
   * })
   * O.map(post, (p) => Post.summary(p).images) // => O.some(2)
   * ```
   *
   * @category getters
   * @since 0.0.0
   */
  static readonly summary = (post: Post): MappedItem =>
    MappedItem.make({
      source: post.source,
      images: A.length(A.filter(post.media, Media.guards.image)),
      videos: A.length(A.filter(post.media, Media.guards.video)),
      locked: A.length(A.filter(post.media, ({ access }) => Access.guards.locked(access))),
      publishedAt: post.publishedAt,
    });
}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Post {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly author: Account.Encoded;
    readonly body?: RichText.Encoded;
    readonly collaborators?: ReadonlyArray<Account.Encoded>;
    readonly container?: Container.Encoded;
    readonly engagement?: Engagement.Encoded;
    readonly expiresAt?: number;
    readonly id?: SiteId.Encoded;
    readonly labels?: ReadonlyArray<Label.Encoded>;
    readonly links?: ReadonlyArray<string>;
    readonly media?: ReadonlyArray<Media.Encoded>;
    readonly publishedAt?: number;
    readonly references?: ReadonlyArray<PostReference.Encoded>;
    readonly source: PostLocatorFromUrl.Encoded;
    readonly title?: string;
  }
}

/**
 * **Example** (Link a storefront from a profile)
 *
 * ```ts import.meta.vitest name="Link a storefront from a profile"
 * import { ProfileLink } from "@/core/content"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const link = S.decodeUnknownOption(ProfileLink)({ url: "https://shop.example/", title: "Shop" })
 * O.flatMap(link, ({ title }) => title) // => O.some("Shop")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ProfileLink extends S.Opaque<
  ProfileLink,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({
    url: S.URLFromString,
    title: absent(S.NonEmptyString, "Label the account gave the link."),
  }).pipe($I.annoteSchema("ProfileLink", { description: "An outbound link an account lists on its profile." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace ProfileLink {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly title?: string;
    readonly url: string;
  }
}

const Visibility = LiteralKit(["public", "private"]).pipe(
  $I.annoteSchema("Visibility", { description: "Whether an account shows its posts to viewers it has not approved." })
);

/**
 * **Details**
 *
 * `followers` and `following` are the counts a site prints. YouTube and
 * Reddit have no following count, VSCO prints neither, and OnlyFans hides its
 * subscriber count unless the creator opts in, so each is optional. The
 * accounts behind a count are a separate, rarely available stream, read
 * through a site reader's `connections`.
 *
 * A profile points outward from two places. `links` holds the slots a site
 * gives for it: one website on X, TikTok, Pinterest and Snapchat, up to five
 * titled links on Instagram and Threads, a titled list on YouTube, Reddit
 * and Facebook. `bio` holds whatever the account typed, with its hashtags,
 * mentions and URLs as entities; a site that sends the biography as bare
 * text is read through {@link RichTextFromString}. {@link Profile.outbound} joins the
 * two and {@link Profile.elsewhere} reads them as accounts.
 *
 * **Example** (Read a profile with a picture and counts)
 *
 * ```ts import.meta.vitest name="Read a profile with a picture and counts"
 * import { Profile, Picture } from "@/core/content"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const profile = S.decodeUnknownOption(Profile)({
 *   source: "https://x.com/jack",
 *   account: { by: "id", id: "12", handle: "jack", name: "jack" },
 *   avatar: { renditions: [{ url: "https://pbs.example/a_400x400.jpg", width: 400, label: "_400x400" }] },
 *   followers: { kind: "rounded", count: 6400000 },
 * })
 * O.flatMap(profile, ({ avatar }) => O.map(avatar, (picture) => Picture.largest(picture).label)) // => O.some(O.some("_400x400"))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Profile extends S.Opaque<
  Profile,
  {
    readonly brand: unique symbol;
  }
>()(
  S.Struct({
    source: CollectionLocatorFromUrl,
    account: Account,
    bio: plain.pipe(S.annotateKey({ description: "Biography or channel description." })),
    links: listed(ProfileLink, "Outbound links the account lists."),
    avatar: absent(Picture, "Profile picture."),
    banner: absent(Picture, "Header image behind the profile picture."),
    followers: absent(Tally, "Accounts following or subscribed to this one."),
    following: absent(Tally, "Accounts this one follows."),
    posts: absent(Tally, "Posts the account has published."),
    verified: S.Boolean.pipe(
      S.annotateKey({ description: "Whether the site marks the account as verified." }),
      S.withDecodingDefaultTypeKey(Effect.succeed(false)),
      S.withConstructorDefault(Effect.succeed(false))
    ),
    visibility: Visibility.pipe(
      S.annotateKey({ description: "Whether the account is open to unapproved viewers." }),
      S.withDecodingDefaultTypeKey(Effect.succeed("public" as const)),
      S.withConstructorDefault(Effect.succeed("public" as const))
    ),
    joinedAt: instant("Instant the account was created."),
  }).pipe($I.annoteSchema("Profile", { description: "One account as its site publishes it to the current viewer." }))
) {
  /**
   * Every URL a profile points to: its link slots first, then the links
   * written in its biography, each once.
   *
   * **Example** (Join the link slot and the biography)
   *
   * ```ts import.meta.vitest name="Join the link slot and the biography"
   * import { Profile } from "@/core/content"
   * import * as A from "effect/Array"
   * import * as O from "effect/Option"
   * import * as S from "effect/Schema"
   *
   * const profile = S.decodeUnknownOption(Profile)({
   *   source: "https://www.instagram.com/example",
   *   account: { by: "handle", handle: "example" },
   *   bio: { text: "shop", entities: [{ kind: "link", url: "https://shop.example/" }] },
   *   links: [{ url: "https://shop.example/", title: "Shop" }, { url: "https://linktr.ee/example" }],
   * })
   * O.map(profile, (p) => A.map(Profile.outbound(p), ({ hostname }) => hostname)) // => O.some(["shop.example", "linktr.ee"])
   * ```
   *
   * @category getters
   * @since 0.0.0
   */
  static readonly outbound = ({ bio, links }: Profile): ReadonlyArray<URL> =>
    A.dedupeWith(
      A.appendAll(
        A.map(links, ({ url }) => url),
        A.map(A.filter(bio.entities, TextEntity.guards.link), ({ url }) => url)
      ),
      sameHref
    );

  /**
   * Accounts on supported sites that a profile points to, other than itself.
   *
   * **Details**
   *
   * Each of the profile's {@link Profile.outbound} URLs that a supported site routes is
   * reduced to the listing of the account it names, so a link to one post
   * counts as a link to its author. This is how an account on one site is
   * tied to the same person's accounts on others.
   *
   * **Gotchas**
   *
   * A link through an aggregator or a shortener (`linktr.ee`, `youtu.be`,
   * `vm.tiktok.com`) names no account until something follows it, so it
   * yields nothing here.
   *
   * **Example** (Find the other accounts in a biography)
   *
   * ```ts import.meta.vitest name="Find the other accounts in a biography"
   * import { Profile } from "@/core/content"
   * import * as A from "effect/Array"
   * import * as O from "effect/Option"
   * import * as S from "effect/Schema"
   *
   * const profile = S.decodeUnknownOption(Profile)({
   *   source: "https://www.instagram.com/example",
   *   account: { by: "handle", handle: "example" },
   *   bio: { text: "snap me", entities: [{ kind: "link", url: "https://snapchat.com/add/example" }] },
   *   links: [{ url: "https://x.com/example/status/20" }],
   * })
   * O.map(profile, (p) => A.map(Profile.elsewhere(p), ({ platform }) => platform)) // => O.some(["x", "snapchat"])
   * ```
   *
   * @category getters
   * @since 0.0.0
   */
  static readonly elsewhere = (profile: Profile): ReadonlyArray<CollectionLocator> => {
    const own = A.prepend(A.fromOption(landing(profile.source)), profile.source);
    return pipe(
      Profile.outbound(profile),
      A.flatMap(({ href }) => A.fromOption(O.flatMap(locatorOf(href), landing))),
      A.dedupeWith(sameLocator),
      A.filter((locator) => !A.containsWith(sameLocator)(own, locator))
    );
  };
}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Profile {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly account: Account.Encoded;
    readonly avatar?: Picture.Encoded;
    readonly banner?: Picture.Encoded;
    readonly bio?: RichText.Encoded;
    readonly followers?: Tally.Encoded;
    readonly following?: Tally.Encoded;
    readonly joinedAt?: number;
    readonly links?: ReadonlyArray<ProfileLink.Encoded>;
    readonly posts?: Tally.Encoded;
    readonly source: CollectionLocatorFromUrl.Encoded;
    readonly verified?: boolean;
    readonly visibility?: "public" | "private";
  }
}

const locatorOf = S.decodeUnknownOption(LocatorFromUrl);

const sameLocator = S.toEquivalence(Locator);

const sameHref = Equivalence.mapInput(Str.Equivalence, ({ href }: URL) => href);

/**
 * **Example** (Branch on a connection)
 *
 * ```ts import.meta.vitest name="Branch on a connection"
 * import { Connection } from "@/core/content"
 *
 * Connection.is.followers("followers") // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const Connection = LiteralKit(["followers", "following"]).pipe(
  $I.annoteSchema("Connection", { description: "Direction of a follow relationship seen from one account." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type Connection = typeof Connection.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Connection {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = "followers" | "following";
}

/**
 * **Example** (Fall back to the printed count)
 *
 * ```ts import.meta.vitest name="Fall back to the printed count"
 * import { ConnectionsHidden } from "@/core/content"
 * import * as Effect from "effect/Effect"
 *
 * const outcome = Effect.fail(ConnectionsHidden.make({ platform: "reddit", connection: "followers" })).pipe(
 *   Effect.catchTag("ConnectionsHidden", () => Effect.succeed("count only"))
 * )
 * Effect.runSync(outcome) // => "count only"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class ConnectionsHidden extends S.TaggedError<
  ConnectionsHidden,
  {
    readonly brand: unique symbol;
  }
>($I`ConnectionsHidden`)(
  "ConnectionsHidden",
  { platform: Platform, connection: Connection },
  $I.annoteError<ConnectionsHidden>("ConnectionsHidden", {
    description: "The site lists no such connections of this account to the current viewer.",
  })
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace ConnectionsHidden {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly _tag: "ConnectionsHidden";
    readonly connection: Connection.Encoded;
    readonly platform: Platform.Encoded;
  }
}
