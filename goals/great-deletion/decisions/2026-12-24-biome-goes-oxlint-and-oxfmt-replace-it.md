---
title: "Biome goes, oxlint and oxfmt replace it"
date: 2026-12-24
reversal: "Restore the Biome configuration and rules from the recovery tag and reformat once more"
---

Question: which tools that inventory-import does without can go here too? The answer covered Biome, Nix and Changesets.

Answer for Biome: it goes. oxlint and oxfmt do its work, as they do in inventory-import.

The whole-repository reformat happens once, in P9, when few files are left. The fifteen GritQL rules go with Biome unless oxlint already has the same rule.
