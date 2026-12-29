---
title: "@alchemy.run/aws is patched so a reconcile does not close the public function URL"
date: 2026-12-25
reversal: Take the entries under governs out of their files, then delete this file.
governs:
  - package.json#patchedDependencies.@alchemy.run/aws@2.0.0-beta.88
enforcedBy: []
---

Each reconcile of `Lambda.Function` rewrites both public function URL permission statements.
In between the URL answers 403, and a lost `workflow_job` webhook gets no runner. The patch
reads the policy and writes only differences. `@beep/alchemy-github-runners` needs it.

Ends when: a release compares the current policy before writing. Then remove only this
decision's hunks and the FunctionUrlPermissions test. Until then rewrite the patch per version.
