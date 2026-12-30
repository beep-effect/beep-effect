---
title: Keep practice identities private and preserve stored identifiers
date: 2026-12-30
reversal: Restore the previous imports and website filenames together with the registry path rule and fixtures.
---

The practice domain, use cases and server each derive their own composer from
the registry-free root. Keep the existing slug and every suffix so that schema
identifiers, error tags and service keys remain stable.

The domain naming rule requires a lower-case module name. Use
`src/internal/identity.ts` for domain, contract, web, host and local layers
directly under a slice and for direct children of `apps/`. Both practice apps
and both sites use this file. Keep website composers private even where
stack code imports them. Other workspaces keep the composer filename. The
registry check accepts one location per workspace and still rejects foreign
slugs. The private module adds no public entry point.

The service generator and registry derive the module name from the same
workspace path. A custom parent such as `apps/services` retains the
composer filename in the preview, generated source and example.

Shared domain owns its own private composer. The explicit
`@beep/shared-domain/identity/StoredIdentity` entry point exposes fixed
annotation records for four shared and eleven Matters schemas, plus the
lookup service key. These names come from the original domain, use cases
and server. Keep the constructor private so consumers cannot generate
arbitrary identifiers in another package namespace. The lookup key must
retain its literal type as well as its runtime value. To reverse, restore
the registry dependencies and annotation calls together and keep the tests.

The Intake contract and Matters host use their own slice composers. List
each entry point explicitly in source and published exports. Preserve the
root, index, package metadata and existing nested module paths. A future
file stays private until deliberately exported. To reverse, restore both
maps and the previous registry imports, remove the two private modules and
regenerate aliases with tsconfig-sync.
