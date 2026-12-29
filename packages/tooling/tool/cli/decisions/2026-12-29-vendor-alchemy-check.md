---
title: The Alchemy check proves the pin from the checkout alone and lists every disagreement
date: 2026-12-29
reversal: Delete the check subcommand and its lint:vendor-alchemy step in Repo Sanity. alchemyCheck, installWithoutRegistry and RefusingProxy stay while the repin runs them, and the archives keep installing through the overrides.
governs:
  - src/commands/Vendor/internal/AlchemyCheck.ts#problems
  - src/commands/Vendor/internal/AlchemyCheck.ts#alchemyCheck
  - src/commands/Vendor/internal/AlchemyInstall.ts#installWithoutRegistry
  - src/commands/Vendor/internal/RefusingProxy.service.ts#RefusingProxy
enforcedBy:
  - test/vendor-alchemy.test.ts#check
  - test/vendor-alchemy.test.ts#install proof
  - test/vendor-alchemy.test.ts#refusing proxy
  - test/ci-lane.test.ts#always checks workflow policy, catalog usage, home paths, decision pointers, coverage owners, the Alchemy vendor pin, shadcn lint and the repo-wide scans
---

`vendor/alchemy/sources.json` is the record. The check compares each archive's size and SHA-256 with it and refuses any unlisted archive and any package from a commit other than the pin's own or the Distilled commit it pins. It also compares the overrides, catalog, workspace ranges, patch keys, the README section and every `bun.lock` entry, which must name the kept file, carry that file's hash and contain no build registry address.

- With a warm cache Bun neither refreshes nor verifies the hash of a local archive whose path is unchanged: a 2026-12-29 probe changed the bytes, and `bun install` and `bun install --frozen-lockfile` both reported no changes. A warm cache hides a stale hash, so the repin writes each hash and Repo Sanity runs the check on every pull request, a Markdown-only one included.
- Peer ranges are left as written, since the overrides decide what installs. A package of the family taken from a named catalog is refused, because the repin writes only the default catalog.
- Registry hosts compare without case and without a final dot. An address is recognised by decoding `RegistryAddress`. `S.is` on that transformation tests the decoded side and refused every valid address.
- `--install` installs a copy frozen with `--ignore-scripts` from an empty cache, behind a local proxy that refuses the registry hosts and plain HTTP. It fails if any request reached them, if nothing went through the proxy, if `bun.lock` changed, or if a pinned package is missing, at another version, or lacks the notice of the commit it was built from.
