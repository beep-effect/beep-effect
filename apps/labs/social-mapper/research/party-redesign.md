# Party-centred redesign

Design record for rebuilding the lab around a `Party` instead of a profile URL.
Each locked decision becomes a file under `decisions/` in the change that lands
the declaration it governs; until then this file is the record.

## Why

Today the root record is `Inventory`, one per listing URL. `Account` exists only
as a value inside a `Post` or `Profile`. A person with three Instagram accounts
is three unrelated inventories, a renamed handle orphans its inventory, the same
picture posted twice is stored twice, and a post the person is tagged in is
filed under the tab it was found in with no record of whose post it is.

## Shape

```
Party ──< AccountLink >── Account ──< Surface ──< Post ──< MediaSlot >── Asset
  │        (basis)        (platform,   (posts,    (author,   (ordinal,    (sha256,
  │                       native id,   reels,     tagged     tags[])       pHash,
  └──< ReferenceImage     handle*)     tagged…)   accounts)                bytes)
                                                                │
                              Depiction(party, asset) ──────────┘
```

- `Party` comes from `@beep/party-domain`: `Person | Organization | CollectiveAgent`.
- `Account` is its own entity, keyed by platform and native id. The handle is a
  mutable attribute. An account may have no party.
- `AccountLink` joins a party to an account and carries its basis.
- `Surface` is one listing of one account (posts, reels, tagged, stories). The
  present `Inventory` becomes the crawl state of a surface.
- `Asset` is one distinct file. A post holds slots that point at assets.
- `Depiction` is one judgement per party and asset.
- Follower and following are edges between accounts, each with an observation
  time. Party-to-party relations are derived through links.

## Locked decisions

### D1. Party types are reused; the link is the lab's own (2026-11-29)

Import `Party`, `PartyId` and the identifier values from `@beep/party-domain`.
The lab owns `AccountLink{party, account, basis}`; `basis` says whether the
operator declared the link or the app suggested it (for example from a bio link
through `Profile.elsewhere`). No claim ledger in the lab.

Reason: one Party vocabulary in the repo, without making "Add Party" a series of
ledger writes. On promotion a link maps onto an `AccountControl` assertion.

Rejected: the full party slice (evidence machinery the lab does not need yet);
a lab-local Party (a second definition to reconcile later).

### D2. Depiction is modelled now and judged by hand (2026-11-29)

`Depiction{party, asset, verdict, producer}` with verdict
`unjudged | depicted | absent` and producer `human | model`. This rewrite ships
a review screen where the operator keeps or excludes images, pre-sorted by the
per-image `PersonTag`s. Face matching arrives later as a second producer behind
a port, with no schema change.

Rejected: lifting the CLI's `MatchPerson` matcher in this rewrite (about 7,000
lines and onnxruntime in the first cut); schema with no review screen.

### D3. A party has a reference set with one canonical image (2026-11-29)

A party holds one or more reference images and marks exactly one canonical.
"Add Party" asks for one. Any mapped asset can be promoted to a reference. The
set is what a face matcher will read.

Rejected: exactly one image (the set would be a new concept later); optional
image defaulting to an avatar (poor reference for organisations).

### D4. Asset identity is exact; near-matches are grouped (2026-11-29)

An asset's identity is its SHA-256 (`@beep/schema/Sha256`). A perceptual hash is
stored beside it. Near-matches form a group whose lead is the best-quality copy;
no member is discarded.

Reason: platforms re-encode, so a picture cross-posted to Instagram and X is
rarely byte-identical.

Rejected: exact only (misses most cross-platform duplicates); perceptual
equality as identity (a false match silently loses a distinct image).

### D5. SQLite holds the model (2026-11-29)

One database file through `@beep/sqlite`, inside the existing Bun server. The
driver loads sqlite-vec, so face embeddings for the later matcher fit in the
same file.

Rejected: PGlite (heavier start, needs pgvector later); the JSON key-value
store (duplicate and tagged queries become full scans).

### D6. The new library starts empty (2026-11-29)

The rewrite uses a new data folder and never reads the old one. The old
downloads and inventories stay on disk untouched; saved browser sign-ins are
kept. No import code.

Rejected: a one-off import (post identity recoverable only from filenames);
deleting the old files.

### D7. Files live under their hash, with a generated party view (2026-11-29)

