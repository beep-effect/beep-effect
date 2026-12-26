---
title: "The home-made comment scanner goes; an oxlint rule takes its place"
date: 2026-12-25
lane: "goals/great-deletion-p7-comment-rule"
reversal: "Revert the pull request that adds this file; it restores `laws comments`, its strip tool, its pending list, its tests and its Turbo tasks"
---

Question 10 of 2026-12-25, "Code rules", asked whether standard lint rules may replace several home-made style checkers although they cannot take over everything. It named "the limit on new comments in 50 packages not yet cleaned" among what would be lost.

Benjamin's answer: "Replace all (Recommended)". The option read: "The test-style checker alone was started 5,016 times in 30 days, and 223 of its 238 entries are exceptions. Then: about 16,000 lines go, and the lost parts above are no longer refused."

This changes the rule "every check still runs before merge at the same depth" (`packages/tooling/tool/cli/decisions/2026-12-24-no-check-is-dropped-to-make-a-job-faster.md`) for `laws comments` only.

What the required job Repo Sanity still refuses:

- through `lint:oxlint` and the rule `beep/no-comments`: a prose comment, JSDoc on a declaration that is not exported, a directive that switches this rule off, and a suppression that is not allowed, such as `@ts-ignore`. This holds in every linted file outside the override in `.oxlintrc.json`. Lint Policy runs the same task;
- through `lint:decisions`: a `// decision: <slug>` line that names no decision file.

The override lists 46 package paths and two root files that still hold old comments. A test in `@beep/lint-rules` refuses any path beyond those 48, so no new path can join it.

What nothing refuses any more:

- a new comment in one of those 48 paths. The rule only warns there, and `lint:oxlint` hides warnings. The scanner refused growth;
- a new comment in a script below `.claude`, which oxlint does not read.

Also gone: the hint in the commit hook, which never blocked a commit, and the scan in the local cheap gates of `yeet`.

Rejected: keeping a count of comments per package, because that count was the pending list the scanner needed.
