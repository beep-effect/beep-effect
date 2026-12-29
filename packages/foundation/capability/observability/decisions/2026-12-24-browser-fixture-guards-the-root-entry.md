---
title: The browser fixture, not the package tsconfig, keeps Node out of the catalog entrypoint
date: 2026-12-24
reversal: "Remove `node` from the types of the three package tsconfig files, then give every server source its platform types another way."
governs:
  - test/fixtures/browser/optional-node.d.ts#process
enforcedBy:
  - test/Boundary.test.ts#checks the catalog entrypoint in a program without Node or Bun types
  - test/Boundary.test.ts#typechecks browser-safe and server-safe fixtures
---

The package tsconfig names the `node` types, because the server sources use `URL`, `TextDecoder`,
`Response` and `globalThis.process`. It also covers the browser entrypoint, so it cannot prove that entrypoint safe.
`test/fixtures/tsconfig.browser.json` proves it: its program holds the catalog entrypoint and what that imports,
with the DOM library and without Node or Bun types.
`optional-node.d.ts` limits the optional process lookup to platform, architecture and two built-in modules.
The utilities use only `existsSync`, `fileURLToPath` and `pathToFileURL`. The browser fixture rejects
expanded access to Buffer, environment variables, file reads and URL parsing through Node.
The package test tsconfig excludes these declarations so server tests keep the real Node types.
Rejected: no `node` types in the package tsconfig, because the package does not compile then.
Rejected: Node types in the browser fixture, because it would accept any Node API.
