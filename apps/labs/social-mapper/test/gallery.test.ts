import * as NodeChildProcessSpawner from "@effect/platform-node/NodeChildProcessSpawner";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodePath from "@effect/platform-node/NodePath";
import { expect, it } from "@effect/vitest";
import { assertFalse, assertSome, deepStrictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { constant } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import { BrowserFailed } from "@/core/browser";
import { Account, handleOf } from "@/core/content";
import { GalleryDl } from "@/core/gallery";
import { InstagramTarget } from "@/core/locator";
import { InstagramMapper } from "@/core/mapper";
import { InstagramReader } from "@/core/reader";
import { Sessions } from "@/core/session";
import { layer as instagram } from "@/core/sites/instagram";

const Json = S.fromJsonString(S.Unknown);

const printed = (value: unknown) => S.encodeEffect(Json)(value);

const owner = { owner_id: "99", username: "IgExample", fullname: "IG Example" };

const still = (post: string, media: string) => ({
  ...owner,
  post_id: post,
  post_url: `https://www.instagram.com/p/IGCODE${post}/`,
  post_date: "2026-01-02 03:04:05",
  description: "",
  pinned: [],
  media_id: media,
  display_url: `https://scontent.cdninstagram.com/${media}.jpg`,
  video_url: null,
  width: 1080,
  height: 1350,
});

const coauthors = [
  { id: 501, username: "CoOne", full_name: "Co One" },
  { id: "502", username: "cotwo", full_name: "" },
];

const tagged_users = [
  { id: "601", username: "Friend", full_name: "A Friend" },
  { id: null, username: "Mentioned", full_name: null },
  { id: "603", username: null, full_name: "Sticker Only" },
  { id: null, username: null, full_name: "Nobody" },
];

const files = [
  {
    ...still("9003", "9003"),
    post_url: "https://www.instagram.com/reel/IGCODE9003/",
    description: "a reel",
    pinned: ["99"],
    video_url: "https://scontent.cdninstagram.com/9003.mp4",
    tagged_users: [],
  },
  { ...still("9002", "90021"), coauthors, tagged_users: [] },
  { ...still("9002", "90022"), coauthors, tagged_users, video_url: "https://scontent.cdninstagram.com/90022.mp4" },
  { ...still("9001", "9001"), display_url: "https://elsewhere.example/9001.jpg" },
];

const account = { pk: "99", username: "IgExample", full_name: "IG Example", biography: "hello", is_verified: true };

const script = [
  "#!/bin/sh",
  'echo "$@" > "$0.asked.$$" && mv "$0.asked.$$" "$0.asked"',
  "for last; do :; done",
  'case "$last" in',
  '  */igexample/posts) cat "$0.posts" ;;',
  '  */igexample/info) cat "$0.info" ;;',
  '  *) echo "[instagram][error] AuthRequired: HTTP redirect to login page" >&2; exit 16 ;;',
  "esac",
  "",
];

class Program extends Context.Service<Program, { readonly asked: string }>()(
  "@beep/social-mapper/test/gallery.test/Program"
) {}

const grid = InstagramTarget.cases.collection.make({ user: "igexample", tab: "posts" });

const closed = InstagramTarget.cases.collection.make({ user: "closedexample", tab: "posts" });

const Platform = Layer.provideMerge(NodeChildProcessSpawner.layer, Layer.merge(NodeFileSystem.layer, NodePath.layer));

const installOnceForConcurrentTests = Effect.fn("installOnceForConcurrentTests")(function* (program: string) {
  const fs = yield* FileSystem.FileSystem;
  const lines = yield* Effect.forEach(files, printed, { concurrency: 1 });
  yield* fs.writeFileString(program, A.join(script, "\n"));
  yield* fs.chmod(program, 0o755);
  yield* fs.writeFileString(`${program}.posts`, `${A.join(lines, "\n")}\nnot json at all\n`);
  yield* fs.writeFileString(`${program}.info`, `${yield* printed(account)}\n`);
});

const Faked = (signedIn: boolean) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped();
      const program = path.join(root, "gallery-dl");
      yield* installOnceForConcurrentTests(program);
      return instagram().pipe(
        Layer.provide(GalleryDl.layerWith(program)),
        Layer.provide(
          Layer.succeed(Sessions, {
            list: Effect.succeed([]),
            signIn: constant(Effect.void),
            tab: constant(Effect.fail(BrowserFailed.make({ detail: "no browser in this test" }))),
            forget: constant(Effect.void),
            directory: constant(Effect.succeed(signedIn ? O.some(path.join(root, "profile")) : O.none())),
          })
        ),
        Layer.merge(Layer.succeed(Program, { asked: `${program}.asked` }))
      );
    })
  );

