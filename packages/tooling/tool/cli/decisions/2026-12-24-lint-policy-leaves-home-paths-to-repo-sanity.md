---
title: Hosted Lint Policy leaves the home path law to the required Repo Sanity lane
date: 2026-12-24
reversal: Remove the `Repo Sanity` row from `requiredLanePolicyTasks`; hosted Lint Policy then runs `lint:private-home-paths` again.
governs:
  - src/commands/Quality/Tasks.ts#requiredLanePolicyTasks
enforcedBy: []
---

Repo Sanity runs `beep laws private-home-paths --check` in its full body and in its documentation body. The command reads the whole tracked tree and takes no base, so the scan in Lint Policy was an exact repeat, for about 28 seconds of runner work. Every event that starts Lint Policy also starts Repo Sanity on the same head.

The step is left out only in a hosted run, and only while the committed ruleset snapshot (`standards/branch-protection-contexts.json`) lists `Repo Sanity` as required. A local plan keeps it, and so does a hosted plan without the snapshot. This is the rule `JSDoc Ratchet` already follows.

`lint:comment-law` stays in hosted Lint Policy. A documentation-only pull request that carries an admission label still starts Lint Policy, but Repo Sanity then runs its documentation body, which has no comment-law step. The scopes differ on that one route, so the second scan is not an exact repeat.

Rejected: adding comment-law to the documentation body so that Lint Policy could drop it, because that adds a scan to every documentation-only pull request to save about 24 CPU-seconds in a lane that has other work beside it.

Accepted limit: `test/ci-repo-sanity-owners.test.ts` covers both laws, but no enforcer is listed because the reversal has not been run against it.
