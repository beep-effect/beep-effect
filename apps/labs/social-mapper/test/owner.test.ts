import { describe, it } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import { LocatorFromUrl, owner } from "@/core/locator";
import type { Account as Seen } from "@/core/content";

const handle = (value: string): O.Option<Seen.Encoded> => O.some({ by: "handle", handle: value });

const id = (value: string): O.Option<Seen.Encoded> => O.some({ by: "id", id: value });

describe("owner", () => {
  it.each([
    ["https://x.com/jack/media", handle("jack")],
    ["https://x.com/jack/status/20", handle("jack")],
    ["https://www.youtube.com/@veritasium/videos", handle("veritasium")],
    ["https://www.youtube.com/channel/UCHnyfMqiRRG1u-2MsSQLbXA", id("UCHnyfMqiRRG1u-2MsSQLbXA")],
    ["https://www.youtube.com/user/schafer5", O.none()],
    ["https://www.youtube.com/c/veritasium/videos", O.none()],
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", O.none()],
    ["https://www.redgifs.com/users/example", handle("example")],
    ["https://www.facebook.com/example.page/photos_albums", handle("example.page")],
    ["https://www.facebook.com/profile.php?id=100012345", id("100012345")],
    ["https://fansly.com/post/123456789", O.none()],
    ["https://fansly.com/example/posts", handle("example")],
    ["https://www.instagram.com/example/tagged", handle("example")],
    ["https://www.instagram.com/stories/example", handle("example")],
    ["https://www.instagram.com/reel/CxYz_12-ab", O.none()],
    ["https://onlyfans.com/123456/example", handle("example")],
    ["https://www.pinterest.com/pin/1234567890", O.none()],
    ["https://www.pinterest.com/example", handle("example")],
    ["https://www.snapchat.com/@example/spotlights", handle("example")],
    ["https://www.threads.com/@example/post/DAbCdEfGh", handle("example")],
    ["https://www.tiktok.com/@example/photo/7300000000000000000", handle("example")],
    ["https://vsco.co/example/gallery", handle("example")],
    ["https://www.reddit.com/user/example/submitted", handle("example")],
    ["https://dzen.ru/id/5a3def60e86a9e50b401ab4a", id("5a3def60e86a9e50b401ab4a")],
    ["https://dzen.ru/example", handle("example")],
  ])("finds the account behind %s", (url, expected) => {
    const locator = S.decodeOption(LocatorFromUrl)(url);
    assertTrue(O.isSome(locator));
    deepStrictEqual(O.flatMap(locator, owner), expected);
  });
});