Each asset is stored once under its SHA-256. A tree of hard links,
`parties/<party>/<platform>/<handle>/<date>_<post>_<n>.<ext>`, is a browsable
view rebuilt from the database. The view is never read back as truth.

Rejected: hash store only (opaque to a file manager); party folders as the
store (a rename moves real files, identity depends on paths).

### D8. Account edges are filled from what is already seen (2026-11-29)

`AccountEdge{from, to, relation, observedAt}` with relation
`follows | tagged | mentioned | collaborated`. This rewrite fills it from tags,
mentions and collaborators. Follower-list crawling is added per site later into
the same edge.

Rejected: crawling Instagram lists now (the request pattern most likely to get
a signed-in account challenged); counts only (no home for tagged-by relations).

### D9. A tag is a hint and never a verdict (2026-11-29)

A `PersonTag` naming one of the party's accounts sorts the image to the top of
the review queue and marks it "tagged here". It writes no `Depiction`. Only a
human or a model produces a verdict.

Reason: posters tag the wrong image or only the first one, and the depicted set
is the later matcher's ground truth.

Rejected: a tag counting as depicted; tagged in and untagged out per gallery.

### D10. Three phases, one pull request each (2026-11-29)

1. Schemas, service contracts, SQLite store, asset store and services, tested.
2. The interface: Add Party, reference images, link accounts, map.
3. Tagged review and duplicates views.

Rejected: one pull request for everything; schemas only, then stop.

## Settled without a question

- An account is added by URL or handle and resolved to its native id on the
  first fetch. A platform that exposes no native id keys the account by handle.
- An account seen only as an author, tag or mention is recorded with no party.
  Nothing creates a party except the operator.
- `Depiction` is per party and asset, so a judgement carries to every slot the
  asset appears in.
- Perceptual grouping covers images. Videos are grouped by exact hash only.

## Calls made while building phase 1 (agent-decided, reversible)

- An account links to at most one party (`AccountClaimed`). A joint account is
  a `CollectiveAgent` party. Reversal: drop the claim check in `Links`.
- A stored post may name no surface, so a pasted link can be recorded.
- Posts carry a surrogate `PostId`; not every site exposes a native post id.
- A party's near groups cover assets from its confirmed accounts, its reference
  images and any asset judged `depicted` for it.
- "Unjudged" is the absence of a `Depiction` (`Option`), not a stored verdict.
- The perceptual hash is the CLI's 144-bit hash with a 12-bit near threshold,
  ported into the lab because the CLI's copy is not importable. Promote one
  copy to a shared package when the face matcher is lifted out of the CLI.
- Phase 1 added the new store and mapping path beside the old `Inventory`
  path; phase 2 switched the interface over and deleted the old path.
- The schema is versioned through `effect/sql/Migrator` with its own
  `social_mapper_migrations` table; phase 1b ships migration 1. Reversal: a
  numbered migration that drops or reshapes the tables.
- Near groups are computed on read (perceptual-hash pairs within 12 bits,
  joined into connected components through `effect/Graph`), not stored. A
  party's set covers pictures in posts its confirmed accounts published, its
  references and pictures judged `depicted`. Reversal: a `near_groups` table
  filled on ingest.
- The party view is built in `parties.next/` and swapped in whole. The
  previous view is set aside as `parties.previous/` and put back if the swap
  fails, so a rebuild never leaves a stale link or no view at all. A party
  whose label clashes with another party's folder gets `<label> (<id>)`, and
  the suffixing repeats until every folder name is unique. A link name longer
  than 100 characters keeps a readable head and ends in a 16-character digest
  of the post key.
- An asset row keeps the file extension the sniffer found, because no
  media-type-to-extension map exists in the repo.
- Re-recording a post keeps every slot's saved asset, including slots past
  the end of a shorter gallery the site now shows. When the site names a
  media id for both the saved item and the fresh one, the asset follows the
  media id, so a reordered gallery keeps each picture with its item; without
  ids it stays with its position.
- `Accounts` gained `get`, and `Assets` gained `locate` (the file of a held
  asset, for serving bytes); both were missing from the phase 1a contracts.
- Instagram tags carry no position: gallery-dl 1.32.17 emits `tagged_users`
  as `{id, username, full_name}` only.

