---
title: "P3 bounds identity cache retention and queries observations by node"
date: 2026-12-21
reversal: "Remove the disposable caches or revert to uncached resolution; preserve all durable observation events and the existing journal index"
---

Observation counts read only payloads selected by the existing journal index on
(event, primary_key, timestamp). They decode the selected node's observations
and count distinct lineages across kinds. No lifetime count cache or alternate
authority is introduced. The regression captures actual SQL spans across four
write/count cycles, checks one node-qualified query per count and the indexed
query plan, and verifies unrelated malformed payloads cannot enter the lookup.

Derived identity features and advisory fingerprints use Effect Cache, owned by
one admission layer. Each cache retains at most 256 keys, and keys longer than
4,096 UTF-16 code units bypass retention. Both entry cardinality and per-entry
text/feature size are bounded, independently of the layer's age or edit count.
Eviction recomputes pure values; it cannot transfer claims or change identity.
Repeated cycles compare cached resolution with the uncached resolver, exercise
oversized inputs and assert retained entry counts. Fixed ASCII, empty and astral
Unicode fingerprint fixtures preserve values from before the cache remediation.
The resolver constructor now acquires its Effect cache in Effect; no module-wide
cache, unsafe runtime execution or caller-data export is needed.

The hosted review also exposed four Effect compiler diagnostics hidden by this
worker's stock `tsrs` launcher. The package was checked with the installed
Effect-enabled compiler directly. The SCIP layer factory has a pipeable overload,
code-point access uses effect/String, indexed replay separates yielded inputs
and pipeable collection steps, and callback generators use Effect.fnUntraced.
Tests use scoped Layer builds and explicit yielded values. No diagnostic setting,
quality gate, baseline, replay expected count or timeout was changed.

The remaining schema property uses the declared WriteIdentified equivalence:
schema arbitraries may produce null-prototype records while decoding produces
ordinary objects. It verifies binary roundtrips preserve every schema field,
including decisions and advisory flags, across 100 generated records. The
pre-existing frozen node-event fixtures remain unchanged.

Local review-fix proofs: Node V8 covers WriteIdentity.behavior and
SymbolResolver.layer at 100% for all four metrics (16 tests); SQLite-focused
Istanbul covers ObservationLog.layer and IdentityIndex at 100% (9 tests).
The full package run passes 244 tests with one skipped and covers all 49 source
files at 100%: 1,591 statements, 352 branches, 574 functions and 1,489 lines.
Package laws, JSDoc, Effect Vitest policy and the schema catalog pass. The AC-4
fixture's introduced Fallow complexity was reduced by extracting labelled
fixture construction and assertions without changing any measured bar.

The final scoped Fallow health pass examines 86 files and 1,712 functions with
zero findings and no functions above the existing thresholds. The initial
one-finding report and malformed relative coverage-path attempt are retained
in private proof logs; the successful check uses the actual full-package
coverage artifact. Neither a threshold nor an attribution baseline changed.
