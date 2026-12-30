---
title: Preserve CLI Kit leaves and keep workspace identities private
date: 2026-12-30
reversal: Restore the CLI Kit wildcard maps and registry imports, remove both identity modules and regenerate shared aliases with tsconfig-sync.
---

Derive Repo CLI Kit and Repo Workspaces identifiers from the identity root
inside each package. Keep the command error example on its original
`repo-cli` namespace. Name CLI Kit leaves recursively, including nested
indexes. Retain the existing Repo Workspaces export map and its package-local
aliases so tests can exercise discovery without widening shared imports.

Against `af0154a773f`, compare every non-internal runtime export by file,
name, resolved schema identifier, string key and literal tag. All 386 entries
matched, counting re-exports, 142 identifiers, seven keys and 27 tags.

The maps cover all 55 distinct public paths found in double-quoted
TypeScript and TSX imports. Resolve the roots, module paths and hypothetical
future files in isolated source and publish layouts using placeholders.
Each accepted 57 requests and rejected eight internal paths and two future
files. Shared TypeScript and Vitest resolution agreed. The workspace
integration suite also passed against this checkout.

A separate TypeScript consumer of the emitted declarations accepted all
57 public paths, 386 named runtime exports and two explicit imports of
`CheckoutFacts` and `DependencyGraph`. It rejected the eight internal paths
and both attempts to import private identity names through public leaves.
