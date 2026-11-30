import { describe, expect, it } from "@effect/vitest";
import { assertNone, assertSome, assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import { flow, pipe } from "effect/Function";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import {
  CollectionLocator,
  FacebookTarget,
  Locator,
  LocatorFromUrl,
  landing,
  locate,
  MapFailure,
  PostLocator,
  RateLimited,
  RetryWaitFromSeconds,
  XTarget,
} from "@/core/locator";

const decode = S.decodeUnknownOption(LocatorFromUrl);
const encode = S.encodeOption(LocatorFromUrl);
const sameLocator = S.toEquivalence(Locator);
const canonical = (url: string) => O.flatMap(decode(url), encode);

describe("LocatorFromUrl", () => {
  it.each([
    ["https://twitter.com/jack/", "https://x.com/jack"],
    ["http://www.x.com/jack/media?lang=en#top", "https://x.com/jack/media"],
    ["https://mobile.twitter.com/jack/status/20?s=20", "https://x.com/jack/status/20"],
    ["https://youtube.com/@veritasium/videos/", "https://www.youtube.com/@veritasium/videos"],
    ["https://m.youtube.com/user/schafer5", "https://www.youtube.com/user/schafer5"],
    ["https://youtube.com/c/Veritasium/videos?app=desktop", "https://www.youtube.com/c/veritasium/videos"],
    ["https://fb.com/example.page", "https://www.facebook.com/example.page"],
    ["https://www.instagram.com/_u/example/", "https://www.instagram.com/example"],
    ["https://www.youtube.com/watch?si=abc&v=dQw4w9WgXcQ&t=42s", "https://www.youtube.com/watch?v=dQw4w9WgXcQ"],
    ["https://www.youtube.com/shorts/dQw4w9WgXcQ", "https://www.youtube.com/watch?v=dQw4w9WgXcQ"],
    ["https://redgifs.com/users/example/", "https://www.redgifs.com/users/example"],
    ["https://m.facebook.com/example.page/photos_albums/", "https://www.facebook.com/example.page/photos_albums"],
    ["https://facebook.com/profile.php?id=100012345&ref=share", "https://www.facebook.com/profile.php?id=100012345"],
    ["https://www.facebook.com/photo/?fbid=987654321&set=a.1", "https://www.facebook.com/photo?fbid=987654321"],
    ["https://www.fansly.com/post/123456789", "https://fansly.com/post/123456789"],
    ["https://instagram.com/example/tagged/", "https://www.instagram.com/example/tagged"],
    ["https://www.instagram.com/stories/example/", "https://www.instagram.com/stories/example"],
    [
      "https://www.instagram.com/stories/highlights/17900000000000000/",
      "https://www.instagram.com/stories/highlights/17900000000000000",
    ],
    ["https://www.instagram.com/reel/CxYz_12-ab/?igsh=abc", "https://www.instagram.com/reel/CxYz_12-ab"],
    ["https://www.onlyfans.com/123456/example", "https://onlyfans.com/123456/example"],
    ["https://pinterest.com/pin/1234567890/", "https://www.pinterest.com/pin/1234567890"],
    ["https://snapchat.com/add/example", "https://www.snapchat.com/@example"],
    ["https://www.snapchat.com/@example/spotlights", "https://www.snapchat.com/@example/spotlights"],
    ["https://www.threads.net/@example/post/DAbCdEfGh", "https://www.threads.com/@example/post/DAbCdEfGh"],
    [
      "https://m.tiktok.com/@example/photo/7300000000000000000?lang=en",
      "https://www.tiktok.com/@example/photo/7300000000000000000",
    ],
    ["https://vsco.co/example", "https://vsco.co/example/gallery"],
    ["https://www.vsco.co/example/images/", "https://vsco.co/example/gallery"],
    ["https://old.reddit.com/u/example/submitted/", "https://www.reddit.com/user/example/submitted"],
    ["https://dzen.ru/id/5a3def60e86a9e50b401ab4a", "https://dzen.ru/id/5a3def60e86a9e50b401ab4a"],
    ["HTTPS://X.COM/Jack", "https://x.com/jack"],
    ["https://www.instagram.com/Example.Name/", "https://www.instagram.com/example.name"],
    ["https://redgifs.com/watch/AbcDef", "https://www.redgifs.com/watch/abcdef"],
    ["https://x.com/jack/status/20/photo/1", "https://x.com/jack/status/20"],
    ["https://www.youtube.com/@veritasium/featured", "https://www.youtube.com/@veritasium"],
    ["https://www.youtube.com/@veritasium/about", "https://www.youtube.com/@veritasium"],
    ["https://www.youtube.com/live/dQw4w9WgXcQ?si=abc", "https://www.youtube.com/watch?v=dQw4w9WgXcQ"],
    [
      "https://music.youtube.com/channel/UCabcdefghijklmnopqrstuv",
      "https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv",
    ],
    ["https://www.redgifs.com/users/example/collections", "https://www.redgifs.com/users/example"],
    ["https://v3.redgifs.com/ifr/abcdef", "https://www.redgifs.com/watch/abcdef"],
    [
      "https://www.facebook.com/people/Jack-Smith/100012345678/",
      "https://www.facebook.com/profile.php?id=100012345678",
    ],
    ["https://www.facebook.com/example.page/about", "https://www.facebook.com/example.page"],
    ["https://www.facebook.com/watch/?v=123456", "https://www.facebook.com/watch?v=123456"],
    ["https://www.facebook.com/example.page/videos/123456/", "https://www.facebook.com/watch?v=123456"],
    ["https://www.facebook.com/photo.php?fbid=987654321&set=a.1", "https://www.facebook.com/photo?fbid=987654321"],
    ["https://fansly.com/example/posts", "https://fansly.com/example"],
    ["https://www.instagram.com/example/p/CxYz_12-ab/", "https://www.instagram.com/p/CxYz_12-ab"],
    ["https://www.instagram.com/example/reel/CxYz_12-ab/", "https://www.instagram.com/reel/CxYz_12-ab"],
    ["https://www.instagram.com/reels/CxYz_12-ab/", "https://www.instagram.com/reel/CxYz_12-ab"],
    ["https://www.instagram.com/tv/CxYz_12-ab/", "https://www.instagram.com/p/CxYz_12-ab"],
    ["https://www.instagram.com/stories/example/3141592653/", "https://www.instagram.com/stories/example"],
    ["https://onlyfans.com/example/c12", "https://onlyfans.com/example"],
    ["https://onlyfans.com/example/media", "https://onlyfans.com/example"],
    ["https://www.pinterest.co.uk/example/_saved/", "https://www.pinterest.com/example"],
    ["https://www.pinterest.com/pin/some-slug--1234567890/", "https://www.pinterest.com/pin/1234567890"],
    ["https://www.threads.net/@example/replies", "https://www.threads.com/@example/replies"],
    ["https://www.tiktok.com/@example/live", "https://www.tiktok.com/@example"],
    ["https://www.reddit.com/r/pics/comments/abc123/some_title/", "https://www.reddit.com/comments/abc123"],
    ["https://www.reddit.com/r/pics/comments/abc123", "https://www.reddit.com/comments/abc123"],
    ["https://new.reddit.com/user/example/comments/abc123/some_title/", "https://www.reddit.com/comments/abc123"],
  ])("canonicalizes %s", (input, expected) => {
    assertSome(canonical(input), expected);
  });

  it.each([
    "not a url",
    "ftp://x.com/jack",
    "https://user:secret@x.com/jack",
    "https://x.com:8443/jack",
    "https://x.com/",
    "https://x.com/home",
    "https://x.com/jack/status/not-a-number",
    "https://x.com/a/b/status/20",
    "https://www.youtube.com/watch",
    "https://www.youtube.com/channel/not-a-channel-id",
    "https://example.org/jack",
    "https://www.facebook.com/reel/not-a-number",
    "https://www.facebook.com/profile.php",
    "https://www.instagram.com/explore",
    "https://www.instagram.com/stories/highlights/abc",
    "https://www.pinterest.com/pin",
    "https://www.tiktok.com/@example/video/abc",
    "https://dzen.ru/id/short",
    "https://www.instagram.com/..",
    "https://onlyfans.com/action/trial/abc",
    "https://www.facebook.com/people/Jack-Smith/not-a-number",
    "https://www.reddit.com/r/pics",
    "https://www.pinterest.com/pin/some-slug--abc",
  ])("rejects %s", (input) => {
    assertNone(decode(input));
  });

  it("discriminates the platform and then the kind of target", () => {
    const described = O.map(
      decode("https://x.com/jack/status/20"),
      Locator.matchOrElse(
        {
          x: ({ target }) =>
            XTarget.match(target, {
              collection: ({ handle, tab }) => `${handle} ${tab}`,
              post: ({ handle, id }) => `${handle} #${id}`,
            }),
        },
        ({ platform }) => platform
      )
    );
    assertSome(described, "jack #20");
  });

  it("refuses a Facebook tab on a page named only by its identifier", () => {
    const page = { by: "id", id: "100012345" } as const;
    assertNone(FacebookTarget.cases.collection.makeOption({ page, tab: "photos" }));
    FacebookTarget.cases.collection.makeOption({ page, tab: "posts" }).pipe(O.isSome, assertTrue);
  });

  it.prop(
    "prints every locator as a URL that reads back as the same locator",
    [Arbitrary.schema(Locator)],
    ([locator]) => {
      const reread = O.flatMap(encode(locator), decode);
      assertTrue(O.isSome(reread) && sameLocator(reread.value, locator));
    }
  );
});

describe("landing", () => {
  it("resolves a post to its owner's listing only when the URL names the owner", () => {
    const home = (url: string) => decode(url).pipe(O.flatMap(landing), O.flatMap(encode));
    assertSome(home("https://x.com/jack/status/20"), "https://x.com/jack");
    assertSome(home("https://www.youtube.com/@veritasium/shorts"), "https://www.youtube.com/@veritasium");
    assertNone(home("https://www.youtube.com/watch?v=dQw4w9WgXcQ"));
    assertNone(home("https://www.redgifs.com/watch/calmclip"));
    assertSome(home("https://www.instagram.com/stories/example"), "https://www.instagram.com/example");
    assertNone(home("https://www.instagram.com/p/CxYz_12-ab"));
    assertSome(home("https://onlyfans.com/123456/example"), "https://onlyfans.com/example");
    assertSome(home("https://www.tiktok.com/@example/video/7300000000000000000"), "https://www.tiktok.com/@example");
    assertSome(home("https://www.facebook.com/example.page/reels"), "https://www.facebook.com/example.page");
    assertNone(home("https://www.reddit.com/comments/abc123"));
  });
});

describe("locate", () => {
  it.effect("names the input when no site routes it", () =>
    Effect.gen(function* () {
      const failure = yield* Effect.flip(locate("https://example.org/jack"));
      expect(failure.input).toBe("https://example.org/jack");
    })
  );
});

describe("PostLocator and CollectionLocator", () => {
  const read = S.decodeUnknownOption(LocatorFromUrl);
  const kinds = (url: string) =>
    O.map(read(url), (locator) => [S.is(PostLocator)(locator), S.is(CollectionLocator)(locator)]);

  it("read the platform-first union by the kind of target instead", () => {
    assertSome(kinds("https://x.com/jack/status/20"), [true, false]);
    assertSome(kinds("https://x.com/jack/media"), [false, true]);
    assertSome(kinds("https://www.instagram.com/stories/example"), [false, false]);
  });

  it("give a narrowed locator its site's post fields once the platform is known", () => {
    const id = pipe(
      read("https://www.youtube.com/shorts/dQw4w9WgXcQ"),
      O.flatMap(PostLocator.makeOption),
      O.map((post) => (post.platform === "youtube" ? post.target.id : post.platform))
    );
    assertSome(id, "dQw4w9WgXcQ");
  });

  it("type the landing of any locator as a collection", () => {
    const home = O.flatMap(read("https://x.com/jack/status/20"), landing);
    assertSome(
      O.map(home, ({ target }) => target.kind),
      "collection"
    );
  });
});

describe("MapFailure", () => {
  const sameFailure = S.toEquivalence(MapFailure);
  const readFailure = S.decodeUnknownOption(MapFailure);

  it.prop(
    "stores every map failure in a form that reads back as the same failure",
    [Arbitrary.schema(MapFailure)],
    ([failure]) => {
      const reread = O.flatMap(S.encodeOption(MapFailure)(failure), readFailure);
      assertTrue(O.isSome(reread) && sameFailure(reread.value, failure));
    },
    { arbitrary: { runs: 5_000 } }
  );

  it("stores the wait a site asked for as whole milliseconds", () => {
    assertSome(
      pipe(
        RateLimited.makeOption({ platform: "x", retryAfter: O.some(Duration.seconds(30)) }),
        O.flatMap(S.encodeOption(MapFailure))
      ),
      { _tag: "RateLimited", platform: "x", retryAfter: 30_000 }
    );
  });

  it("reads a Retry-After header in seconds, rounding a fraction up to whole milliseconds", () => {
    const waitOf = flow(S.decodeUnknownOption(RetryWaitFromSeconds), O.map(Duration.toMillis));
    assertSome(waitOf("30"), 30_000);
    assertSome(waitOf("1.0005"), 1001);
    assertSome(waitOf("1.1"), 1100);
    assertSome(waitOf("0.0001"), 1);
    assertNone(waitOf("-1"));
    assertNone(waitOf("soon"));
  });

  it("refuses a wait the stored milliseconds cannot carry", () => {
    assertNone(RateLimited.makeOption({ platform: "x", retryAfter: O.some(Duration.nanos(9_007_199_254_740_991n)) }));
    assertNone(RateLimited.makeOption({ platform: "x", retryAfter: O.some(Duration.infinity) }));
    assertNone(RateLimited.makeOption({ platform: "x", retryAfter: O.some(Duration.millis(-1)) }));
    assertNone(readFailure({ _tag: "RateLimited", platform: "x", retryAfter: 1.5 }));
  });
});
