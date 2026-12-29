---
name: quality-review-fix-loop
description: >
  Review a change, reproduce findings and verify the fixes. Use
  when asked to run repo quality, fix all warnings/errors, close an
  initiative, or loop reviewers/fixers until no required findings remain.
metadata:
  version: "0.1.0"
  status: active
---

# Review a change and verify the fixes

Follow [the repository guide](../../../AGENTS.md) for routing, authority,
review rounds and delivery. Read [architecture](../../../docs/architecture.md),
the [standards](../../../docs/standards/README.md) and package decisions.

1. Identify the base, changed paths, consumers and acceptance criteria.
   Check existing failures before editing.
2. Reproduce each finding. Record the file, triggering input, observed
   result, expected result and severity. Treat wrong results, lost data
   and security failures as P1. Use the assigned reviewer routing only.
3. Fix the cause with a regression test. Recheck the original reproducer
   and neighboring cases. Keep inherited failures distinct from new ones.
4. Run `bun run beep quality package-verify <@beep/package>` on the changed
   package and `bun run beep docs links` for documentation. State the scope
   and any missing evidence.
5. Repeat review on the combined changes. Follow the root guide for findings
   by round, independent review and the merge gate. Never waive a red check.
