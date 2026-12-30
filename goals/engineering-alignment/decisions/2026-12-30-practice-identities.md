---
title: Keep practice identities private and preserve stored identifiers
date: 2026-12-30
reversal: Restore the three registry imports across their consumers and revert the lint fixture and path selection together.
---

The practice domain, use cases and server each derive their own composer from
the registry-free root. Keep the existing slug and every suffix so that schema
identifiers, error tags and service keys remain stable.

The domain naming rule requires a lower-case module name. Use
`src/internal/identity.ts` for domain, contract, web, host and local layers
directly under a slice. Other workspaces keep the composer filename. The
registry check accepts one location per workspace and still rejects foreign
slugs. The private module adds no public entry point.

Shared domain owns its own composer. Four stored schemas still carry the
law-practice namespace. Keep their original annotations in a closed set in
the private module so consumers cannot mint other law-practice names through
shared domain. The nine schema tests pin the symbol, title, identifier, IRI
and CURIE independently of the module. To reverse the shared change, restore
the registry imports and annotation calls together, keeping the tests.

The Intake contract and Matters host use their own slice composers. List
each entry point explicitly in source and published exports. Preserve the
root, index, package metadata and existing nested module paths. A future
file stays private until deliberately exported. To reverse, restore both
maps and the previous registry imports, remove the two private modules and
regenerate aliases with tsconfig-sync.
