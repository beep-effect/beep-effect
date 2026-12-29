---
title: "@alchemy.run/aws is patched to give a Lambda role a permissions boundary"
date: 2026-12-25
reversal: Take the entries under governs out of their files, then delete this file.
governs:
  - package.json#patchedDependencies.@alchemy.run/aws@2.0.0-beta.88
enforcedBy: []
---

The execution role takes no permissions boundary, and the deploy role refuses a role without
one. The patch adds `FunctionCommonProps.permissionsBoundary`, which `@beep/infra-ci-runners`
needs (#3386).

Ends when: a release takes a boundary. Then remove only these hunks; the patch file also
carries the IAM Role delete hunks and those of the function URL decision.
