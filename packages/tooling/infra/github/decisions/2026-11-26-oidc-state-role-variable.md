---
title: The production config names the bootstrap state-only deploy role
date: 2026-11-26
reversal: Drop stateRoleVariable from the production config and give the deploy workflows their state role another way.
governs:
  - src/Production.ts#sharedAlchemyStateRoleArn
enforcedBy: []
---

The GitHub OIDC provider and the state role are made once by hand, before any stack exists, so a stack cannot own them and the config names the role by its ARN. The role reads and writes only the state bucket and trusts only the deploy environments.
