---
title: The browser fixture, not the package tsconfig, keeps Node out of the root entrypoint
date: 2026-12-24
reversal: "Remove `node` from the types of the three package tsconfig files, then give every server and strict source its platform types another way."
governs:
  - tsconfig.json
  - test/fixtures/tsconfig.browser.json
  - test/fixtures/browser/optional-node.d.ts
enforcedBy:
  - test/Boundary.test.ts#checks the root entrypoint in a program without Node or Bun types
  - test/Boundary.test.ts#typechecks browser-safe, server-safe, experimental-server and strict-safe fixtures
---

The package tsconfig names the `node` types. The server and strict sources use `URL`,
`TextDecoder`, `Response` and `globalThis.process`, and until the OpenTelemetry SDK layers were
deleted those types arrived only through the imports of the SDK.

One package tsconfig covers the browser, server and strict entrypoints, so it cannot say that
the root entrypoint is safe for a browser. The browser fixture says it. Its program holds the
root entrypoint and what that imports, with the DOM library and without Node or Bun types.
Before, the fixture included all of `src`, so the SDK imports brought the Node types into it and
the check proved nothing.

The `@beep/utils` barrel reads Node through an optional `globalThis.process`, which is safe in a
browser but still names Node types. `optional-node.d.ts` declares that lookup and nothing else,
so any other use of `process`, `Buffer` or a Node module in the root entrypoint is a type error.
The file declares `node:fs`, `node:path` and `node:url`, so a direct import of one of those
three is not caught there. The declarations are global, so the test tsconfig leaves the folder
out: there they would replace the real Node types.

Rejected: no `node` types in the package tsconfig, because the package does not compile then.
Rejected: Node types in the browser fixture, because it would accept any Node API.
