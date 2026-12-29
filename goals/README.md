# Goals

A goal is a folder with a contract, a plan, its decisions and a status line. It
lives as long as the work does. When the work is done, the folder is deleted, and
git history keeps it.

[`docs/ROADMAP.md`](../docs/ROADMAP.md) says which goals run now and which wait.

## The folder

```text
goals/<slug>/
  SPEC.md       what must be true at the end, and the status line
  PLAN.md       the steps, each with a status
  decisions/    one file for each decision
  research/     optional: what was found out, and from where
  history/      optional: evidence and dated records
```

`SPEC.md` starts with the status:

```yaml
---
status: active
---
```

The status is `active`, `done` or `dropped`. A goal that waits stays `active` and
stands under Paused in the roadmap.

`SPEC.md` has an Acceptance section with a checkbox for each result. `PLAN.md`
lists the steps in a table with a Status column: `pending`, `in-progress`,
`complete` or `dropped`. A `README.md` or a short `GOAL.md` for a `/goal` run is
optional.

Do not put code, tests or data that something reads into a goal. They belong to
the package that uses them.

## Decisions

Write each decision by hand as one file,
`goals/<slug>/decisions/<YYYY-MM-DD>-<topic>.md`:

```yaml
---
title: "What was decided"
date: 2026-12-28
reversal: "How to undo it"
---
```

The text below gives the reason. Add `kind: checkpoint` for a note on progress.
`bun run beep decisions check` refuses a file without a title, date or reversal.

One file for each decision keeps two lanes from changing the same lines.

## Pull requests

A goal has at most three open pull requests at a time
([ruling of 2026-11-05](./agent-pool-doctrine/history/2026-11-05-base-conflict-merge-main.md)).
Name the goal's slug in the title, the text or the branch, so that `goals done`
finds the pull request.

`bun run beep docs links` refuses a dead link in a goal, and a `bun run` command
that does not exist.

## Finishing

1. In the last pull request, tick the boxes, settle every step in `PLAN.md` and
   set `status: done`. For a goal that is given up, set `status: dropped` and
   write a decision with the reason.
2. After the merge, run `bun run beep goals done <slug>`. It reads `main` and the
   open pull requests, and prints whatever is still left.
3. When it passes, delete the folder in one pull request:
   - Move each decision that still binds to the `decisions/` folder of the package
     that owns the code.
   - Move any file that code, a test or CI reads to the package that reads it.
   - Delete `goals/<slug>/`, the links to it, and its row in the roadmap.

Leave nothing in its place. To read a deleted goal, find the commit that deleted
it with `git log -1 --format=%H -- goals/<slug>/SPEC.md`, then run
`git show <commit>^:goals/<slug>/SPEC.md`.

`main` got a new history on 2026-12-29. For a goal deleted before that day, run
`git fetch origin df0df77f76de8d4ac6ec8656d88529568434a23c` first and put that commit
id before the `--` in the `git log` command.

A finished goal stays only while a tool or an open goal reads it. Its row in the
roadmap names that reader.
