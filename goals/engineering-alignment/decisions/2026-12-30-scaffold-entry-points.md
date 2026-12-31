---
title: Start new packages with only the root and manifest public
date: 2026-12-30
reversal: Restore wildcard source and publish entries for non-ecosystem packages and their generated alias expectations.
---

A generated package starts with one source module. A wildcard would expose
every subsequent file through package resolution and generated workspace
aliases. Share the ecosystem package's root and manifest entries across
package templates, including package-like runtime proof apps. Authors add
a named source and publish entry when they intend a new public import.

Existing manifests keep their own maps. The synchronization test adds a
private source module and checks that TypeScript and Vitest retain the
same aliases without exposing that module.
