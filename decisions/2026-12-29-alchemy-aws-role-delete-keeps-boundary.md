---
title: "@alchemy.run/aws is patched so deleting a role keeps its permissions boundary until DeleteRole"
date: 2026-12-29
reversal: Take the entries under governs out of their files, delete the patch file, run bun install and bun run config-sync, then delete this file.
governs:
  - package.json#patchedDependencies.@alchemy.run/aws@vendor/alchemy/alchemy.run-aws-a9196b9.tgz
enforcedBy:
  - packages/tooling/infra/ci-runners/test/RoleDeleteKeepsBoundary.test.ts#deletes a role and leaves its permissions boundary for DeleteRole to remove
  - packages/tooling/infra/ci-runners/test/DeployRolePolicy.test.ts#never names the deploy role's own managed policies, and never removes a boundary
---

The upstream role provider calls `DeleteRolePermissionsBoundary` before `DeleteRole`. The
deploy role may not remove a boundary, so every role delete fails halfway. The patch drops that
call in `src` and `lib`; `DeleteRole` removes the boundary with the role.

A repin renames the patched key to the new archive file and edits no decision. In the same
pull request, rename this governs line by hand and run `bun run config-sync`, which rewrites
the root package projection that holds the key; otherwise `lint:holds`, `lint:decisions` and
`config-sync:check` fail.

Ends when: the pinned commit deletes a role without removing its boundary first. Then delete
the patch, its key and this decision, and run `bun run config-sync`.