- Account and post ids are never reused: `accounts.seq` and `posts.seq` are
  `AUTOINCREMENT`, so a deleted row's number is not handed out again and an
  id kept elsewhere cannot come to mean a different account or post.
  Reversal: drop `AUTOINCREMENT` from migration 1, or a later migration that
  rebuilds the two tables without it.
- A fold records the absorbed account id in `account_aliases` against the
  survivor. `Accounts.get`, the link and post stores and `SurfaceRuns`
  resolve ids through it, `Posts.record` resolves every id it collected and
  drops duplicates, and the fold rewrites the absorbed id inside stored
  suggestion bases and surface keys. Reversal: drop the table and the
  lookups, and treat an absorbed id as not found again.
- When a fold would leave two confirmed claims on one account, the survivor's
  link wins and the absorbed account's confirmed claim on another party is
  kept in `displaced_links` (party, survivor, absorbed id, basis, time),
  readable through `Links.displaced`. Reversal: drop the table and the read,
  and let the fold discard the losing claim as before.
- Renaming a handle-only account onto a handle another account holds fails
  with `HandleTaken`; only an account with a native id may take the handle,
  and then the holder is folded into it. Reversal: drop the `vacant` check
  in `recordHandleChange` so the rename folds in either direction.
- A surface run skips a post that fails for a reason a retry will not change
  (`Unavailable` as missing or private, `AccountUnresolved`) and lists it in
  `Surface.skipped`; a challenge, a mapper failure or a storage failure still
  stops the run. Reversal: remove the `passable` catch in
  `surface.runs.ts` so every failure stops the run again.

## Calls made while building phase 2 (agent-decided, reversible)

- `PartyAccounts` lists confirmed accounts only and drops the basis, which
  the accounts list needs, so `PartyLinks` (backed by `Links.linksOf`) lists
  every link of a party with its account and basis, proposed and dismissed
  suggestions included. `PartyAccounts` stays for callers that want kept
  accounts only. Reversal: delete `rpcs/PartyLinks` and `Links.linksOf`, and
  have the window read `PartyAccounts` without suggestions.
- `LinkDisplaced` serves `Links.displaced` keyed by account. The window asks
  it for each account linked to the open party and lists the answers as
  notices. Reversal: delete `rpcs/LinkDisplaced` and the notice list.
- The old path is gone: the `InventoryList`, `MapRun`, `MapStop`,
  `MapWatch`, `Download`, `Posts`, `Items`, `Profile` and `Connections`
  operations, `library.ts`, `store.ts`, `download.ts`, the inventory model
  and `MappedItem.fetchable`, with their tests. The readers, `runs.ts`,
  `surface.runs.ts` and `surface.download.ts` stay. Reversal: restore the
  files from the commit before phase 2.
- `inventory.ts` kept only the standing of a crawl and became `standing.ts`
  (identity `core/standing`). Reversal: rename it back.
- `LibraryRpcs` became `SessionRpcs` (sign-in, sessions and platforms), and
  `LabRpcs` merges it with `PartyRpcs` as the one group the window calls.
  Reversal: rename the group and its span names back.
- A browser profile now opens one shared window, and every tab of a session
  is a page of it: tabs share the session (a lock of 64 permits, one per
  tab), and a sign-in or a forget waits for all of them. Before, a session
  held one tab at a time, and a surface run deadlocked when it reread a post
  through the reader while its own mapper still held the tab. Reversal:
  restore the one-permit lock and a window per tab, and make `SurfaceRuns`
  reread posts after the page is released.
- The stand-in serves real PNG and MP4 bytes, and post 301, so a download
  through it is kept by the asset store. Reversal: none needed; the old bytes
  only passed because nothing checked them.
- A listing the window offers for an account shows as not mapped until it is
  mapped; mapping creates its surface. Offered listings: Instagram posts,
  reels, tagged and stories; X tweets and media; YouTube videos and shorts;
  Facebook posts and photos; Snapchat profile and spotlight; Threads posts;
  Reddit submitted; one listing for every other site. Reversal: change
  `offeredListings` in `src/client/View.ts`.
- Live progress is polling: while any listing of an account is mapping, the
  window reads its surfaces every second and its open posts with them, and
  stops once none is. `SurfaceMapWatch` stays for other callers. Reversal:
  follow `SurfaceMapWatch` from the run atom instead.
- The add-party dialog asks for a kind, a name and one picture; an
  organisation starts with no organisation kind and a collective as
  `other`. Reversal: add the two fields to the dialog.
