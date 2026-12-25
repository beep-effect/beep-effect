---
title: The browser fixture, not the package tsconfig, keeps Node out of the root entrypoint
date: 2026-12-24
reversal: "Remove `node` from the types of the three package tsconfig files, then give every server and strict source its platform types another way."
governs:
  - test/fixtures/browser/optional-node.d.ts#process
  - test/fixtures/browser/optional-node.d.ts#UntypedNodeValue
enforcedBy:
  - test/Boundary.test.ts#checks the root entrypoint in a program without Node or Bun types
  - test/Boundary.test.ts#typechecks browser-safe, server-safe, experimental-server and strict-safe fixtures
---

The package tsconfig names the `node` types, because the server and strict sources use `URL`, `TextDecoder`,
`Response` and `globalThis.process`. It also covers the browser entrypoint, so it cannot prove that entrypoint safe.
`test/fixtures/tsconfig.browser.json` proves it: its program holds the root entrypoint and what that imports,
with the DOM library and without Node or Bun types.
`optional-node.d.ts` declares only the optional `process` lookup of the `@beep/utils` barrel, so any other use of
`process` or `Buffer` there is a type error. It also declares `node:fs`, `node:path` and `node:url`, so a direct
import of one of those three is not caught. The test tsconfig leaves the folder out, or it would replace Node's types.
Rejected: no `node` types in the package tsconfig, because the package does not compile then.
Rejected: Node types in the browser fixture, because it would accept any Node API.
