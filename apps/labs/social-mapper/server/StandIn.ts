/**
 * A local stand-in for the mapped sites: three posts each, behind a cookie sign-in.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Base64 from "effect/encoding/Base64";
import * as Headers from "effect/http/Headers";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Match from "effect/Match";
import * as O from "effect/Option";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";

const picture = Result.getOrElse(
  Base64.decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="),
  () => new Uint8Array()
);

const clip = new Uint8Array([
  0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0, 0x69, 0x73, 0x6f, 0x6d, 0x69, 0x73, 0x6f,
  0x32,
]);

const file = (pathname: string) =>
  Str.endsWith(".mp4")(pathname)
    ? HttpServerResponse.uint8Array(clip, { contentType: "video/mp4" })
    : HttpServerResponse.uint8Array(picture, { contentType: "image/png" });

const html = (script: string, text = "", embedded = "") =>
  HttpServerResponse.html(
    `<body style="margin:0;font-family:sans-serif"><p style="padding:24px">${text}</p><div id="feed" style="min-height:3000px"></div>${embedded}<script>${script}</script></body>`
  );

const printed = S.encodeUnknownOption(S.fromJsonString(S.Unknown));

const written = (value: unknown) => O.getOrElse(printed(value), () => "null");

const dated = (number: number) => 1767225600000 + (number - 1) * 86400000;

const data = (value: unknown, attributes = 'type="application/json"') =>
  `<script ${attributes}>${written(value)}</script>`;

const state = (value: unknown) => `<script>window.__PRELOADED_STATE__ = ${written(value)}</script>`;

const scrolled = (first: string, second: string) => `(async () => {
  await fetch('${first}')
  let asked = false
  addEventListener('scroll', () => { if (!asked) { asked = true; fetch('${second}') } })
  document.getElementById('feed').style.minHeight = '9000px'
})()`;

const vsco = (origin: string) => {
  const image = (id: string, day: number) => ({
    _id: id,
    responsive_url: `${origin}/files/${id}.jpg`,
    is_video: false,
    width: 1200,
    height: 800,
    upload_date: dated(day),
    perma_subdomain: "vscoexample",
    description: "",
  });
  const first = image("aaaa1111bbbb2222cccc3333", 3);
  const second = image("dddd4444eeee5555ffff6666", 2);
  const site = { id: 77, name: "Vsco Example", description: "a gallery" };
  const clip = {
    id: "0a1b2c3d-1111-2222-3333-444455556666",
    playback_url: `${origin}/hls/v.m3u8`,
    created_date: dated(1),
  };
  const late = { ...image("9999aaaa8888bbbb7777cccc", 4), perma_subdomain: "vscolate" };
  const bare = (user: string, id: number) =>
    `<script>window.__PRELOADED_STATE__ = {"sites":{"siteByUsername":{"${user}":{"site":{"id":${id},"name":"Vsco Late","description":undefined}}}},"medias":{"byId":{},"bySiteId":{"${id}":{"reqStatus":2,"nextCursor":"","errorMsg":undefined}}}}</script>`;
  return {
    bare,
    late: { media: [{ type: "image", image: late }] },
    gallery: state({
      sites: { siteByUsername: { vscoexample: { site } } },
      entities: { images: { [first._id]: first } },
      medias: { bySiteId: { 77: { nextCursor: "c1" } } },
    }),
    more: {
      media: [
        { type: "image", image: second },
        { type: "video", video: clip },
      ],
    },
    posts: {
      [`media/${first._id}`]: first,
      [`media/${second._id}`]: second,
      [`video/${clip.id}`]: clip,
    },
  };
};

const tiktok = (origin: string) => {
  const author = { id: "88", uniqueId: "ttexample", nickname: "TT Example" };
  const film = (id: string, day: number) => ({
    id,
    desc: `clip ${day}`,
    createTime: dated(day) / 1000,
    author,
    video: { width: 720, height: 1280, duration: 9, playAddr: `${origin}/files/${id}.mp4` },
  });
  const photo = {
    id: "7000000000000000002",
    desc: "two pictures",
    createTime: dated(2) / 1000,
    author,
    imagePost: {
      images: [
        { imageURL: { urlList: [`${origin}/files/tt2a.jpg`] }, imageWidth: 1080, imageHeight: 1350 },
        { imageURL: { urlList: [`${origin}/files/tt2b.jpg`] }, imageWidth: 1080, imageHeight: 1350 },
      ],
    },
  };
  const items = [film("7000000000000000003", 3), photo, film("7000000000000000001", 1)];
  return {
    owner: data(
      {
        __DEFAULT_SCOPE__: {
          "webapp.user-detail": { userInfo: { user: { ...author, signature: "short videos", verified: true } } },
        },
      },
      'id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json"'
    ),
    pages: { 0: { itemList: A.take(items, 2), hasMore: true }, 1: { itemList: A.drop(items, 2), hasMore: false } },
    posts: R.fromIterableWith(items, (item) => [
      `/@ttexample/${"imagePost" in item ? "photo" : "video"}/${item.id}`,
      data(
        { __DEFAULT_SCOPE__: { "webapp.video-detail": { itemInfo: { itemStruct: item } } } },
        'id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json"'
      ),
    ]),
  };
};

const cookie = (name: string) =>
  HttpServerResponse.jsonUnsafe({ ok: true }, { headers: { "set-cookie": `${name}=1; Max-Age=86400; Path=/` } });

const profilePage = `(async () => {
  const owner = await (await fetch('/api2/v2/users/example')).json()
  await fetch('/api2/v2/users/' + owner.id + '/posts?pinned=1')
  let page = 0, busy = false, more = true
  const load = async () => {
    if (busy || !more) return
    busy = true
    const answer = await (await fetch('/api2/v2/users/' + owner.id + '/posts?page=' + page++)).json()
    more = answer.hasMore
    document.getElementById('feed').style.minHeight = (3000 * (page + 1)) + 'px'
    busy = false
  }
  await load()
  addEventListener('scroll', load)
})()`;

const wire = (origin: string) => ({
  301: {
    id: 301,
    author: { id: 7 },
    postedAt: "2026-01-01T00:00:00+00:00",
    media: [{ id: 9301, type: "photo", canView: false }],
  },
  302: {
    id: 302,
    author: { id: 7 },
    postedAt: "2026-01-02T00:00:00+00:00",
    rawText: "second",
    media: [
      {
        id: 9302,
        type: "photo",
        canView: true,
        files: { full: { url: `${origin}/files/302.jpg`, width: 800, height: 600 } },
      },
    ],
  },
  303: {
    id: 303,
    author: { id: 7 },
    postedAt: "2026-01-03T00:00:00+00:00",
    media: [{ id: 9303, type: "video", canView: true }],
  },
});

/**
 * Answers one request the way the stand-in site would.
 *
 * **Example** (Serve the stand-in)
 *
 * ```ts
 * import * as HttpServer from "effect/http/HttpServer"
 * import { site } from "./StandIn.ts"
 *
 * const served = HttpServer.serveEffect(site)
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const site = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const origin = `http://${O.getOrElse(Headers.get(request.headers, "host"), () => "fixture")}`;
  const { pathname, searchParams } = new URL(request.url, origin);
  const posts = wire(origin);
  const signedIn = O.exists(Headers.get(request.headers, "cookie"), Str.includes("sess=1"));
  const gallery = vsco(origin);
  const clips = tiktok(origin);
  const routes: Record<string, () => HttpServerResponse.HttpServerResponse> = {
    ...R.map(clips.posts, (embedded) => () => html("", "", embedded)),
    ...R.mapEntries(gallery.posts, (media, route) => [
      `/vscoexample/${route}`,
      () => html("", "", state({ medias: { byId: { [route]: { media } } } })),
    ]),
    "/vscoexample/gallery": () =>
      html(
        scrolled("/api/2.0/sites?subdomain=vscoexample", "/api/3.0/medias/profile?site_id=77&cursor=c1"),
        "",
        gallery.gallery
      ),
    "/api/2.0/sites": () => HttpServerResponse.jsonUnsafe({ sites: [] }),
    "/vscolate/media/9999aaaa8888bbbb7777cccc": () =>
      html("", "", state({ medias: { byId: { late: { media: gallery.late.media[0]?.image } } } })),
    "/vscolate/gallery": () => html("fetch('/api/3.0/medias/profile?site_id=78')", "", gallery.bare("vscolate", 78)),
    "/vscoshut/gallery": () => html("fetch('/api/3.0/medias/profile?site_id=79')", "", gallery.bare("vscoshut", 79)),
    "/api/3.0/medias/profile": () =>
      Match.value(searchParams.get("site_id")).pipe(
        Match.when("78", () => HttpServerResponse.jsonUnsafe(gallery.late)),
        Match.when("79", () =>
          HttpServerResponse.text("<title>Just a moment...</title>", { status: 403, contentType: "text/html" })
        ),
        Match.orElse(() => HttpServerResponse.jsonUnsafe(gallery.more))
      ),
    "/@ttexample": () =>
      html(scrolled("/api/post/item_list/?cursor=0", "/api/post/item_list/?cursor=1"), "", clips.owner),
    "/api/post/item_list/": () =>
      HttpServerResponse.jsonUnsafe(searchParams.get("cursor") === "0" ? clips.pages[0] : clips.pages[1]),
    "/signin": () =>
      html(
        "Promise.all(['sess', 'auth_id', 'sessionid', 'ds_user_id'].map((name) => fetch('/api2/v2/session/' + name))).then(() => { document.querySelector('p').textContent = 'Signed in to the stand-in. Close this window.' })",
        "Signing in to the stand-in."
      ),
    "/api2/v2/session/sess": () => cookie("sess"),
    "/api2/v2/session/auth_id": () => cookie("auth_id"),
    "/api2/v2/session/sessionid": () => cookie("sessionid"),
    "/api2/v2/session/ds_user_id": () => cookie("ds_user_id"),
    "/example": () => html(profilePage),
    "/example/media": () => html(profilePage),
    "/301/example": () => html("fetch('/api2/v2/posts/301')"),
    "/302/example": () => html("fetch('/api2/v2/posts/302')"),
    "/303/example": () => html("fetch('/api2/v2/posts/303')"),
    "/api2/v2/users/example": () =>
      signedIn
        ? HttpServerResponse.jsonUnsafe({ id: 7, username: "example", name: "Example", isVerified: true })
        : HttpServerResponse.empty({ status: 401 }),
    "/api2/v2/users/7/posts": () =>
      HttpServerResponse.jsonUnsafe(
        searchParams.get("pinned") === "1"
          ? { list: [posts[303]], hasMore: false }
          : searchParams.get("page") === "0"
            ? { list: [posts[303], posts[302]], hasMore: true }
            : { list: [posts[301]], hasMore: false }
      ),
    "/api2/v2/posts/301": () => HttpServerResponse.jsonUnsafe(posts[301]),
    "/api2/v2/posts/302": () => HttpServerResponse.jsonUnsafe(posts[302]),
    "/api2/v2/posts/303": () => HttpServerResponse.jsonUnsafe(posts[303]),
  };
  return O.match(R.get(routes, pathname), {
    onNone: () => (Str.startsWith("/files/")(pathname) ? file(pathname) : HttpServerResponse.empty({ status: 404 })),
    onSome: (respond) => respond(),
  });
});
