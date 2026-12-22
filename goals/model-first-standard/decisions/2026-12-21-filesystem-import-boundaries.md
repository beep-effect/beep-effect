---
title: "Resolve filesystem spellings before architecture checks"
date: 2026-12-21
kind: checkpoint
reversal: "Revert this filesystem-edge correction while retaining the earlier checker fixes."
---

Filesystem-absolute imports and file URLs must enter the same role, checkout-containment and transitive-closure checks as relative imports. They are not unknown external packages. Normalize valid file URLs to usable absolute destinations and then resolve them against the repository root; retain the original declaring edge and diagnostic provenance. The exact parent-directory target is outside the checkout even when it has no slash suffix.

Validate each file URL pathname through the existing typed URL and URI-component schemas before the injected Path conversion. Native Bun conversion can accept malformed percent/UTF-8 or return an empty string, so conversion alone is not validation. Reject raw or decoded NULs before filesystem access and reject empty, relative or NUL-containing conversion results. Pass the original URL to the converter once: legitimate percent escapes survive, while query and fragment contents do not participate in pathname validation. Other URI schemes retain their existing policy; no new general network/data-URL gate is added.

Thirty-eight negative regressions failed before correction while eight safe controls passed. The final suites pass all 173 cases on Node and the pinned Bun 1.4.5, including concrete BunPath, malformed UTF-8, NULs, percent-containing roots, query/fragment controls and faulty conversion outputs. Checker V8 covers 360/360 lines, 416/416 statements, 93/93 functions and 266/266 branches. Strict lint, test policy, real model-first command, SFV4 detector and CLI quick lint/typecheck pass. The independent v3 static review matches both code blobs. Source-only complexity diagnostics have no cognitive/cyclomatic ceiling violation; hosted Fallow remains separate proof. No baseline, previous assertion, bootstrap or branch-base change is included.
