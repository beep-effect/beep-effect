---
title: Schema identifiers come from a package-local identity leaf, not the registry
date: 2026-12-29
reversal: "Import `$GithubCommandsId` from `@beep/identity/packages` in src/WorkflowCommand.ts and delete src/internal/GithubCommandsId.ts. The identifiers do not change, so stored values keep matching."
governs:
  - src/internal/GithubCommandsId.ts#$GithubCommandsId
enforcedBy:
  - test/GithubCommandsIdLeaf.test.ts#keeps every identifier, IRI, CURIE and title AnnotationProperties mints
  - test/GithubCommandsIdLeaf.test.ts#derives the same identifiers as the standalone root
  - test/GithubCommandsIdLeaf.test.ts#loads the identity root, never the identity registry, from either public leaf
---

`src/internal/GithubCommandsId.ts` builds the composer from `@beep/identity/Root` with the slug `github-commands`, the same slug as the registry entry. `bun run beep lint identity-registry` requires that path and slug. It rejects runtime registry imports in source and tests even when a package has no local leaf.
Loading `@beep/identity/packages` pulled in the composers of every workspace package to mint the identifiers of one schema.
The identifiers, IRIs, CURIEs and titles are pinned as literals, so a changed slug or root fails a test instead of silently renaming stored identifiers.
Identity tests compare the registry entry with the standalone root. The GitHub Commands tests use the root directly.
