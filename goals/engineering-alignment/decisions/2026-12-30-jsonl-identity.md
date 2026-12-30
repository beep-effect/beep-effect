---
title: Derive JSONL identifiers from the root and keep byte counting private
date: 2026-12-30
reversal: Restore the registry imports and both previous export maps, remove the local aliases and regenerate workspace aliases.
---

The line reader uses a package-local identity so callers can read journals
without importing the package registry. Pin the existing schema identifiers
in the helper tests. These names must stay stable across the move.

The UTF-8 helper counts bytes for journal offsets. It had an internal
visibility tag but the package wildcard exposed its implementation. Name
each public entry explicitly in both export maps. The package test and
executable example resolve the helper locally.