it.layer(Faked(true).pipe(Layer.provideMerge(Platform)), { timeout: "10 seconds" })(
  "Instagram through gallery-dl",
  (it) => {
    it.effect("maps a grid, joining the files of one post and marking the pinned one", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const { asked } = yield* Program;
        const pages = yield* Stream.runCollect(InstagramMapper.pages(grid, O.none()));
        const items = A.flatMap(A.fromIterable(pages), ({ items: found }) => found);
        expect(A.map(items, ({ images, videos }) => [images, videos])).toEqual([
          [0, 1],
          [1, 1],
          [1, 0],
        ]);
        expect(A.map(items, ({ pinned }) => pinned)).toEqual([true, false, false]);
        const args = yield* fs.readFileString(asked);
        expect(Str.includes("--cookies-from-browser chromium+basictext:")(args)).toBe(true);
        expect(Str.includes("--config-ignore")(args)).toBe(true);
      })
    );

    it.effect("reads posts with files from Instagram's own hosts only, and the account", () =>
      Effect.gen(function* () {
        const read = yield* Stream.runCollect(InstagramReader.posts(grid));
        const posts = A.fromIterable(read);
        const offered = A.map(posts, ({ media }) =>
          A.flatMap(media, ({ access }) =>
            access.kind === "full" ? A.map(access.renditions, ({ url }) => url.href) : []
          )
        );
        expect(offered).toEqual([
          ["https://scontent.cdninstagram.com/9003.mp4"],
          ["https://scontent.cdninstagram.com/90021.jpg", "https://scontent.cdninstagram.com/90022.mp4"],
          [],
        ]);
        const profile = yield* InstagramReader.profile(grid);
        assertSome(handleOf(profile.account), "igexample");
        expect(profile.verified).toBe(true);
      })
    );

    it.effect("keeps each tag on the gallery item that carries it, by id where one is given", () =>
      Effect.gen(function* () {
        const read = yield* Stream.runCollect(InstagramReader.posts(grid));
        const posts = A.fromIterable(read);
        const tags = A.map(posts, ({ media }) => A.map(media, (item) => A.map(item.tags, ({ account }) => account)));
        deepStrictEqual(tags, [
          [[]],
          [
            [],
            [
              Account.cases.id.make({ id: "601", handle: O.some("friend"), name: O.some("A Friend") }),
              Account.cases.handle.make({ handle: "mentioned" }),
              Account.cases.id.make({ id: "603", name: O.some("Sticker Only") }),
            ],
          ],
          [[]],
        ]);
        const positions = A.flatMap(posts, ({ media }) =>
          A.flatMap(media, (item) => A.map(item.tags, ({ position }) => position))
        );
        deepStrictEqual(positions, [O.none(), O.none(), O.none()]);
      })
    );

    it.effect("credits co-authors on their post in the order gallery-dl lists them", () =>
      Effect.gen(function* () {
        const read = yield* Stream.runCollect(InstagramReader.posts(grid));
        const posts = A.fromIterable(read);
        deepStrictEqual(
          A.map(posts, ({ collaborators }) => collaborators),
          [
            [],
            [
              Account.cases.id.make({ id: "501", handle: O.some("coone"), name: O.some("Co One") }),
              Account.cases.id.make({ id: "502", handle: O.some("cotwo") }),
            ],
            [],
          ]
        );
      })
    );

    it.effect("asks for a sign-in when gallery-dl is turned away", () =>
      Effect.gen(function* () {
        const refused = yield* InstagramMapper.pages(closed, O.none()).pipe(Stream.runDrain, Effect.flip);
        expect(refused._tag).toBe("AuthRequired");
      })
    );
  }
);

it.layer(Faked(false).pipe(Layer.provideMerge(Platform)), { timeout: "10 seconds" })(
  "Instagram before any sign-in",
  (it) => {
    it.effect("asks for a sign-in without running gallery-dl", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const { asked } = yield* Program;
        const refused = yield* InstagramMapper.pages(grid, O.none()).pipe(Stream.runDrain, Effect.flip);
        expect(refused._tag).toBe("AuthRequired");
        const ran = yield* fs.exists(asked);
        assertFalse(ran);
      })
    );
  }
);
