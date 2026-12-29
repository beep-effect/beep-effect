---
title: No check is weakened, delayed or dropped to make a CI job faster
date: 2026-12-24
reversal: Ask Benjamin, then name the check and what happens to it in a decision file of the package that owns it.
governs:
  - src/commands/Ci/CiLane.ts#CI_LANE_DESCRIPTORS
enforcedBy: []
---

Benjamin ruled on 2026-12-24 that every check keeps running before the merge, at the same depth. A check may leave a job only when another job proves the same thing on the same commit, and the pull request names that job. To save time, make the check cheaper or split its job.

Anything else needs his ruling. On 2026-12-25 he gave it for these, as part of the great-deletion campaign and not of the work on job times:

- the home-made schema and test-style checkers, which a few oxlint rules replace. The lint-rules package lists what nothing refuses any more, in `decisions/2026-12-25-oxlint-rules-replace-the-schema-and-test-style-checkers.md`.
- the count of faults in source comments (JSDoc Ratchet), the generated interface pages (Docgen) and the limit on type-check work per package. Code examples are still compiled and run, and every package keeps its type check. The count and the limit are gone since 2026-12-28; `2026-12-28-nothing-counts-faults-in-source-comments.md` and `2026-12-28-nothing-limits-type-check-work-per-package.md` list what nothing refuses any more. Docgen runs until the pull request that removes it.
- the limit on new comments in packages that are not cleaned yet. The lint-rules package lists what is lost, in `decisions/2026-12-25-a-lint-rule-replaces-the-comment-scanner.md`.
- the other home-made code-style checkers: import rules inside documentation examples, the bans on `typeof` and `switch`, and small checks on Markdown code blocks, opaque types, tracked shell scripts and compiler settings. Each runs until the pull request that removes it.

Rejected: fewer property-test runs on a pull request, because most of that time is loading modules, so it saves at most 50 seconds. Rejected: moving coverage, property tests or documentation checks to after the merge.
