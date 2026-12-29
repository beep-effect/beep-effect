---
title: "Vendor Alchemy from a single upstream commit"
date: 2026-12-29
reversal: "Restore the previous archives, provenance, overrides, patches and lockfile together. Repeat the frozen install, consumer tests and model verification before switching back."
---

Follow Inventory Import's vendoring workflow. Domain and verifier features can
reach upstream main ahead of npm releases. Per-commit builds expire, so a URL
alone cannot reproduce the code that accepted a command or proved an invariant.

Choose the newest upstream main build that passes Beep's checks. Keep the
archives under `vendor/alchemy/`. Record the full commit, package identities,
licenses, source addresses and upstream and stored SHA-256 digests in
`sources.json`. Retain license and notice files. Replace temporary sibling
addresses with local resolution through Bun overrides. Include the Distilled
packages reached by those addresses. Derive the set from Beep's consumers,
including `@alchemy.run/test`, and check the Vercel adapter and existing AWS
patch. Carry patches only with a reproducible test for the behavior they fix.

Provide `bun run beep vendor alchemy repin <commit>` for deliberate updates and
`bun run beep vendor alchemy check` for routine verification. Reject missing or
altered archives, mixed commits and unresolved build URLs. Exercise those failures
in fixtures. Verify a clean frozen install with the build registry unavailable.
Run infrastructure tests, patch tests and the model proofs and bounded searches
against the installed candidate. Treat a repin as affecting every model.
Keep the previous pin until the candidate passes. Ordinary installs never
advance the pin. Every `/deps-update` run repins to upstream main (Benjamin,
2026-12-29).
