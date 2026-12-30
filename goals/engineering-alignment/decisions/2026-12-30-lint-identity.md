---
title: Load the lint package identity without the workspace registry
date: 2026-12-30
reversal: Restore the five registry imports and remove the private composer.
---

The editor and CI load these rules as plugins. Derive the existing
`lint-rules` slug from the identity root so plugin startup does not
require loading the registry for rule identifiers. Keep every rule suffix,
plugin name, diagnostic and entry point unchanged. The existing explicit
maps already exclude the private composer.

The cache policy also has a private composer. Export only the package
root, index, cache entry and package metadata. The previous wildcard
allowed TypeScript and Vitest to address private implementation files
even though the package blocked deep cache imports. Restore the old
registry import and wildcard maps and regenerate aliases to reverse this.
