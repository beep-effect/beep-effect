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
