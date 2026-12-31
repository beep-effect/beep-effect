---
title: Keep the Turbo cache state reader and package composer private
date: 2026-12-30
reversal: Restore the registry imports and original declaration comments before reopening the wildcard maps, then remove the test alias and regenerate aliases.
---

The original internal wildcard let consumers reach a state reader that
disappeared under `stripInternal`. The token command imports it locally.
Only the state handoff test needs a package alias. Give that test project
one exact path in TypeScript and Vitest and omit both private modules from
the source and publish maps. Keep the public leaves, index and root.

Preserve the registered package slug, token resource names, rotation and
collision policy. All prior source version tags read `0.0.0`, the package
version. Keep that value on module headers. The change introduces no new
release dates or version claims. Compare public declarations in both
ordinary and stripped builds and reject private imports from a consumer.

The consumer fixture resolved 69 public imports and rejected three invalid
imports in each build. All seven public declaration files retained the
same declarations after removing comments. The runtime comparison matched
60 export records. These checks cover the package boundary. Local cache
integration tests do not establish trace delivery.

Include the private state reader in documentation lint. Apply the same
four-tag rule to the entire source tree so the earlier parameter and
return tag requirements cannot conflict with the migrated descriptions.
