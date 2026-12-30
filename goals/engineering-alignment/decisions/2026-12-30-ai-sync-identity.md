---
title: Generate AI Sync schemas against the package composer
date: 2026-12-30
reversal: Restore the previous import in the renderer and its consumers, regenerate schemas and restore the wildcard maps and aliases. Remove the tooling identity inclusion from the documentation lint configuration.
---

Resolve the composer relative to the generated file so offline configuration
validation loads only the package identity. Retain the generated module
suffix in schema identifiers. Keep both generated entry points explicit
because existing consumers can import them directly.

Generate the schema from the renderer without accepting changes to upstream
source pins. A change to the identity import provides no evidence for
trusting new upstream content.

Include tooling identity modules in documentation lint by filename so
the general internal directory exclusion cannot hide malformed TSDoc in
new composers.
