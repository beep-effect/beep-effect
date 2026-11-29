# @beep/social-mapper

Maps, keeps and downloads social profiles through a signed-in browser.

A desktop window (Tauri, React) drives a local server (Bun, Effect RPC over
loopback HTTP). The server owns one Chromium profile for each account, reads a
profile's listing by watching what the site's own pages fetch, keeps the result
on disk and saves the media of mapped posts.

## Layout

- `src/core`: the data model, the mapper and reader contracts, the library,
  sessions, downloads and the RPC protocol. `src/core/sites` holds one rule for
  each platform: Instagram, OnlyFans, TikTok and VSCO so far.
- `src/client`: the window's atoms and view model.
- `server`: the RPC server, its loopback guard, and a stand-in site.
- `src-tauri`: the desktop shell.

## Run

```bash
bun run dev:tauri
```

That starts the server, the window's dev server and the desktop window.
`bun run dev:all` starts the first two without the window; open
`http://social-mapper.labs.beep.localhost:1355` in a browser.

Press **Sign in** beside a platform, sign in to the site in the window that
opens, then close it or press **Finish sign-in**. Paste a profile address and
press **Map profile**. VSCO needs no sign-in.

| Platform | Address to paste | Reads |
| --- | --- | --- |
| Instagram | `https://www.instagram.com/name/`, also `/reels/` and `/tagged/`, or one `/p/` or `/reel/` post | grid posts, carousels, reels |
| OnlyFans | `https://onlyfans.com/name` | media posts |
| TikTok | `https://www.tiktok.com/@name` | videos and photo posts |
| VSCO | `https://vsco.co/name/gallery` | images; videos are listed but not saved |

Instagram is not read through a driven browser. The window you sign in with
only keeps the sign-in; mapping runs [gallery-dl](https://github.com/mikf/gallery-dl)
over that profile's cookies, so gallery-dl must be installed
(`SOCIAL_MAPPER_GALLERY_DL` names it when it is not on the path). gallery-dl
waits several seconds between requests, so a long profile maps slowly.

Known limits: Instagram stories and highlights are not read. TikTok hands a
video's address to the browser session that asked for it, so saving one from
outside the browser can be refused. A VSCO video is a stream of segments and
has no single file to save.

Data lives in `~/.local/share/beep-social-mapper` (`SOCIAL_MAPPER_DATA`
overrides it): `sessions` holds the browser profiles, with their sign-in
cookies, `store` the mapped listings and `files` the downloads.

A sign-in window is an ordinary Brave, Chrome or Chromium window on the
account's own profile folder, with nothing driving it, so a site that refuses
sign-ins from a driven browser (Google's does) accepts one there. The first
of those three found is used, and `SOCIAL_MAPPER_BROWSER` names another. The
profile remembers which browser signed it in, and mapping drives that same
browser. A profile made before this keeps Chromium.

`SOCIAL_MAPPER_CHROMIUM` names the Chromium to drive for a profile that has
no remembered browser; without it the one Playwright installed is used.

The server starts under `xvfb-run`, and mapping and downloading open their
browser windows on that virtual display, so they never appear on your screen;
only the sign-in window does. `SOCIAL_MAPPER_WINDOW=screen` puts them on your
screen to watch, and `headless` runs them with no window at all. A mapping
run gives up after 45 seconds without a posts answer.

**Download** saves a listing's files one at a time; **Stop saving** ends it
after the files already written, and **Download** carries on from there.

## Try it without an account

```bash
bun run standin
```

```bash
SOCIAL_MAPPER_ONLYFANS_ORIGIN=http://127.0.0.1:3942 SOCIAL_MAPPER_ONLYFANS_ENTRY=/signin SOCIAL_MAPPER_ONLYFANS_MEDIA=127.0.0.1:3942 SOCIAL_MAPPER_DATA=/tmp/social-mapper-standin bun run dev:tauri
```

The stand-in serves three posts for each browser-read platform behind a cookie
sign-in. Map `https://onlyfans.com/example`. TikTok and VSCO take the same three
settings under `TIKTOK` and `VSCO`, and their stand-in profiles are
`https://www.tiktok.com/@ttexample` and `https://vsco.co/vscoexample/gallery`.
Instagram has no stand-in: gallery-dl always asks the real site.

## Who may call the server

The server opens browser windows and writes files, so it answers only requests
that carry the token made for the launch and that no page of another site
sent. `dev:all` makes the token; the window's dev server adds it to `/rpc`
requests, so the page never holds it.

## Not built yet

- A packaged build: the shell does not start the server outside `tauri dev`.
- Removing a listing or a sign-in from the window.
- The other platforms the address model knows (X, YouTube, Reddit and the rest).
- Instagram stories and highlights.

## Development

```bash
bun run check
bun run test
bun run lint
```

This workspace is a runtime app, not a public TypeScript package. Keep app internals behind `@/*`; promote reusable contracts and domain code to slice or shared packages.

## License

MIT
