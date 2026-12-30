---
title: "Recheck model evidence when collecting CI artifacts"
date: 2026-12-29
reversal: "Remove these manifest fields once a dedicated verifier checks equivalent evidence for every selected invocation."
---

The collector needs to detect a missing assertion even when the expected test
file ran. Keep the file, title, passing status and required search measurements
with the invocation in both sealed and unsealed runs. Leave unrelated test
metadata and machine paths out of the manifest.

Reconstruct the expected checks from the package and executed files at collection.
Older manifests without model results remain usable only where no evidence is
due. The manifest identifies the CI execution. Separate model, dependency and
verifier identities and solver outcomes still need independent verification.