- The window follows the shared design-system lint: the party list takes one
  of four columns rather than a fixed 18rem, and card spacing sits on a plain
  wrapper inside each card. A listing's Stop, map and Download buttons are
  separate components, each showing its own error, so the complexity audit
  passes; a Stop error now goes away once the run stops. Reversal: restore the
  arbitrary column width and one `Actions` component, and exempt them from
  `lint:shadcn` and the fallow audit.
- Browser QA round 107 fixes:
  - One mutation (`editReferences`) carries every change to a party's
    reference images. A refusal shows once, under the image row, and the next
    successful change replaces it. Reversal: go back to one mutation per image
    and action.
  - The canonical image's Remove is disabled, with a note saying why, rather
    than offered and refused; the server still refuses it with
    `CanonicalRemoval`. This replaces the brief's "removing the canonical one
    shows the error". Reversal: enable the button again.
  - Opening another party forgets the rename and the account form, along with
    their results (`forgetDrafts`, written by `selected`). Reversal: drop that
    write.
  - A refusal in the add-party dialog shows under its field (`aria-invalid`,
    `aria-describedby`) and clears when that field changes. The form starts
    over when the dialog opens, not when it closes. The detail panel keeps the
    previous party until the new one's profile has been read (`shown`).
    Reversal: show the refusal under the form again, clear the fields in
    `create`, and render from `selected`.
  - A rename keeps its input, read-only and "Saving", until the profile shows
    the new name. Reversal: close the rename as soon as `PartyRelabel`
    returns.
  - The file chooser starts empty after each upload: it is keyed on the
    party's upload count. Reversal: drop the key.
  - The dialog is capped at `max-w-md`. A scrim of `bg-background/70` with a
    blur sits under it, because the shared overlay (`bg-black/50`) barely
    shows on the dark theme and `@beep/ui` takes no overlay class. Reversal:
    remove the scrim, or give the shared dialog an overlay variant.
  - Map is the primary listing action until the listing is complete or
    partial; after that Download is. Make canonical sits in a wrapper that
    takes `bg-muted` on hover, since the outline variant barely changes in
    dark mode. Long party names truncate, and "Add another" sits above its
    input. Reversal: the variant props and wrapper in `Surfaces.tsx`,
    `PartyDetail.tsx` and `PartyList.tsx`.
