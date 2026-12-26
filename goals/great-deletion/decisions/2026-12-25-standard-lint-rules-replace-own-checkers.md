---
title: "Standard lint rules replace our own checkers"
date: 2026-12-25
reversal: "Restore a checker and its ledger from git history"
---

A rule of about 120 lines refuses an exported plain type for data in the domain
packages. It replaces the schema checker of 5,300 lines and its ledger. "Schemas
first" stays in the instructions.

Rules of oxlint replace the other checkers, about 16,000 lines. Lost on purpose:

- some rules on how Effect tests are written
- import rules inside documentation examples
- the bans on `typeof` and `switch`
- the limit on new comments in packages that are not cleaned yet
- small checks on Markdown code blocks, opaque types, tracked shell scripts and
  compiler settings

Both change the rule in `docs/runbooks/ci-hosted-settings.md` that no check is
dropped for speed. The pull requests that make the change add a decision file to
this goal.
