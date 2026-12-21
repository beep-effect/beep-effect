---
title: "P3 SCIP adapter owns a decoded JSON index and hashes only definition spans"
date: 2026-12-21
reversal: "Move the adapter to a generated driver package when a binary SCIP loader is needed, keeping the SymbolResolver contract"
---

The first local adapter lives beside the existing SymbolResolver contract and
consumes the JSON document form of an existing SCIP index. This narrows the
P0 plan's separate binary-driver work: no indexer, subprocess or external
provider is needed for P3. A future binary loader goes through create-package
in the driver family, without changing this port. The layer loads and owns
its index; exact SCIP symbols, including re-export occurrences, resolve only
through unique Definition-role occurrences. Bare names and ambiguous symbols
stay unresolved. Paths cannot escape the source root by lexical traversal.

The adapter reads only the definition span, using SCIP's zero-based UTF-16
three- or four-integer range. Whitespace-v1 collapses whitespace in that span
before hashing; it makes no AST-equivalence claim. A changed hash returns
reverify with both hashes, never stale. References must use this same named
normalization. No whole-file digest participates in symbol liveness.