- Browser QA round 109 fixes:
  - Editing the account form clears a settled refusal of it (`entry` is a
    writable over a private atom, which `addAccount` writes so it never resets
    itself). The refusal is tied to the input with `aria-invalid` and
    `aria-describedby`. Reversal: make `entry` a plain atom again.
  - Reference tiles keep their order while they are held (`tiles`, through
    `steadyOrder`), so Make canonical moves only the badge. The canonical
    tile's Remove is remounted disabled (keyed on canonical), so it never
    fades from enabled. Reversal: map `ReferenceSet.all` and drop the key.
  - Tile buttons sit in a wrapper that takes `bg-accent` and a
    `foreground/30` ring on hover. Reversal: the `Lift` wrapper in
    `PartyDetail.tsx`.
  - The party list shows the kind under the name in small muted text, and
    long names truncate with a title. The detail header is a fixed `h-9` row
    in both modes. Reversal: put the badge back beside the name and drop the
    fixed height.
  - The open party is kept in the address as `?party=<id>`, written with
    `history.replaceState` on every choice and read when the window starts.
    `Atom.searchParam` was not used: it writes after a 500 ms debounce and
    replays through `pushstate` events, which a reload inside that window
    loses and which leak between tests. `index.html` paints the dark
    background (`#09090b`, the brand's dark surface-0) with
    `color-scheme: dark` before any CSS loads. Reversal: drop the address
    write and the inline style.
  - `AccountClaimed` already carried the owning party (`holder`), so no
    contract change was needed: `Trouble` names the holder from the party list
    and makes the name a button that opens it. Reversal: return the generic
    sentence from `trouble`.
  - Account rows give the site badge a fixed `w-20` column, and listing
    tables are `table-fixed` with shared column widths, so handles and columns
    line up across rows and tables. Reversal: drop the wrapper and the
    `colgroup`.
- Browser QA round 111 fixes:
  - The detail no longer calls `PartyGet`. `profile(party)` is taken from the
    `PartyList` read (`src/client/Profiles.atoms.ts`), so the party-list
    thumbnail and the tiles always change in the same render. Reference
    changes, renames and adds stay pending until that list has been read
    again. While a change is pending each tile is `aria-busy` and its buttons
    are disabled, with no hover. Reversal: read `profile` from `PartyGet`
    again and return from the mutations as soon as the server answers.
  - Rename focuses and selects the name; Save, Cancel and Escape give focus
    back to Rename. Save keeps a fixed `min-w-16`, so Cancel does not move.
    Reversal: the `grab` and `backToRename` refs in `PartyDetail.tsx` and the
    width.
  - The claimed-account refusal names its holder as an inline
    `<a href="?party=<id>">`, which opens the party in place. It inherits the
    sentence's size, has no padding, is underlined on hover, and the period
    follows it directly. Reversal: the link-variant `Button`.
  - On wide screens the Parties aside is sticky with its own scroll
    (`md:sticky md:top-0 md:max-h-screen md:overflow-y-auto`, with
    `md:-mt-4 md:py-4` keeping it level with the detail and 16px from the
    top once stuck). Reversal: drop those classes.

- A window opened before the library server listens heals by itself
  (browser finding after round 111: `bun run dev:all` starts Vite and the
  server together, and the Vite proxy answers `/rpc` with 502 for about a
  second).
  - Every read the window opens with (`parties`, `platforms`, `links`,
    `displaced`, `surfaces`, `posts`) runs through `booted` in
    `client/Client.ts`. It retries only `RpcClientError`, the client's own
    "could not reach the server" failure; a refusal from the server stands at
    once. The wait is the `Patience` reference: from a quarter second,
    doubling, six times (about sixteen seconds), which a test overrides
    through the transport layer. `platforms` had an unbounded two-second
    retry of every failure; it now uses `booted` like the rest.
  - While it waits the atom holds a waiting `LibraryUnreachable` with its
    last answer, which `Trouble` shows as a muted `role="status"` line,
    "Waiting for the library server". Once `Patience` runs out it shows "The
    library server did not answer." with a "Try again" button. The button
    runs `reconnect`, which invalidates the `library` reactivity key that
    every booted read carries, so all of them read again. The sign-in row
    shows the same lines, where it used to show nothing.
  - The header's "Add party" button shows only once the list holds a party,
    so a window waiting for the server offers no button that cannot work.
  - Reversal: drop `booted`, `Patience`, `library`, `reconnect` and
    `LibraryUnreachable` from `Client.ts`, the `Unreachable` branch of
    `Trouble`, and the `library` keys, and restore the two-second retry on
    `platforms`.

- PR #3715 review, round 1:
  - A party is chosen and the add-party dialog closes as soon as
    `PartyCreate` returns, before the list is read again, so a list that
    cannot be read cannot lead to the same draft being sent twice; the
    failure shows in the Parties panel. `profile` treats a party missing from
    a list that is being read again as still loading, so the new party does
    not flash "no longer kept". The dialog's fields are not cleared on
    success (they would visibly clear while it fades); opening it again
    starts them over. Reversal: wait for the list before choosing and
    closing, as before.
  - Rename and reference changes still wait for the list before they finish,
    but ignore a list that cannot be read: the change stands and the failure
    shows in the Parties panel. Neither can apply twice: a rename to the same
    name is a no-op and the server adds a held picture only once.
  - Adding an account clears the address only if the form still holds what
    was submitted, so text typed while the add was pending stays.
  - Choosing the party that is already open keeps its rename and account
    drafts.
  - A download shows what it came to: how many files it saved, how many were
    already held, and each slot it could not save with the reason.
  - The post grid says "Reading the posts" before the first read, "No posts
    kept" only after a successful empty read, and keeps its tiles while it
    reads again.
  - The claimed-account link opens the holder in place only on an unmodified
    primary click; a modified click opens it as the browser would.

## Calls made while building phase 3 (agent-decided, reversible)

- The library database runs with `PRAGMA synchronous = NORMAL`. SQLite's
  default in write-ahead mode syncs the file at every commit; with other work
  writing to the same disk, one judgement then took 0.4 to 6 seconds
  (measured through the browser, QA round 118) while reads took 10 to 20
  ms, and a tile sat on "Saving". `NORMAL` syncs at checkpoints: a commit
  survives the process ending, and a power cut can lose the last commits but
  cannot corrupt the file. Reversal: delete the pragma line in
  `LibraryDatabase.layer`.
- A stored change waits at most five seconds (`rereadWait`) for the read
  that follows it, so a read that never settles cannot hold a control busy.
  Reversal: drop the timeout in `Review.atoms.ts` and `Party.atoms.ts`.
- The review is one unit per held file, not per slot. A file posted in
  several places is one tile listing every source, the strongest first, and
  the tile shows the lead source with "+N more". Pictures in the party's own
  posts are included, so the reasons run from a tag on the picture through
  a tag elsewhere in the post, a co-author credit, the tagged tab, its own
  post, to another listing of its own (`ReviewHint`). Items sort by their
  strongest reason, then newest, then undated. Reversal: one item per slot
  and only posts with a tag, which drops `ReviewHint` back to the tag hint.
- `ReviewQueue` answers one page (`ReviewWindow`: state, offset, limit up
  to 200) with the total for that state, instead of a stream of every item.
  The new `ReviewCounts` answers how many items stand in each state. The
  window reads 48 at a time and "Load more" reads deeper, in requests of at
  most 192. Reversal: stream the queue again and count on the client.
- A judgement does not re-read the review. The tile shows the stored call
  through a per-window overlay (`rulings`), so a picture judged out of the
  shown state stays where it was until another state is chosen. A later
  read ("Load more") keeps the shown order and keeps a picture judged away
  in place (`keptInPlace`). The counts are re-read before the judgement
  finishes, and the tile's buttons stay disabled until then. Judging a
  picture to the state it already has does nothing, so no change applies
  twice. Reversal: re-read the page after each judgement and let it reorder.
- The keys on a focused tile are the arrows, Home and End to move, K for
  depicted, X for absent and C to clear. A key with Ctrl, Alt or Meta held
  is left to the browser. Reversal: rebind in `Review.tsx` (`keyed`).
- "Use as reference image" sends the existing `ReferenceAdd` with a held
  source (`ReferenceEdit.promote`), so no new operation was needed. It shows
  only for still pictures, and a picture already in the reference set shows
  a "Reference" badge instead. Reversal: drop the button.
- A `Duplicates` service turns `Assets.nearGroups` into groups of held
  copies, each with its size, every stored post that uses it and the party's
  verdict. `NearGroups` now answers these groups instead of bare hashes.
  Reversal: answer the hash groups and have the window read each copy.
- `Assets.nearGroups` now covers the same pictures as the review: posts the
  party's confirmed accounts published, co-authored, are tagged in or were
  found on, plus its references and anything judged depicted. Before, it
  only covered posts they published. Reversal: restore the narrower
  `touched` set in `asset.layer.ts`.
- "Apply to group" shows only when the judged copies of a group agree and
  at least one copy is unjudged. The window then judges the unjudged copies
  one by one with `DepictionJudge`; there is no group operation on the
  server. Each copy shows its verdict once it is stored. A failure partway
  keeps the copies already judged, shows the failure, and reads the groups
  and counts again, so the offer then covers only the copies still unjudged.
  Reversal: add a server-side group judgement in one transaction.
- `AssetNotFound` reaching the window reads "That picture is no longer held
  by the lab." Reversal: let it fall back to the generic words.
- `postAddress` moved from a private helper of the post grid to an export of
  `View.ts`, so the review and the duplicates link the same way. Reversal:
  inline it again.
- `ReviewSource.author`, `AssetUse.author`, `DuplicateGroup.lead` and the
  `foundOn` key carry their schema class directly, without `annotateKey`:
  piping an annotation onto an opaque class field lost the class type.
  Reversal: none needed; the field descriptions live on the classes.
- No migration: the review, the counts and the groups are computed from the
  tables phase 1 made. Reversal: none needed.
- Displaced claims keep the phase 2 notice. There is no follower view.

## Gaps this exposes in the current code

- `PersonTag` exists in `content.ts` but nothing fills it. The Instagram reader's
  wire record (`sites/instagram.ts`, `WireFile`) carries no tags or
  collaborators; gallery-dl emits per-item `tagged_users` and `coauthors`, and
  the reader has to decode them before the tagged review can sort by them.
- `SavedFile` records a path and a byte count and no hash.
- `SiteId` and `Handle` are private plain strings; they give way to
  `NativeAccountId` and `NormalizedHandle` from `@beep/party-domain`.
