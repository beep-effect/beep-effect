---
title: "The knowledge checks go; one small link check takes their place"
date: 2026-12-25
lane: "goals/great-deletion-p7-docs-links"
reversal: "Revert the pull request that deleted the `knowledge` group; its baseline and its mint workflow come back with it"
---

Question 11 of 2026-12-25 said that tools check our own notes before each merge: goal folders with a machine-readable
description, links between plans and statements in documentation. It named the ruling "every check still runs before merge
at the same depth" and asked: "May goals become plain folders with one simple check?"

Benjamin's answer: "Plain folders (Recommended)". The option read: "A goal is a plan, decisions and a status line. One check
of about 150 lines refuses dead links and commands that do not exist, and a small `goals done` refuses a goal with open pull
requests. Then: about 50,000 lines go, with `/explore` and the duty to write a reflection. Nothing checks any more whether
goal descriptions are complete, statements in documents are still true, or the last checks of a goal were green."

This amends the rule "every check still runs before merge at the same depth"
(`packages/tooling/tool/cli/decisions/2026-12-24-no-check-is-dropped-to-make-a-job-faster.md`) for these checks only: `knowledge doctor`,
`knowledge semantic-delta`, `knowledge refs --check` and `lint roadmap-refs`.

`beep docs links` takes their place, as the root task `docs:links`. Two jobs run it: Lint Policy, for code pull requests and
pushes to `main`, and Docs Policy, for pull requests that change only documents. It refuses, in live documents:

- a relative Markdown link to a file or folder that does not exist;
- a `bun run beep` command, in code, whose words name no command;
- a document that the Markdown parser cannot read.

Live documents are `AGENTS.md`, `docs/`, `.patterns/`, `.claude/skills/` and the `README.md`, `SPEC.md` and `PLAN.md` of every
open goal. Dated records in them are not read, and a vendored skill is read for links only.

No longer refused before merge:

- incomplete goal descriptions, statements in documents that are no longer true, and a goal whose last checks were not green;
- dead references in `standards/`, `explorations/`, `.github/` and the other files of a goal;
- a repository path in inline code that does not exist;
- an unknown option of a known command, such as `beep yeet open --nope`;
- home-relative paths such as `~/src/x`, temporary paths such as `/tmp/x`, the bare name of a machine's folder tree, and home
  folders of placeholder users.

Still refused elsewhere: the absolute home path of a real user, by `laws private-home-paths` in Repo Sanity.
