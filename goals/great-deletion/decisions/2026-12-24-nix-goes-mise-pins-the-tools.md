---
title: "Nix goes, mise pins the tools"
date: 2026-12-24
reversal: "Restore the flake, its lock and the workflow job from the recovery tag, then put the required check back"
---

Question: which tools that inventory-import does without can go here too?

Answer for Nix: the flake, its lock, the direnv file, the dev shell and the required Nix Shell check all go. mise already pins every tool the scripts use.

The check leaves the ruleset before its job leaves the workflow. Otherwise every pull request waits for a check that never reports.
