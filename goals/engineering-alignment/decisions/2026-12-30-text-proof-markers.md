---
title: Preserve nominal verification proofs in Text
date: 2026-12-30
reversal: Restore private markers when lint recognizes type-only private brands and keep the negative type checks.
---

A copy of every public field of a verified source or anchor must still require
verification. Each module-local class declares a protected marker so TypeScript
checks its origin without emitting a runtime field. Neither constructor is
exported. The existing snapshot maps continue to establish proof identity at
runtime.

The receipt tests project each proof onto its public keys and reject assignment
back to the proof type. Removing either marker makes that assertion fail.
