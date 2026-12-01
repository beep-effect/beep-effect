# @beep/social-mapper

Maps, keeps and downloads social profiles through a signed-in browser.

A desktop window (Tauri, React) drives a local server (Bun, Effect RPC over
loopback HTTP). The server owns one Chromium profile for each account, reads a
profile's listing by watching what the site's own pages fetch, and keeps what it
finds around parties: the people, organisations and collectives the operator
adds, each with reference images and the accounts that are theirs.

## Layout

- `src/core`: the data model (parties, accounts, links, surfaces, posts,
  assets), the SQLite library, the mapper and reader contracts, sessions and
  the RPC protocol, one folder per operation under `src/core/rpcs`.
  `src/core/sites` holds one rule for each platform: Instagram, OnlyFans,
  TikTok and VSCO so far.
- `src/client`: the window's RPC client, its atoms (one module per concern)
  and the view model the components read.
- `src/view`: the window's components.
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
opens, then close it or press **Finish sign-in**. VSCO asks for no sign-in
cookie, so its listings can be mapped straight away.

Press **Add party**, choose a kind, type a name and choose one picture of them;
the picture becomes the party's canonical reference image. In the party, add
more reference images, add its accounts by a profile address or by a site and
handle, and answer the links the lab suggests. Each confirmed account lists its
listings: **Map** reads one afresh, **Update** catches a complete one up,
**Resume** carries on a partial one, **Stop** ends a run and **Download** saves
the files of its posts not saved yet. Open a listing to see its posts; a slot
whose tags name one of the party's accounts is marked **Tagged here**, which is
a hint, not a verdict.

**Tagged review** in the party lists each picture its accounts were tagged in,
co-authored, found on or posted, one tile per file, with where it came from
and why it is there. The filter shows the unjudged, depicted or absent
pictures with a count for each; **Load more** reads the next 48. Judge a
picture with **Depicted**, **Absent** or **Clear judgement**, or from the
keyboard: the arrows, Home and End move between tiles, K marks depicted, X
absent and C clears. A tile says **Saving** while its verdict is stored. A
judged picture stays where it is, its image dimmed, until another state is
chosen, and a line under the filter counts them. **Use as reference image**
adds a still picture to the party's reference images; it is held back, with
the reason, on a picture judged absent.

**Duplicates** shows near-identical copies among the party's pictures side
by side, with each copy's size, how many posts use it and its verdict. When a
group's judged copies agree and some are unjudged, **Apply to group** gives
the unjudged ones the same verdict; nothing is applied until it is pressed,
and the group then says how many copies took it.

The open party is kept in the page address as `?party=<id>`, so a reload
reopens it.

| Platform | Address to add an account by | Reads |
| --- | --- | --- |
| Instagram | `https://www.instagram.com/name/`, also `/reels/` and `/tagged/` | grid posts, carousels, reels |
| OnlyFans | `https://onlyfans.com/name`, also `/media` | media posts |
| TikTok | `https://www.tiktok.com/@name` | videos and photo posts |
| VSCO | `https://vsco.co/name`, also `/gallery` | images; videos are listed but not saved |

The address has to name a profile: the form refuses the address of a single
post (`/p/`, `/reel/`, a TikTok `/video/` or a VSCO `/media/` page).

Instagram is not read through a driven browser. The window you sign in with
only keeps the sign-in; mapping runs [gallery-dl](https://github.com/mikf/gallery-dl)
over that profile's cookies, so gallery-dl must be installed
(`SOCIAL_MAPPER_GALLERY_DL` names it when it is not on the path). gallery-dl
waits several seconds between requests, so a long profile maps slowly.

Known limits: Instagram stories and highlights are not read. VSCO's own
site answered a driven browser's listing request with a Cloudflare challenge
(403) on 2026-12-01; the lab reports that as **Sign in to vsco, then map
again**, and whether a sign-in clears it is not yet known. TikTok hands a
video's address to the browser session that asked for it, so saving one from
outside the browser can be refused. A VSCO video is a stream of segments and
has no single file to save.

Data lives in `~/.local/share/beep-social-mapper` (`SOCIAL_MAPPER_DATA`
overrides it): `sessions` holds the browser profiles, with their sign-in
cookies, and `library` the party library: `library.db` (SQLite) with the
parties, accounts, links, surfaces and posts, `assets` the files kept once
under their SHA-256, and `parties` a generated view of them by party. The
window reads a file through `/assets/<sha256>`.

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

**Download** saves the slots of a listing's posts that have no file yet; a file
the lab already holds is not fetched again.

## Try it without an account

```bash
bun run standin
```

```bash
SOCIAL_MAPPER_ONLYFANS_ORIGIN=http://127.0.0.1:3942 SOCIAL_MAPPER_ONLYFANS_ENTRY=/signin SOCIAL_MAPPER_ONLYFANS_MEDIA=127.0.0.1:3942 SOCIAL_MAPPER_DATA=/tmp/social-mapper-standin bun run dev:tauri
```

The stand-in serves three posts for each browser-read platform behind a cookie
sign-in. Add a party with the account `https://onlyfans.com/example` and map
its posts. TikTok and VSCO take the same three
settings under `TIKTOK` and `VSCO`, and their stand-in profiles are
`https://www.tiktok.com/@ttexample` and `https://vsco.co/vscoexample/gallery`.
Instagram has no stand-in: gallery-dl always asks the real site.

## Who may call the server

The server opens browser windows and writes files, so it answers only requests
that carry the token made for the launch and that no page of another site
sent. `dev:all` makes the token; the window's dev server adds it to `/rpc`
and `/assets` requests, so the page never holds it.

## Not built yet

- A packaged build: the shell does not start the server outside `tauri dev`.
- Removing a listing, a party or a sign-in from the window.
- A view of who follows whom; a displaced claim shows only as a notice.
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
