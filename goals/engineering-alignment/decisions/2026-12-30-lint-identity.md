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
