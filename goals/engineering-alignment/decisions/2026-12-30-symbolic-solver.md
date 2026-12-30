---
title: "Check the WebAssembly solver used by symbolic model tests"
date: 2026-12-30
reversal: "Replace the Vitest hook and digest field together when Alchemy reports solver identity directly."
---

Alchemy resolves Z3 from its symbolic package. In Intake and Review test workers,
resolve that same dependency chain from the test file. Require the Node loader
to be present in the module cache and record the SHA-256 digest of the adjacent
WebAssembly file for each symbolic proof and exploration. The collector requires
the pinned digest even when the test passed. A solver upgrade requires reviewing
the new bytes and updating the gate and its fixtures together.

This catches installation drift under the standard Node loader. A file digest
after execution cannot attest to in-memory modifications. The separate native
checker and pure enumeration have different execution paths and do not supply
this field.
