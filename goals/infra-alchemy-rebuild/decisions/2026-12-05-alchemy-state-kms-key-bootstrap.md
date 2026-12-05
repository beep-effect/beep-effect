---
title: "Alchemy beta.88 state key alias/alchemy-state is a bootstrap singleton"
date: 2026-12-05
lane: "fix/alchemy-state-kms-grants"
reversal: "aws iam delete-role-policy --policy-name alchemy-state-store-format --role-name <each of beep-alchemy-cost-controls-deploy, beep-alchemy-oip-web-deploy, beep-alchemy-infra-github-deploy>; aws iam delete-role-policy --policy-name alchemy-state-kms --role-name <each of beep-alchemy-state-rw, beep-alchemy-cost-controls-deploy, beep-alchemy-oip-web-deploy, beep-alchemy-infra-github-deploy>; aws kms delete-alias --alias-name alias/alchemy-state; aws kms schedule-key-deletion --key-id 96f46b57-75a7-4da1-bf21-60b8b387d82c (only once no stage seals secrets under it)."
---

Alchemy 2.0.0-beta.88 (#3748) seals state secrets under a KMS key, `alias/alchemy-state` for the account's default AWS store. Outside CI the store creates the key on first use; in CI `alchemy plan` refuses until it exists. The first main deploys after the bump (merge d692859828, #3751) failed at Plan on storybook, cost-controls, infra-github, beep-effect-web, turbo-cache and oip-web.

On 2026-12-05, under `AWS_PROFILE=elpresidank-vault` (account 832907639880, us-east-1):

- `bunx alchemy state bootstrap --backend aws-s3 --no-input` (from `packages/tooling/infra/turbo-cache`) created key `arn:aws:kms:us-east-1:832907639880:key/96f46b57-75a7-4da1-bf21-60b8b387d82c` behind `alias/alchemy-state`, with rotation on, and adopted the existing bucket. A plain `alchemy state bootstrap` (no `--backend`) only adopts the store and does not create the key.
- Each role these deploys assume gained the inline policy `alchemy-state-kms`: `kms:DescribeKey`, `kms:GenerateDataKey`, `kms:Decrypt` and `kms:Encrypt` on that key ARN only. The roles are `beep-alchemy-state-rw`, `beep-alchemy-cost-controls-deploy`, `beep-alchemy-oip-web-deploy` and `beep-alchemy-infra-github-deploy`. Like the roles, the grants are bootstrap singletons and stay out of IaC.
- beta.88 also records the store format in the bucket's root object `__alchemy_store__.json`, which every plan reads. The three stack-scoped roles could read only their own prefix, so each gained the inline policy `alchemy-state-store-format`: `s3:GetObject` on that one object. `beep-alchemy-state-rw` already reads the whole bucket.
- With both grants, all six deploys passed on re-run (runs 47565081893, 47565081979, 47565081942, 47565081985, 47565081924, 47565082072). An earlier re-run of cost-controls and infra-github stopped on `s3:PutEncryptionConfiguration` while the shared-role deploys were rewriting the bucket configuration. The stack-scoped roles were given no bucket-configuration writes, and the next re-run passed without them.

`beep-alchemy-ci-runners-deploy` was not changed. Its policy is code (`packages/tooling/infra/ci-runners/src/DeployRolePolicy.ts`); the statement would need a third managed document, and its test pins KMS data use to SSM only. Its deploy was disarmed (`CI_RUNNERS_DEPLOY_ARMED=false`) at the time, so it is the owner's change to make before the next armed deploy.
