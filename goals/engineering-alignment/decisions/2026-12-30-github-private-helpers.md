---
title: Keep GitHub transport helpers behind the package boundary
date: 2026-12-30
reversal: Restore the earlier export maps and helper locations together with their visibility annotations.
---

The GitHub driver exposes its root and each existing public module by name.
The client factory belongs to the token and App implementations. The App error
constructor stays local. Rate-limit decoding belongs with the transport so
basic header reads in GraphQL do not load the resilience schemas.

The package tests resolve internal modules locally. External consumers cannot
use those paths. Compare the fifteen public declaration files with comments
and internal declarations stripped before accepting this migration.
