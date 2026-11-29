import { describe, it } from "@effect/vitest";
import { assertNone, assertSome, assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import {
  Access,
  Account,
  counted,
  fetchable,
  handleOf,
  Media,
  Picture,
  Post,
  Profile,
  RichText,
  RichTextFromString,
  TextEntity,
} from "@/core/content";
import { LocatorFromUrl } from "@/core/locator";

const readPost = S.decodeUnknownOption(Post);
const readProfile = S.decodeUnknownOption(Profile);
const readText = S.decodeUnknownOption(RichText);

const carousel = {
  source: "https://instagram.com/p/CxYz_12-ab/?igsh=abc",
  id: "3210987654321098765",
  author: { by: "id", id: "25025320", handle: "example", name: "Example" },
  collaborators: [{ by: "handle", handle: "partner" }],
  body: {
    text: "golden hour with @friend #sunset https://x.com/jack/status/20",
    entities: [
      { kind: "mention", account: { by: "handle", handle: "friend" }, span: { start: 17, end: 24 } },
      { kind: "hashtag", tag: "sunset" },
      { kind: "link", url: "https://x.com/jack/status/20" },
    ],
  },
  media: [
    {
      kind: "image",
      width: 1080,
      height: 1350,
      alt: "A beach at dusk",
      access: {
        kind: "full",
        renditions: [{ url: "https://cdn.example/1_1080.jpg", width: 1080, height: 1350, expiresAt: 1790000000000 }],
      },
      tags: [{ account: { by: "id", id: "1", handle: "friend" }, position: { x: 0.25, y: 0.5 } }],
    },
    {
      kind: "video",
      duration: 12500,
      poster: { renditions: [{ url: "https://cdn.example/2_poster.jpg" }] },
      tags: [{ account: { by: "handle", handle: "other" } }],
    },
  ],
  engagement: { likes: { kind: "rounded", count: 1400 } },
  publishedAt: 1764115200000,
};

describe("Post", () => {
  it("keeps one caption for the post and separate tags for each gallery item", () => {
    const read = readPost(carousel);
    assertSome(
      O.map(read, (post) => RichText.hashtags(post.body)),
      ["sunset"]
    );
    assertSome(
      O.map(read, (post) => A.map(post.media, ({ tags }) => A.length(tags))),
      [1, 1]
    );
    assertSome(
      O.map(read, (post) => A.map(Post.tagged(post), handleOf)),
      [O.some("friend"), O.some("other")]
    );
    assertSome(
      O.map(read, (post) => A.map(RichText.mentions(post.body), handleOf)),
      [O.some("friend")]
    );
  });

  it("stores its source as the canonical URL", () => {
    const stored = O.flatMap(readPost(carousel), S.encodeOption(Post));
    assertSome(
      O.map(stored, ({ source }) => source),
      "https://www.instagram.com/p/CxYz_12-ab"
    );
  });

  it("derives links to other posts from the caption's link entities", () => {
    const targets = O.map(readPost(carousel), (post) => A.map(RichText.linked(post.body), ({ platform }) => platform));
    assertSome(targets, ["x"]);
  });

  it("fills what a site does not publish with empty values", () => {
    const bare = readPost({
      source: "https://www.redgifs.com/watch/calmclip",
      author: { by: "handle", handle: "example" },
    });
    assertSome(
      O.map(bare, ({ body, media, title }) => [body.text, A.length(media), O.isNone(title)]),
      ["", 0, true]
    );
    assertNone(O.flatMap(bare, ({ engagement }) => engagement.likes));
  });

  it("reduces to the traversal row of the locator module", () => {
    const row = O.map(readPost(carousel), Post.summary);
    assertSome(
      O.map(row, ({ images, videos }) => [images, videos]),
      [1, 1]
    );
  });

  it.each([
    ["a listing as its source", { ...carousel, source: "https://www.instagram.com/example" }],
    ["an author with neither id nor handle", { ...carousel, author: { by: "handle", name: "Example" } }],
    [
      "a span past the end of the caption",
      { ...carousel, body: { text: "hi", entities: [{ kind: "hashtag", tag: "x", span: { start: 0, end: 9 } }] } },
    ],
    [
      "a tag positioned outside the item",
      {
        ...carousel,
        media: [{ kind: "image", tags: [{ account: { by: "handle", handle: "a" }, position: { x: 1.5, y: 0 } }] }],
      },
    ],
  ])("refuses %s", (_, input) => {
    assertNone(readPost(input));
  });

  it("lists what the viewer may fetch from each gallery item, through both layers", () => {
    const described = O.map(readPost(carousel), ({ media }) =>
      A.map(
        media,
        Media.match({
          image: (image) => `image with ${A.length(fetchable(image))} rendition`,
          video: ({ access }) =>
            Access.match(access, {
              full: ({ renditions }) => `video with ${A.length(renditions)} renditions`,
              preview: () => "preview of a video",
              locked: () => "locked video",
            }),
        })
      )
    );
    assertSome(described, ["image with 1 rendition", "video with 0 renditions"]);
  });

  it("cannot hold a rendition on a locked item, whatever the input lists", () => {
    const locked = S.decodeUnknownOption(Media)({
      kind: "video",
      access: { kind: "locked", renditions: [{ url: "https://cdn.example/v.mp4" }] },
    });
    assertSome(
      O.map(locked, (item) => A.length(fetchable(item))),
      0
    );
    assertSome(
      O.map(O.flatMap(locked, S.encodeOption(Media)), ({ access }) => access),
      { kind: "locked" }
    );
  });

  it("keeps a running time to the whole millisecond and refuses a negative one", () => {
    const video = (duration: number) => S.decodeOption(Media.cases.video)({ kind: "video", duration });
    assertSome(
      O.flatMap(O.flatMap(video(12_345.6), S.encodeOption(Media.cases.video)), ({ duration }) =>
        O.fromNullishOr(duration)
      ),
      12_346
    );
    assertNone(video(-1));
  });

  it("admits a locked item that only says it exists", () => {
    Media.cases.image.makeOption({ access: Access.cases.locked.make({}) }).pipe(O.isSome, assertTrue);
  });

  it("stores a post in a form that reads back unchanged", () => {
    const stored = O.flatMap(readPost(carousel), S.encodeOption(Post));
    deepStrictEqual(O.flatMap(O.flatMap(stored, readPost), S.encodeOption(Post)), stored);
    assertSome(
      O.map(stored, ({ media }) => A.length(media ?? [])),
      2
    );
  });
});

describe("Profile", () => {
  const profile = {
    source: "https://twitter.com/jack/",
    account: { by: "id", id: "12", handle: "jack", name: "jack" },
    bio: { text: "#bitcoin", entities: [{ kind: "hashtag", tag: "bitcoin", span: { start: 0, end: 8 } }] },
    links: [{ url: "https://example.org/", title: "Site" }],
    avatar: {
      renditions: [
        { url: "https://pbs.example/a_normal.jpg", width: 48, height: 48, label: "_normal" },
        { url: "https://pbs.example/a_400x400.jpg", width: 400, height: 400, label: "_400x400" },
      ],
    },
    followers: { kind: "rounded", count: 6400000 },
    following: { kind: "exact", count: 4600 },
    posts: { kind: "hidden" },
  };

  it("picks the largest profile picture a site offers", () => {
    const label = O.flatMap(readProfile(profile), ({ avatar }) =>
      O.flatMap(avatar, (picture) => Picture.largest(picture).label)
    );
    assertSome(label, "_400x400");
  });

  it("keeps a count the site does not print absent instead of zero", () => {
    const read = readProfile(profile);
    assertSome(
      O.map(read, ({ followers }) => O.flatMap(followers, counted)),
      O.some(6400000)
    );
    assertSome(
      O.map(read, ({ posts }) => O.flatMap(posts, counted)),
      O.none()
    );
    assertSome(
      O.map(read, ({ banner }) => O.isNone(banner)),
      true
    );
    assertSome(
      O.map(read, ({ verified, visibility }) => [verified, visibility]),
      [false, "public"]
    );
  });

  it("refuses a single post as its source", () => {
    assertNone(readProfile({ ...profile, source: "https://x.com/jack/status/20" }));
  });

  it("refuses a picture without a rendition", () => {
    assertNone(S.decodeUnknownOption(Picture)({ renditions: [] }));
  });
});

describe("RichText", () => {
  it("holds entities whether or not the site said where they sit", () => {
    const unplaced = readText({ text: "thanks", entities: [{ kind: "mention", account: { by: "id", id: "7" } }] });
    assertSome(
      O.map(unplaced, (text) => A.length(RichText.mentions(text))),
      1
    );
    Account.cases.id.makeOption({ id: "7" }).pipe(O.isSome, assertTrue);
  });
});

describe("a biography", () => {
  const read = S.decodeUnknownOption(RichTextFromString);
  const kinds = (text: string) => O.map(read(text), ({ entities }) => A.map(entities, ({ kind }) => kind));
  const sliced = (text: string) =>
    O.map(read(text), ({ entities }) =>
      A.flatMap(entities, ({ span }) => A.fromOption(O.map(span, ({ start, end }) => Str.slice(start, end)(text))))
    );

  it("finds hashtags, mentions and links in bare text, each at its span", () => {
    const text = "🌊 #vanlife w/ @jack.d — booking: https://shop.example/now. more: linktr.ee/jack";
    assertSome(kinds(text), ["hashtag", "mention", "link", "link"]);
    assertSome(sliced(text), ["#vanlife", "@jack.d", "https://shop.example/now", "linktr.ee/jack"]);
  });

  it("reads a bare host with a path as an https link", () => {
    const urls = O.map(read("linktr.ee/jack"), ({ entities }) =>
      A.map(A.filter(entities, TextEntity.guards.link), ({ url }) => url.href)
    );
    assertSome(urls, ["https://linktr.ee/jack"]);
  });

  it("leaves addresses, abbreviations, numbers and a URL fragment as text", () => {
    assertSome(kinds("mail me@example.com, e.g. #1 fan, 24/7, a&#b"), []);
    assertSome(kinds("https://example.org/a#top @"), ["link"]);
  });

  it("reads a host only where it is plainly one", () => {
    assertSome(sliced("Mr.Smith/Jones and v2.0/beta, site.com"), []);
    assertSome(sliced("see www.site.com, or Linktr.ee/jack."), ["www.site.com", "Linktr.ee/jack"]);
  });

  it("separates links and hashtags written without a space between them", () => {
    assertSome(sliced("https://x.com/jack,https://x.com/jill"), ["https://x.com/jack", "https://x.com/jill"]);
    assertSome(sliced("#tag1#tag2 abc#def"), ["#tag1", "#tag2"]);
  });

  it("reads a handle up to a doubled separator and skips an address of another network", () => {
    assertSome(sliced("@a..b @jack_ @jack's @jack."), ["@a", "@jack_", "@jack", "@jack"]);
    assertSome(sliced("@jack@mastodon.social"), []);
  });

  it("prints the text it was read from", () => {
    const text = "#a @b https://example.org/c";
    assertSome(O.flatMap(read(text), S.encodeOption(RichTextFromString)), text);
  });

  it("answers the same questions as a caption", () => {
    const bio = read("#bitcoin and #nostr with @jack, see https://x.com/jack/status/20");
    assertSome(O.map(bio, RichText.hashtags), ["bitcoin", "nostr"]);
    assertSome(
      O.map(bio, (text) => A.map(RichText.mentions(text), handleOf)),
      [O.some("jack")]
    );
    assertSome(
      O.map(bio, (text) => A.map(RichText.linked(text), ({ platform }) => platform)),
      ["x"]
    );
  });
});

describe("the links of a profile", () => {
  const decoded = S.decodeOption(Profile)({
    source: "https://www.instagram.com/example/",
    account: { by: "handle", handle: "example" },
    bio: {
      text: "snap + ig",
      entities: [
        { kind: "link", url: "https://www.snapchat.com/add/example" },
        { kind: "link", url: "https://instagram.com/example?igsh=abc" },
        { kind: "link", url: "https://shop.example/" },
      ],
    },
    links: [
      { url: "https://shop.example/", title: "Shop" },
      { url: "https://twitter.com/example/status/20" },
      { url: "https://www.threads.net/@example" },
      { url: "https://linktr.ee/example" },
    ],
  });
  const printed = S.encodeOption(LocatorFromUrl);

  it("lists link slots before biography links and each URL once", () => {
    assertSome(
      O.map(decoded, (p) => A.map(Profile.outbound(p), ({ hostname }) => hostname)),
      ["shop.example", "twitter.com", "www.threads.net", "linktr.ee", "www.snapchat.com", "instagram.com"]
    );
  });

  it("treats one account written in two cases as one account", () => {
    const mixed = S.decodeOption(Profile)({
      source: "https://www.instagram.com/example/reels",
      account: { by: "handle", handle: "example" },
      links: [
        { url: "https://instagram.com/Example" },
        { url: "https://x.com/Example" },
        { url: "https://twitter.com/example/media" },
      ],
    });
    assertSome(
      O.map(mixed, (p) => A.flatMap(Profile.elsewhere(p), (locator) => A.fromOption(printed(locator)))),
      ["https://x.com/example"]
    );
  });

  it("names the accounts those links lead to, without the profile itself", () => {
    assertSome(
      O.map(decoded, (p) => A.flatMap(Profile.elsewhere(p), (locator) => A.fromOption(printed(locator)))),
      ["https://x.com/example", "https://www.threads.com/@example", "https://www.snapchat.com/@example"]
    );
  });
});

describe("every value the content schemas admit", () => {
  const samePost = S.toEquivalence(Post);
  const sameProfile = S.toEquivalence(Profile);

  it.prop("stores a post in a form that reads back as the same post", [Arbitrary.schema(Post)], ([post]) => {
    const reread = O.flatMap(S.encodeOption(Post)(post), readPost);
    assertTrue(O.isSome(reread) && samePost(reread.value, post));
  });

  it.prop(
    "stores a profile in a form that reads back as the same profile",
    [Arbitrary.schema(Profile)],
    ([profile]) => {
      const reread = O.flatMap(S.encodeOption(Profile)(profile), readProfile);
      assertTrue(O.isSome(reread) && sameProfile(reread.value, profile));
    }
  );

  it.prop("offers nothing to fetch from a locked gallery item", [Arbitrary.schema(Media)], ([media]) => {
    assertTrue(!Access.guards.locked(media.access) || A.isReadonlyArrayEmpty(fetchable(media)));
  });
});
