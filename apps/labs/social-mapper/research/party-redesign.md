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
- Phase 1 adds the new store and mapping path beside the old `Inventory` path;
  phase 2 switches the interface over and deletes the old path.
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

## Gaps this exposes in the current code

- `PersonTag` exists in `content.ts` but nothing fills it. The Instagram reader's
  wire record (`sites/instagram.ts`, `WireFile`) carries no tags or
  collaborators; gallery-dl emits per-item `tagged_users` and `coauthors`, and
  the reader has to decode them before the tagged review can sort by them.
- `SavedFile` records a path and a byte count and no hash.
- `SiteId` and `Handle` are private plain strings; they give way to
  `NativeAccountId` and `NormalizedHandle` from `@beep/party-domain`.
