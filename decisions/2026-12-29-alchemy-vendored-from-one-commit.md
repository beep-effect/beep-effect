---
title: "alchemy, @distilled.cloud and the @alchemy.run packages it builds install from kept archives of one upstream commit"
date: 2026-12-29
reversal: Before the pin's first deploy, revert the change that made it, which restores the beta.88 patch with its two decisions and test and the Distilled lockstep decision and hold, undoes the consumer edits the pin needed, and drops vendor/alchemy, the overrides and the role-delete patch key. After that deploy, move only to a build at or after upstream babeee99ba, which introduced state store format 2 and is in no npm release yet; never back to beta.88.
governs:
  - package.json#overrides.alchemy
  - package.json#overrides.@alchemy.run/acme
  - package.json#overrides.@alchemy.run/aws
  - package.json#overrides.@alchemy.run/cloudflare
  - package.json#overrides.@alchemy.run/cloudflare-runtime
  - package.json#overrides.@alchemy.run/docker
  - package.json#overrides.@alchemy.run/domain
  - package.json#overrides.@alchemy.run/github
  - package.json#overrides.@alchemy.run/kubernetes
  - package.json#overrides.@alchemy.run/node-utils
  - package.json#overrides.@alchemy.run/sql
  - package.json#overrides.@alchemy.run/symbolic
  - package.json#overrides.@alchemy.run/symbolic-darwin-arm64
  - package.json#overrides.@alchemy.run/symbolic-darwin-x64
  - package.json#overrides.@alchemy.run/symbolic-linux-arm64
  - package.json#overrides.@alchemy.run/symbolic-linux-x64
  - package.json#overrides.@alchemy.run/symbolic-win32-x64
  - package.json#overrides.@alchemy.run/test
  - package.json#overrides.@distilled.cloud/acme
  - package.json#overrides.@distilled.cloud/anthropic
  - package.json#overrides.@distilled.cloud/aws
  - package.json#overrides.@distilled.cloud/aws4signer
  - package.json#overrides.@distilled.cloud/cloudflare
  - package.json#overrides.@distilled.cloud/core
  - package.json#overrides.@distilled.cloud/github
  - package.json#overrides.@distilled.cloud/iceberg
  - package.json#overrides.@distilled.cloud/s3
  - package.json#overrides.@distilled.cloud/upload
  - package.json#overrides.@distilled.cloud/vercel
  - syncpack.config.ts#heldDependencies.alchemy
  - syncpack.config.ts#heldDependencies.@alchemy.run/**
  - syncpack.config.ts#heldDependencies.@distilled.cloud/**
enforcedBy:
  - packages/tooling/tool/cli/test/vendor-alchemy.test.ts#passes on a repository that agrees with its pin
  - packages/tooling/tool/cli/test/vendor-alchemy.test.ts#keeps the closure the repository asks for and wires every manifest, the lock and the README
---

The npm releases lag upstream main: the Lambda permissions boundary and the function URL policy diff Beep patched in are on main, not in beta.88. Preview builds of one main commit expire a week after the next push, so `vendor/alchemy` keeps the 22 archives of that commit with their hashes in `sources.json`, and root overrides send every copy to them. One commit also means one Distilled copy, which the old lockstep hold kept by hand. `@alchemy.run/sigil` is not built there and stays on npm.

Domain and Symbolic share that build. Keep all five platform archives so the native engine matches the model reader on each supported host.

`bun run beep vendor alchemy check` proves the archives, overrides, catalog, lock and README agree, and Repo Sanity runs it on every pull request; `repin <sha>` moves all of them together. `deps:update` holds the names, and every `/deps-update` run repins them to upstream main in its own commit.

The pin writes state store format 2, which beta.88 refuses, so after its first deploy a rollback needs a build that reads format 2. The runbook's store format section names the grants the merge needs, the last resort and its risk.

Ends when: an npm release carries every upstream change Beep uses. Then pin the catalog to it.
