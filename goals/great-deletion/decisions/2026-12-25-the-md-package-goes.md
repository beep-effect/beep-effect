---
title: "The md package goes with the parsers"
date: 2026-12-25
reversal: "Restore packages/foundation/modeling/md from the recovery tag or from the parent of the deleting commit"
---

Question: what happens to `@beep/md`? The earlier parser ruling does not name it.

Answer: delete it in P8. This widens that ruling. Four source files outside the
package import it: the Yeet report, the Codex findings packet, the skill
projection and the docgen printer. They print Markdown with a small helper or
with the library instead. One CLI test imports it too and changes with them.

Rejected: keeping it on the library's tree; leaving it to P7.
