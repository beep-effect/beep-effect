---
title: Keep vocabulary and schema imports independent of package registration
date: 2026-12-30
reversal: Restore the three imports from packages.ts and remove the private composer and its isolation test.
---

The Iri, Term and Registry modules need the identity namespace to annotate
their schemas. Derive that namespace once from the registry-free root in
a private module. Leave the public package composer, barrel and generated
vocabulary unchanged. The vocabulary registry still resolves terms even
when the package composer registry cannot load.

The isolation test makes loading the package registry fail and checks the
existing schema identifiers, IRIs, CURIEs and RDFS namespace. A separate
bundle input check confirmed that the three named modules omit packages.ts
and the public barrel still includes it.

## Packaged consumer check

Against `4136186`, all 11 top-level identity declaration files matched byte
for byte. Install the emitted identity and types archives with their publish
maps in an empty project using Bun's isolated linker. Node and Bun resolved
all 15 public imports and matched the same 238 export records. Both rejected
eight private or unlisted paths, including the new internal composer. Strict
NodeNext consumer compilation accepted the public imports and produced
TS2307 for each denied path.

Move `dist/packages.js` out of the installed identity package for the runtime
check. In fresh Node and Bun processes, verify the IRI and TermLocal schema
identifiers, IRIs and CURIEs and the RDFS namespace through the three named
imports. The root and packages imports must both fail in these processes.
Restore the file afterward. This tests emitted JavaScript independently of
the source aliases and Vitest mock.
