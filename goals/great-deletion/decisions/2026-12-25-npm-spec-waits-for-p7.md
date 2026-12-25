---
title: "npm-spec is decided after P7"
date: 2026-12-25
reversal: "Rule on npm-spec before P7 ends"
---

Question: what happens to `@beep/npm-spec`? `npm-package-arg` sorted only 13 of
18 test entries into the right kind. It refuses the workspace, catalog, link and
portal protocols, and it accepted an invalid tag.

Answer: decide after P7. Delete the package if nothing that is left needs it.
Otherwise keep only the part that sorts dependency entries, with Effect reading
the version ranges. That part would then be a named exception to the ruling that
all seven parsers become libraries.

Today four packages depend on it: `github-actions`, `lockfiles`, `package-json`
and `repo-workspaces`.

Rejected: `npm-package-arg` with our own additions; keeping the package whole.
