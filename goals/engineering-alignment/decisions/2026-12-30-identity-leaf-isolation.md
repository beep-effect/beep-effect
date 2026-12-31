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
