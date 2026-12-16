---
title: "The ci-runners deploy role converges the fleet functions' secret env"
date: 2026-12-16
lane: "fix/ci-runners-secret-env-grant"
reversal: "Remove SsmFleetFunctionSecretEnv from DeployRolePolicy.ts with its test, publish the regenerated documents as new default versions of the ci-runners-deploy managed policies, and simulate on the role. Only once no pinned Alchemy version converges /alchemy/lambda/<function> on a fleet function update."
---

Benjamin chose, in dialog on 2026-12-15, to apply the first production `Deploy CI runners` plan after inventory-import
joined the fleet (#3769), although it changed more than the repository allow list his earlier condition named
(`goals/ci-lane-economics/decisions/2026-12-15-inventory-import-joins-the-production-fleet.md`). Besides the webhook's
environment, which carries the allow list, eleven fleet Lambdas get new code bundles from the merged Alchemy beta.88
update (#3748) and the dependency bumps since the last apply on 2026-12-05. No network, IAM, launch template or pool row
changes; the plan replaces and deletes nothing.

That apply (run 49678230709, head 886c692d90, plan digest `sha256:1414768c…`) failed before any write. Alchemy beta.88
keeps a function's `Redacted` env in its own SecureString, `/alchemy/lambda/<function name>`
(`@alchemy.run/aws` `Lambda/SecretEnv.ts`), and converges it on every update: written when the function has secrets,
deleted when it has none, as every fleet function has today. The deploy role could touch only
`parameter/beep-fleet/prod/*`, so `ssm:DeleteParameter` was denied for all eleven functions. The live fleet stayed on
its 2026-12-05 code; the deploy was disarmed again.

He then chose, in dialog, the narrow grant: `SsmFleetFunctionSecretEnv`, `ssm:GetParameter`, `ssm:PutParameter`,
`ssm:DeleteParameter` and `ssm:AddTagsToResource` on `parameter/alchemy/lambda/beep-fleet-prod-*`, the fleet's own
function names and nothing else. He chose it over `ssm:DeleteParameter` alone, which a future secret env value would
outgrow, and over holding the fleet change. The regenerated v2 still splits into three managed documents (6,127, 5,621
and 810 characters). After merge the documents are published as new default versions of `ci-runners-deploy-<n>` and
simulated on the role, then the plan is run again and applied pinned to its head and digest.
