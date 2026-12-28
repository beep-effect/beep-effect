---
title: "What a goal folder is, and what goals done checks"
date: 2026-12-28
reversal: "Restore the packet commands and their manifests from the parent of this commit"
---

This carries out the ruling [goals are plain folders](./2026-12-25-goals-are-plain-folders.md).

**The status** stands in the front matter of `SPEC.md`: `active`, `done` or
`dropped`. The manifests go. A goal that waits stays `active`, and the roadmap
lists it under Paused, so that only one file orders the work.

**Decisions** are written by hand. No command copies them into `SPEC.md` or
`PLAN.md`. `bun run beep decisions check` still reads their front matter.

**`goals done`** reads the goal on `main`, not in the checkout. It refuses a goal
that is not marked done, has an open acceptance box or an unsettled step, or is
named or touched by an open pull request. The old completion check also read the
checks and review threads of the last pull request. `bun run beep pr merge`
already refuses a merge while one of those is open.

**Two goals are held.** No pull request may change the two docketing goals until
the deadlines goal replaces them. They keep their manifests and have no status
line, and `docs links` and `goals done` leave them alone.

**Explorations** are notes without a process. The two folders that are left stay
as they are, without their manifests.
