---
title: A checked hazard line is the one warning comment, inside a function body
date: 2026-12-29
reversal: "Remove the `hazard` and `bad-hazard` kinds, `hazardRule`, `isWarning` with its licence-run exclusion, `FunctionNodeType` and the function body spans from the comment grammar and from `indexedTypes` in no-comments.ts, so a `// hazard: ` line is prose again. Remove the hazard clause from the AGENTS.md Code Laws and the hazard paragraph from docs/standards/documentation.md. First move each warning in source to a name, a test or a Gotchas section."
governs:
  - src/rules/comment-grammar.ts#hazardRule
  - src/rules/comment-grammar.ts#isWarning
  - src/rules/comment-grammar.ts#isCheckedHazard
  - src/rules/comment-grammar.ts#FunctionNodeType
  - src/rules/no-comments.ts#indexedTypes
enforcedBy:
  - "test/hazard-comments.test.ts#hazard warnings in the comment grammar"
  - "test/hazard-comments.test.ts#places a hazard by the supplied function bodies instead of walking the program"
  - "test/hazard-comments.test.ts#accepts a hazard in a function body and refuses one at the top level under the repository config"
  - "test/comment-grammar.test.ts#places a hazard by the function bodies its visitors walk"
---

Benjamin ruled on 2026-12-29 that a nonempty `// hazard: ` line may stand inside a function where a plausible edit breaks an invariant. Ordinary prose stays banned, a risk callers must know goes in Gotchas and design rationale goes in a decision.

`beep/no-comments` accepts the line only when it is spelt exactly `// hazard: <text>`, stands alone on its line and lies inside a function body. A block body counts inside its braces. An arrow's expression body counts from the lines after `=>` to the end of the expression or the closing parenthesis of a parenthesized body, whether or not the parser keeps parenthesized expressions; a parenthesis that wraps the arrow or closes a call around it is outside. A static block, a namespace, a class body or object literal that no function encloses, a parameter list and a return type are not function bodies.

Any other non-JSDoc comment that opens with hazard, warning, gotcha or gotchas, caution, danger, beware or careful and then, after optional spaces, `:`, `;`, `,`, `!`, `?`, `(`, a dash or full stop before a space, or nothing, is `bad-hazard`, in a leading licence run too, and its message names the accepted form. A JSDoc block keeps its JSDoc kind.

Rejected: accepting other cases and spacing, because a second spelling escapes search and review; counting static blocks as bodies, because the ruling names functions and a static block runs once when its class is defined; finding bodies by scanning braces, because strings, templates and regular expressions hold braces.

Accepted limit: a sentence such as `// Hazard ratio is computed`, `// hazards: x` or `// warning-free path` carries no mark, so it is reported as prose with the prose message, not the hazard one.
