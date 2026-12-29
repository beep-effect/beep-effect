---
title: "Yeet goes without ten trial merges first"
date: 2026-12-29
reversal: "Revert the pull request that deletes Yeet"
---

The plan asked for ten merges through `beep pr merge` before the old gate goes. Benjamin dropped
that condition. The goal's own pull requests had used the new command by then, and most of them
were merged by hand on GitHub before it could finish.

What was checked instead:

- The old and the new command print the same holds for a pull request with a red required check.
- No proof job of Yeet runs any more, and the run logs left in `.beep/yeet` belong to finished work.
- A worktree stays at the commit before the deletion until this goal is done.

`worktree remove` no longer copies Yeet's run logs to a store of their own. With `--archive` they
are kept like every other file.
