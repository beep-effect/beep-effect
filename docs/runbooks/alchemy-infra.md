# Alchemy infrastructure: state store, CI identity, pins

Operating notes for every Alchemy stack in this repo: the app stacks beside
`apps/<app>/alchemy.run.ts` and the `@beep/infra-*` packages under
`packages/tooling/infra/`. Binding decisions: `explorations/pulumi-to-alchemy/DECISIONS.md`
(D1–D21) and `goals/infra-alchemy-rebuild/decisions/`.

## One state store

Every stack declares the same store:

```ts
import * as AWS from "@alchemy.run/aws";

const state = AWS.state({
  backend: "s3",
  encryption: { sseAlgorithm: "aws:kms", bucketKeyEnabled: true, blockedEncryptionTypes: ["SSE-C"] },
});
```

- Bucket: the account-regional default, `alchemy-state-<accountId>-<region>-an`
  in `us-east-1`. Alchemy derives the name from the ambient account and region;
  nothing in the repo spells the account id.
- Encryption: SSE-KMS with the AWS-managed S3 key, S3 bucket keys on,
  customer-provided keys blocked. Redacted outputs sit in state as plain JSON,
  so the store is never AES256-only. A customer-managed key is a later
  `kmsMasterKeyId` edit; existing objects are not rewritten.
- Lease: the store leases each `<stack>/<stage>`; a second deploy of the same
  stage fails fast. CI concurrency groups per stack are the first guard, the
  lease the second.
- Layout: `s3://<bucket>/<Stack>/<stage>/<fqn>.json`, `__stack_output__.json`,
  `__lease__.json`. Inspect with `alchemy state list|read`, never with the S3
  console as a source of truth.

### Bootstrap (once per account, operator workstation)

Alchemy resolves AWS credentials from the process environment first
(`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN`,
`AWS_REGION`), then, only with `CI=true`, the same variables, and otherwise an
Alchemy profile. The repo never uses Alchemy profiles, and `AWS_PROFILE` alone
is not consulted, so export the aws-vault session into the environment first:

```sh
eval "$(aws configure export-credentials --profile elpresidank-vault --format env)"
export AWS_REGION=us-east-1
cd apps/beep-effect-web
bunx alchemy state bootstrap --backend aws-s3 --no-input
bunx alchemy state list --no-input   # first read creates a missing bucket outside CI
```

Since Alchemy 2.0.0-beta.88 the store seals state secrets under the KMS key
`alias/alchemy-state`. Only the `--backend aws-s3` form creates that key; a
bare `alchemy state bootstrap` adopts the store without it, and every CI plan
then fails with "State store KMS key 'alias/alchemy-state' not found". Each
role a deploy assumes needs `kms:DescribeKey`, `kms:GenerateDataKey`,
`kms:Decrypt` and `kms:Encrypt` on the key (inline policy `alchemy-state-kms`).
Every plan also reads the store-format object `__alchemy_store__.json` at the
bucket root, so a role scoped to its own prefix needs `s3:GetObject` on that
one object (inline policy `alchemy-state-store-format`). The CI runners role
carries both as `StateKey` and `StateFormat` in its policy as code, which
since then spans three managed policies. Decision: "Alchemy
beta.88 state key alias/alchemy-state is a bootstrap singleton".

`export-credentials` runs the profile's `credential_process` (aws-vault) and
prints shell exports; `eval` keeps the values out of logs. Never `aws login`,
never `alchemy profile`. The store stays operator-bootstrapped by workflow
shape, not by `CI=true` alone: `alchemy plan` runs first and fails on a missing
or outdated store, while `deploy --yes` would create or upgrade it in CI
(`--yes` sets `updateStateStore`). Keep the plan step ahead of every deploy;
a missing or outdated store is an operator action, not a workflow retry.

Teardown is `alchemy state teardown --backend aws` after every stack has been
destroyed; the decision file that recorded the bootstrap carries the receipt.

## CI identity for the store

GitHub Actions assumes an IAM role through the account's GitHub OIDC provider
(`token.actions.githubusercontent.com`). Role `beep-alchemy-state-rw` may read
and write the state bucket and its bucket configuration, and use the state
key `alias/alchemy-state` for data keys, nothing else. Its
trust policy lists one subject per deploying environment, today
`repo:beep-effect/beep-effect:environment:beep-effect-web-prod` and
`repo:beep-effect/beep-effect:environment:storybook-prod`.

Workflow shape (see `.github/workflows/deploy-beep-effect-web.yml`):

```yaml
permissions:
  contents: read
  id-token: write
steps:
  - uses: aws-actions/configure-aws-credentials@<sha> # pinned
    with:
      role-to-assume: ${{ vars.ALCHEMY_STATE_ROLE_ARN }}
      role-session-name: alchemy-<stack>-prod
      aws-region: us-east-1
  - run: bunx alchemy plan --stage prod --env-file /dev/null $ADOPT
  - run: bunx alchemy deploy --stage prod --yes --env-file /dev/null $ADOPT
```

`ADOPT` is `--adopt` only on a one-time `workflow_dispatch` with `adopt: true`
(a state-store move); plan and deploy take the same adoption policy because a
plan without `--adopt` fails on an `Unowned` read before the deploy runs.

`ALCHEMY_STATE_ROLE_ARN` is an environment variable on each deploying GitHub
environment. `--env-file /dev/null` stops the CLI loading a stray `.env`.
Stacks that also manage AWS resources (cost controls, runner fleet) take a
stack-scoped deploy role, and so does InfraGithub, whose role reaches only its own
state objects (`beep-alchemy-infra-github-deploy`). The state role stays state-only.

Adding a stack's environment: add its subject to the role trust policy and set
the variable on the environment. Both are bootstrap singletons until
`@beep/infra-ci-runners` adopts the provider and role (`adopt(true)`, one
decision file per object).

## Stacks

| Stack | Source | Workflow | Environment | Serves |
| --- | --- | --- | --- | --- |
| `BeepEffectWeb` | `apps/beep-effect-web/alchemy.run.ts` | `deploy-beep-effect-web.yml` | `beep-effect-web-prod` | `https://beep-effect.com` (custom domain, `www` redirect) |
| `Storybook` | `apps/storybook/alchemy.run.ts` | `deploy-storybook.yml` (manual teardown only) | `storybook-prod` | `https://beep-effect.com/storybook/` (zone route `beep-effect.com/storybook*` in front of the apex Worker) |
| `CostControls` | `packages/tooling/infra/cost-controls/alchemy.run.ts` | `deploy-cost-controls.yml` | `cost-controls-prod` | AWS account budget, services anomaly monitor and subscription, cost allocation tags, Compute Optimizer and Cost Optimization Hub enrollment |
| `CiRunners` | `packages/tooling/infra/ci-runners/alchemy.run.ts` | `deploy-ci-runners.yml` (disarmed: `CI_RUNNERS_DEPLOY_ARMED`) | `ci-runners-prod` | Self-hosted runner fleet: network, heavy and shard-overflow pools, reaper (P5; not yet deployed) |
| `InfraGithub` | `packages/tooling/infra/github/alchemy.run.ts` | `deploy-infra-github.yml` (armed by repo variable `INFRA_GITHUB_DEPLOY_ARMED=true`, 2026-11-18) | `infra-github-prod` | settings, `main` ruleset, deploy environments, variables, labels of `beep-effect/beep-effect` |
| `HostsAiMetrics` | `packages/tooling/infra/infra-hosts/alchemy.run.ts` | none (operator workstation only, D21) | none | Arize Phoenix on dankserver behind Tailscale Serve |
| `HostsOpenClaw` | `packages/tooling/infra/infra-hosts/openclaw.alchemy.run.ts` | none (operator workstation only, D21) | none | the OpenClaw generation on the operator workstation |
| `OipWeb` | `apps/oip-web/alchemy.run.ts` | `deploy-oip-web-infra.yml` (armed by repo variable `OIP_WEB_INFRA_DEPLOY=enabled`) | `oip-web-infra-prod` | oip.law Vercel project settings, variables and domains, their Cloudflare DNS records, the assets buckets (stages `staging` then `prod`) |

To retire production Storybook, dispatch **Destroy Storybook** on `main`. Pushes
no longer deploy it. The job refuses to proceed if Cloudflare reports a custom
domain on `beep-storybook-prod`. Alchemy destroys the recorded `Storybook/prod`
resources under the stage lease, removing the Worker, its `beep-effect.com/storybook*`
route and stage state. The shared bucket and apex Worker stay in place. Allow
two minutes for the Storybook URL to return 404 and the apex to return 200.
To restore production, revert the workflow change and dispatch the restored deploy.

Storybook is an assets-only Worker. Its build writes to `site/storybook` under the app
(`bun run storybook:build:site`), so each asset path carries the `/storybook` prefix the
route keeps on the request; the Worker has no script. The asset layer redirects
`/storybook` to `/storybook/` and `iframe.html` to `iframe`, keeping the query string. A
personal stage serves the same tree from its workers.dev URL under `/storybook/`:

```sh
eval "$(aws configure export-credentials --profile elpresidank-vault --format env)"
export AWS_REGION=us-east-1
cd apps/storybook
CLOUDFLARE_API_TOKEN=op://BEEP_SECRETS/BEEP_SECRETS/CLOUD_CLOUDFLARE_ALCHEMY_TOKEN \
CLOUDFLARE_ACCOUNT_ID=op://BEEP_SECRETS/BEEP_SECRETS/CLOUD_CLOUDFLARE_ACCOUNT_ID \
  op run -- bunx alchemy deploy --stage "dev_$USER" --yes --env-file /dev/null
```

Destroy it with the same command and `destroy` in place of `deploy`.

## Cost controls

`CostControls` (`@beep/infra-cost-controls`) replaces the Pulumi
`AccountCostControls` component of `beep-ci-runners/production`. Design and
resource table: the package README. Decisions:
`goals/infra-alchemy-rebuild/decisions/*-cost-controls-*.md`.

Deploy identity. The stack manages AWS resources, so it does not use the
state role. Its workflow assumes `beep-alchemy-cost-controls-deploy` (variable
`COST_CONTROLS_DEPLOY_ROLE_ARN` on `cost-controls-prod`), trusted only for
`repo:beep-effect/beep-effect:environment:cost-controls-prod`. The inline
policy allows the Budgets, Cost Explorer anomaly and cost-allocation-tag,
Compute Optimizer and Cost Optimization Hub calls the five providers make,
writes only the budget `beep-account-monthly-cost`, the adopted services
monitor and anomaly subscriptions, and reads and writes state objects only
under `CostControls/` in the state bucket. Budgets and Cost Explorer are
global services on the `us-east-1` endpoint; Cost Optimization Hub exists only
in `us-east-1`; the stack pins that region. Exact `aws iam` commands and their
reversal: decision "Cost controls deploys through a stack-scoped OIDC role".

Personal stage (plan only needs no recipients; the stage is always silent):

```sh
eval "$(aws configure export-credentials --profile elpresidank-vault --format env)"
export AWS_REGION=us-east-1
cd packages/tooling/infra/cost-controls
bunx alchemy plan --stage "dev_$USER" --env-file /dev/null
```

Expect one create, the stage-suffixed budget, and nothing else: personal
stages declare no account singleton, so only `prod` (CI, behind the
pre-deploy gate) adopts or writes the tags, enrollments and monitor. A
personal deploy creates a free budget with no notifications; `destroy`
deletes that budget.

Pre-deploy gate. Between plan and deploy, the workflow's "Check the plan
before deploy" step (`plan-check.ts`, tested in `test/PlanCheck.test.ts`)
fails the job unless the nine adopted account settings (six tags, two
enrollments, the services monitor) plan as adopt or no-op with no property
change, their live values equal the declared ones, and nothing plans a
delete or replace. If it fails, or if any plan ever shows a change to a
setting that touches EC2, Spot or Lambda concurrency, do not re-run or work
around it: the job has stopped before any deploy, and the next step is to ask
the CI goals driver through the orchestrator. The stack declares no budget
action, SCP, quota change or anomaly response (no enforcement without a new
ruling from the CI window owner).

Phases. `prod` ran `silent` beside the Pulumi budget and subscription (the
new budget without notifications, no new anomaly subscription) and is now
`live`: the budget carries its four notifications and `AnomalyAlerts` mails
the daily anomaly digest. The environment secret
`COST_CONTROLS_NOTIFICATION_EMAILS` (comma-separated) is set at bootstrap,
piped from the encrypted Pulumi config key `accountCostControls:notificationEmailAddresses`
without printing it (deploy-role decision). Pulumi commands take the
passphrase only as
`PULUMI_CONFIG_PASSPHRASE=op://BEEP_SECRETS/BEEP_SECRETS/PULUMI_ENCRYPTION_PASSPHRASE op run -- pulumi ...`.
The `prod` plan runs only in the workflow, never from a workstation.

Cutover from Pulumi (decision "Cost controls cutover from Pulumi"), `live`
first and the Pulumi destroy second (packet gate ruling, 2026-11-14), so the
account, already over its budget, is never without alerts. Steps 1 to 3 ran
on 2026-11-14 (decision "Cost controls Pulumi cutover executed"): `live`
deploy run 43560670140, the old budget and subscription destroyed, eleven
state entries removed, `beep-ci-runners/production` down from 367 to 354
resources with nothing else changed. From 2026-11-14T05:22:55Z until the
component-removal PR merges, no `pulumi preview` or `pulumi up` runs on that
stack: the program still declares the component and would plan it again.

1. Merge the `live` PR. Its deploy adds the budget notifications and creates
   `AnomalyAlerts`; the gate accepts a budget update and an `AnomalyAlerts`
   create while the nine singletons stay no-op.
2. Verify: the gate step printed the nine singletons as `noop`, the budget
   lists four notifications, and `beep-account-anomaly-alerts` exists beside
   the old `beep-account-daily-anomalies`. Until step 3, recipients get one
   duplicate burst: the new budget's threshold mails on creation and at most
   one duplicate daily anomaly digest.
3. The packet gate session exports `beep-ci-runners/production` to
   `~/.local/state/beep/infra-archives/pulumi-exports/`, unprotects the
   component's twelve state entries, `pulumi destroy --target`s only the old
   budget and subscription (preview first: exactly two deletes), then
   `pulumi state delete`s the monitor, the six tags, the two enrollments,
   the component provider and the component. Never `pulumi destroy` a tag,
   an enrollment or the monitor: Pulumi would deactivate the tag, opt the
   account out, or delete the services monitor Alchemy now owns. No step
   runs the program and none needs `pulumi up`.
4. The PR deleting the component from the program merges after `live` has
   been green for 24 hours, and before the next `pulumi preview` of that
   stack. It keeps `accountCostControls:notificationEmailAddresses` and
   `decodeNotificationRecipients` (then `infra/src/NotificationRecipients.ts`, removed in P6),
   which the AWS turbo cache's throttle alarm reads. After it merges, the
   first `pulumi preview --expect-no-changes` must be clean. The cutover's
   export archives stay until the packet closes: the rollback imports the
   BEFORE export and compares against the AFTER export.

Rollback (decision "Cost controls cutover from Pulumi"). This is the record: the
stack `beep-ci-runners/production` was destroyed at the CI runners cutover's
step 6, and the program left the repository with `infra/` in P6, so a Pulumi
step below needs a checkout of a commit before P6, such as `dd10bba55d3`.


- Before step 3, leave `live`: one PR back to `silent`. Its plan deletes the
  stack's own `AnomalyAlerts` subscription, the only delete the gate allows
  (by logical id, `delete` only); the nine adopted settings still may not
  change. The Pulumi pair is still live, so nothing else is needed.
- After step 3, before the component-removal PR merges, restore the Pulumi
  budget and subscription. Name the stack in full on every command
  (`--stack organization/beep-ci-runners/production`). First take `prod` back
  to `silent` (first case), so only one set mails and the Alchemy stage is
  disarmed before Pulumi state changes. Then check whether the stack moved
  after the AFTER export: `pulumi stack export` it to a new archive (record
  its size and sha256) and compare that with
  `~/.local/state/beep/infra-archives/pulumi-exports/beep-ci-runners-production-2026-11-14T0524Z-after.json`
  on the deployment version and checkpoint (`.version`,
  `.deployment.manifest`) and the resource URN set. Bytes are not comparable:
  the CLI re-encrypts secrets on every state rewrite.
  - Unchanged since AFTER: `pulumi stack import` the BEFORE export
    `~/.local/state/beep/infra-archives/pulumi-exports/beep-ci-runners-production-2026-11-14T0520Z-before.json`
    (367 resources, sha256
    `2c5933f882423d165f2a7469d85131305369bedf3d4ec8ef44dccc567291d00c`).
  - Moved since AFTER: never import BEFORE wholesale, because it would roll
    back every later fleet and cache change. `pulumi import` cannot restore
    the pair either, because both were destroyed in AWS. Splice the 13
    `AccountCostControls` URNs from BEFORE into the current export instead
    (the `jq` filter is in the decision): every current resource stays as it
    is, and the 13 are appended in BEFORE's order, so parents precede
    children. Check for the current count plus 13. Then run the reference
    check (its `jq` filter is beside the splice filter in the decision):
    every resource's `parent`, `dependencies`, `propertyDependencies` and the
    URN part of `provider` must name a resource earlier in the spliced list.
    It prints only the violation count; on any violation, stop and do not
    import. Import the spliced file only at 0.
  - Either way: `pulumi refresh --target` the old budget and subscription
    URNs, which drops the destroyed pair from state; then `pulumi preview`
    and `pulumi up --target` them with `--target-dependents` (the preview
    must show exactly two creates), and check both exist in AWS.
- After the component-removal PR merged, `pulumi up` no longer sees the old
  declarations: revert that PR first, then run the rollback above from its
  stack-moved check.

## InfraGithub

`InfraGithub` writes to the live repository from every stage, because the repository, its
ruleset and its labels are singletons. `prod` deploys only from CI. Any other stage is a
plan-only preview by construction: its GitHub providers are read-only
(`src/ReadOnlyProviders.ts`), so plan works while create, update and delete fail with
`PreviewStageIsReadOnly` before any request, whatever token is in the environment; it also
refuses to start without `INFRA_GITHUB_LIVE_PREVIEW=plan-only`. Every resource is retained
on removal and the repository and the `main` ruleset are protected, so a stray destroy
deletes nothing:

```sh
eval "$(aws configure export-credentials --profile elpresidank-vault --format env)"
export AWS_REGION=us-east-1
cd packages/tooling/infra/github
mkdir -p ~/.local/state/beep/infra-github
gh api repos/beep-effect/beep-effect/rulesets/10240248 > ~/.local/state/beep/infra-github/ruleset-10240248.live.json
GITHUB_TOKEN="$(gh auth token)" INFRA_GITHUB_LIVE_PREVIEW=plan-only \
  INFRA_GITHUB_LIVE_RULESET=~/.local/state/beep/infra-github/ruleset-10240248.live.json \
  bunx alchemy plan --stage "preview_$USER" --env-file /dev/null
```

The first plan shows the `main` ruleset as `adopted` and every other object as
`create`: `GitHub.Repository`, `Environment`, `Variable` and `Label` have no adoption
probe in beta.86 or beta.87, and their reconcile observes the live object by name and updates it in
place (the stack tests prove a first deploy issues no POST). Ownership, secrets and the
beep-reviewer switch: `packages/tooling/infra/github/README.md`.

### The prod create guard

On `prod` a planned `create` is safe only where the provider converges an existing object
by name. That holds for the repository (GET, then PATCH), environments (PUT by name),
variables and labels (GET, then PATCH; POST only on a 404). It does not hold for the
`main` ruleset: the shipped `GitHub.Ruleset` create path POSTs a new ruleset. So every
`prod` provider is wrapped (`src/ProdWriteGuard.ts`, explicit list
`productionCreateAllowList` in `src/Production.ts`):

- Only the 36 listed logical ids may take the create path. `MainRuleset` is not listed, so
  a plan whose name-based read cannot find ruleset 10240248 fails with `ProdChangeRefused`
  instead of planning a second ruleset. The ruleset write guard also refuses any write not
  aimed at the captured id (`RulesetTargetIsNotTheCapture`).
- The repository's create path must find the live repository, so the plan fails instead
  of reaching `POST /orgs/beep-effect/repos`.
- A planned `replace` fails the plan. `precreate` and `delete` always fail.
- Plan-time refusals (the ruleset, the repository, every `replace`) run in both the
  `Plan prod stage` step and the plan inside `alchemy deploy`, before anything is written.
  Kinds with no `read` (environments, variables, labels) are refused at their create path,
  before that resource's request. The package tests run first in the deploy job. They
  plan the committed declarations and fail unless the first plan's `create` set equals the
  allow-list exactly. A new declaration is therefore refused before a token is minted until
  it is added to the list.
- Kinds with no `read` are refused only at their create path, so allowed writes earlier
  in the same deploy may already have gone out. Their plan-time control is the package
  test above: it plans the committed declarations and fails unless the `create` set equals
  the allow-list and every listed id is a converge-by-name kind.
- A removed declaration plans `orphaned` (every resource is retained), and its deploy sends
  no mutating request (tested). The guard does not refuse it. A removed declaration leaves
  the live object in place and unmanaged: removing a live object is a deliberate, attended
  act outside the deploy job.

### Ruleset 10240248 guard and the pre-arming evidence

Ruleset 10240248 has 13 declared checks after the Nix and desktop IPC retirements.
The pre-deploy guard also accepts the previous body with exactly two additional
checks in positions 12 and 13, `Nix Shell` and `Professional Desktop IPC Stdio`, both bound to GitHub Actions
(App 15368). Both workflow jobs still run. Remove this exception after the first
successful update. The write-time comparison and post-deploy guard stay strict.

- The stack does not own the `beep-reviewer` check. It reads the live one from a capture
  of the ruleset taken right before the plan (`INFRA_GITHUB_LIVE_RULESET`) and writes it
  back unchanged, so `beep reviewer ruleset release|require --apply` stays the only
  switch, armed or not.
- Before the deploy writes anything, `ruleset-guard.ts` (tested `src/RulesetGuard.ts`)
  compares the body the stack will write with that capture over every field the PUT
  writes: required checks (contexts and integration ids, in order), the strict up-to-date
  setting, bypass actors, allowed merge methods and the other pull request settings, the
  rule types, conditions, name, target and enforcement. Server-managed fields (ids, node
  ids, timestamps, links) are not compared. Any other difference fails the step and nothing is
  written; after the deploy the same guard must pass on a fresh capture.
- The guard fails closed: the capture is decoded strictly, so an unknown key, an
  unknown rule type, a missing field, or a setting the provider never sends standing away
  from its default (required reviewers, an enabled dismissal restriction,
  `do_not_enforce_on_create`) refuses the deploy in both modes instead of being skipped.

- The capture can go stale between the plan and the write: a `release` or `require`
  landing in that gap would be overwritten. The `GitHub.Ruleset` provider is wrapped
  (`src/RulesetWriteGuard.ts`): inside its update path, one API round-trip before the
  PUT, it re-reads ruleset 10240248, compares it with the capture over the same strictly
  decoded, server-fields-excluded fields, and fails with `RulesetChangedSinceCapture`,
  sending no PUT, if anything differs.
- The post-deploy check (`ruleset-guard.ts <after> --reviewer-from <before>`) compares the
  ruleset read after the deploy with the body the deploy wrote, whose `beep-reviewer`
  check came from the before capture. It fails when the ruleset differs from what the
  deploy wrote, which means the ruleset moved after the write and nothing was undone;
  confirm the switch position. The write guard closes the capture-to-PUT window except
  for its single GET-to-PUT round-trip: a switch flipped inside that round-trip is
  overwritten and not detected.

Do not flip the reviewer switch (`beep reviewer ruleset release|require --apply`) while a
`Deploy infra-github` run is in progress; this practice is what covers the one round-trip
the write guard leaves open. After any `Deploy infra-github` run that overlapped a switch, read the ruleset
(`gh api repos/beep-effect/beep-effect/rulesets/10240248`) and re-run
`beep reviewer ruleset release|require --apply` if `beep-reviewer` is not in the intended state. The pre-deploy check runs
before the deploy step, so a refusal there writes nothing. A refusal inside the deploy
(`RulesetChangedSinceCapture`, `RulesetTargetIsNotTheCapture`, `ProdChangeRefused` at a create
path) stops only that resource's request: writes other resources completed earlier in the same
deploy stand. Before re-running, read the run log and inspect what the completed steps changed
(labels, environments, variables, repository settings). Then re-run; it takes a fresh capture.

Pre-arming evidence, read-only and with no App: print the field-by-field diff of planned
against live. It must say `empty diff` before `INFRA_GITHUB_DEPLOY_ARMED` is switched:

```sh
cd packages/tooling/infra/github
mkdir -p ~/.local/state/beep/infra-github
gh api repos/beep-effect/beep-effect/rulesets/10240248 > ~/.local/state/beep/infra-github/ruleset-10240248.live.json
bun ruleset-guard.ts ~/.local/state/beep/infra-github/ruleset-10240248.live.json --diff-only
```

Without `--diff-only` the deploy refuses every difference except the two removals above.

### One-time setup before arming

The deploy workflow stays disarmed until the packet gate says otherwise. Arming needs
the App below and the reviewer-switch CLI change merged. Record the live settings
changes in the goal plan and coordinate ruleset changes with the orchestrator.
Keep the production release gate in force.

1. Mint the App from its checked-in manifest. The web registration uses `kriegcloud`:

   ```sh
   bun run beep github app mint beep-infra-github --dry-run   # review the manifest
   bun run beep github app mint beep-infra-github
   ```

   The launcher checks access to `BEEP_SECRETS` through PATH `op` or the explicit
   `--op-cli <command>` override before listening. The workstation service account
   writes the credentials from the callback via stdin. If GitHub prompts for
   sign-in, paste the password and one-time code from 1Password using `op-clip`.

   If the callback reports that the App was registered but storing it failed, do not
   reload the page (the code is single-use). Revoke the new App's generated private key,
   delete the uninstalled registration, then run the launcher again. Deleting an
   organization App needs GitHub sudo mode (a passkey prompt) at
   `https://github.com/organizations/beep-effect/settings/apps/<slug>/advanced`.

   Confirm the registration page lists exactly: Administration, Environments, Variables
   and Issues read and write, Metadata read-only, no webhook. The launcher stores
   `app_id`, `client_id`, `slug` and `private_key` in the 1Password item
   `beep-infra-github GitHub App` (vault `BEEP_SECRETS`).
2. Install the App on `beep-effect/beep-effect` only, and record the installation id in
   the item's `installation_id` field.
3. Create the deploy environment with a `main`-only branch policy:

   ```sh
   gh api -X PUT repos/beep-effect/beep-effect/environments/infra-github-prod \
     -F 'deployment_branch_policy[protected_branches]=false' \
     -F 'deployment_branch_policy[custom_branch_policies]=true'
   gh api -X POST repos/beep-effect/beep-effect/environments/infra-github-prod/deployment-branch-policies \
     -f name=main -f type=branch
   ```

4. Put the App id and key on it, piped from 1Password and never printed:

   ```sh
   gh variable set INFRA_GITHUB_APP_ID --env infra-github-prod \
     --body "$(op read 'op://BEEP_SECRETS/beep-infra-github GitHub App/app_id')"
   op read 'op://BEEP_SECRETS/beep-infra-github GitHub App/private_key' \
     | gh secret set INFRA_GITHUB_APP_PRIVATE_KEY --env infra-github-prod
   ```

   The key is the one credential that enters CI for this stack (decision
   `2026-11-14-packet-gate-ruling-the-infra-github-app-key-is-the-one-credential-that-enters-ci`).
   It is an environment secret, never a repository secret, and only the token-mint step reads it.
5. Create the stack-scoped deploy role `beep-alchemy-infra-github-deploy` under the aws-vault
   profile, and point the environment at it. Its trust names only
   `repo:beep-effect/beep-effect:environment:infra-github-prod`. Its policy reads the state
   bucket's configuration and reads and writes state objects only under `InfraGithub/`; it
   has nothing else in AWS. The exact commands and policy JSON are in decision
   `2026-11-14-infra-github-deploy-role`. The shared `beep-alchemy-state-rw` gains no trust
   subject. Then:

   ```sh
   gh variable set ALCHEMY_STATE_ROLE_ARN --env infra-github-prod \
     --body arn:aws:iam::832907639880:role/beep-alchemy-infra-github-deploy
   ```
6. Show the orchestrator an empty `ruleset-guard.ts --diff-only` (section above). Then, only
   on the gate's word: `gh variable set INFRA_GITHUB_DEPLOY_ARMED --body true`.

### Rotating the App key

1. In the App settings (`https://github.com/organizations/beep-effect/settings/apps/beep-infra-github`),
   generate a new private key and store it in the 1Password item's `private_key` field.
2. Replace the environment secret, piped and never printed:

   ```sh
   op read 'op://BEEP_SECRETS/beep-infra-github GitHub App/private_key' \
     | gh secret set INFRA_GITHUB_APP_PRIVATE_KEY --env infra-github-prod
   ```

3. Dispatch `Deploy infra-github` or wait for the next run, and confirm the token-mint step passes.
4. Delete the old key in the App settings. Until then, either key mints a token.

### First deploy: capture, compare, roll back

The `main` ruleset is rewritten on every deploy, so the first armed deploy is bracketed by
a capture of ruleset 10240248. Before dispatching `Deploy infra-github`:

```sh
mkdir -p ~/.local/state/beep/infra-github
gh api repos/beep-effect/beep-effect/rulesets/10240248 > ~/.local/state/beep/infra-github/ruleset-10240248.before.json
```

After the run is green, compare the two captures with `updated_at` and the `beep-reviewer`
entry left out. The reviewer switch (`beep reviewer ruleset release|require --apply`) may
legitimately move between the captures, so its position is read separately:

```sh
cd ~/.local/state/beep/infra-github
gh api repos/beep-effect/beep-effect/rulesets/10240248 > ruleset-10240248.after.json
strip='del(.updated_at) | .rules |= map(if .type == "required_status_checks"
  then .parameters.required_status_checks |= map(select(.context != "beep-reviewer")) else . end)'
diff <(jq -S "$strip" ruleset-10240248.before.json) <(jq -S "$strip" ruleset-10240248.after.json)
jq -c '[.rules[] | select(.type == "required_status_checks") | .parameters.required_status_checks[]
  | select(.context == "beep-reviewer")]' ruleset-10240248.after.json   # the switch position now
```

The diff must be empty, and the switch must be where the last `beep reviewer ruleset` command
put it. Any other difference (a check, a bypass actor, a rule parameter) is a failed deploy:
disarm (`gh variable set INFRA_GITHUB_DEPLOY_ARMED --body false`), then re-apply the capture
with the `beep-reviewer` entry taken from a fresh live read, so a switch made in between is
kept and not reverted:

```sh
cd ~/.local/state/beep/infra-github
gh api repos/beep-effect/beep-effect/rulesets/10240248 > ruleset-10240248.live.json
jq --slurpfile live ruleset-10240248.live.json '
  [$live[0].rules[] | select(.type == "required_status_checks")
    | .parameters.required_status_checks[] | select(.context == "beep-reviewer")] as $reviewer
  | {name, target, enforcement, conditions, bypass_actors,
     rules: (.rules | map(if .type == "required_status_checks"
       then .parameters.required_status_checks =
         ([.parameters.required_status_checks[] | select(.context != "beep-reviewer")] + $reviewer)
       else . end))}' ruleset-10240248.before.json \
  | gh api -X PUT repos/beep-effect/beep-effect/rulesets/10240248 --input -
```

and repeat the `after` capture and compare until the diff is empty again.

## Host stacks (`@beep/infra-hosts`, workstation only)

Two stacks, no deploy workflow (D21, SPEC Exception Ledger):

| Stack | Entry | Target | Config file variable |
| --- | --- | --- | --- |
| `HostsAiMetrics` | `packages/tooling/infra/infra-hosts/alchemy.run.ts` | Arize Phoenix on dankserver, over SSH | `BEEP_AI_METRICS_HOST_CONFIG` |
| `HostsOpenClaw` | `packages/tooling/infra/infra-hosts/openclaw.alchemy.run.ts` | the OpenClaw generation applicator on the operator workstation | `BEEP_OPENCLAW_HOST_CONFIG` |

`prod` runs only from the operator workstation: both programs fail with a
`ConfigError` when `CI` is true, and the S3 stage lease stops a second
concurrent deploy. Every other stage is a rehearsal that touches no
production data (AI metrics: a throwaway Phoenix on stage-suffixed names and
loopback port `phoenix.rehearsalPort`, 16006 by default; OpenClaw: renders the
generation and runs nothing). One AI metrics rehearsal at a time per port:
Preflight refuses a port another container or process holds and names it; set
`phoenix.rehearsalPort` in the config file to run two.
Design and resource graphs: the package README and the 2026-11-13 decision
files in `goals/infra-alchemy-rebuild/decisions/`.

### Configuration files

Each stack decodes one JSON file named by its variable. Keep both files on the
workstation outside the repo, under `~/.local/state/beep/infra-hosts/`. They
hold machine facts and `op://` references, never a resolved secret; the schema
rejects anything else before a resource is read.

- AI metrics (`AiMetricsHostConfig`): `sshDestination` (the ssh_config alias of
  the wrapped dankserver route), `phoenix.image` (pinned; copy the `image:`
  line of the live Compose file, tag and digest, so the cutover never runs an
  older Phoenix against a volume a newer one migrated), `tailnet.fqdn`,
  `legacyCompose.configRoot` (the directory holding today's Compose file and the
  Tailscale port state file; read it from the unit's `WorkingDirectory`,
  `systemctl --user cat ai-metrics-phoenix.service`), `secretRefs.hashSalt` and
  `secretRefs.rawArchiveKey` (`op://BEEP_SECRETS/ai-metrics/hash-salt` and
  `op://BEEP_SECRETS/ai-metrics/raw-archive-key`). The workstation service account's agent vaults include
  `BEEP_SECRETS`. Use these references instead of the Pulumi stack's references
  to `TBK`, which is outside that grant. Container, network, unit and port fields default
  to the Compose deployment's values; the data volume defaults to
  `<legacyCompose.composeProject>_phoenix_data`, today
  `beep-ai-metrics-dankserver_phoenix_data`.
- OpenClaw (`OpenClawStackArgs`, encoded): `identity` (home, hostname,
  machine id, runtime dir, uid, username of the workstation), `deployment`
  (hosted and local provider, Telegram token reference), optional `backup`
  (host, user, remote directory, passphrase reference).

### Session setup

1. Export the aws-vault session for the state store (the recipe under
   "Bootstrap"): `eval "$(aws configure export-credentials --profile elpresidank-vault --format env)"`
   and `export AWS_REGION=us-east-1`.
2. AI metrics only: load the dankserver key through the wrapped route named in
   the `remote-development-agents` skill (`ssh-dankserver-yubi -G >/dev/null`
   loads the key handle into the dedicated agent without opening a session;
   announce the YubiKey touch). Point `SSH_AUTH_SOCK` at that agent for the
   rest of the session: Docker's `ssh://` endpoint and every host step use
   plain non-interactive `ssh` (`BatchMode=yes`) with the configured
   destination. Prove the route before any plan:
   `ssh -o BatchMode=yes <destination> docker version --format '{{.Server.Version}}'`.
3. OpenClaw only: arm sudo in the same terminal with
   `yubi-sudo -v` (the canonical local wrapper); the preflight
   fails closed without an armed ticket.
4. Work from `packages/tooling/infra/infra-hosts`. Pass every secret as an
   `op://` reference through `op run`; nothing resolved goes on the command
   line, into the config file or into a log.

### AI metrics: rehearsal, cutover, rollback

```sh
export BEEP_AI_METRICS_HOST_CONFIG=~/.local/state/beep/infra-hosts/ai-metrics.json
# 1. Rehearse on dankserver without touching the live Phoenix or its data.
op run -- bunx alchemy deploy --stage "dev_$USER" --yes --env-file /dev/null
op run -- bunx alchemy destroy --stage "dev_$USER" --yes --env-file /dev/null
# 2. Plan prod. Expect creates only: Context, Network, Container and four Exec
#    steps; the data volume is a lookup. Any replace or delete stops the cutover.
op run -- bunx alchemy plan --stage prod --env-file /dev/null
```

The AI metrics stack resolves no secret at deploy time, so `op run` here only
guards against a stray resolved variable; add an env file of `op://`
references if a later step needs one.

Cutover, in order:

1. Snapshot the data with Phoenix stopped. On dankserver, run
   `systemctl --user stop ai-metrics-phoenix.service`. Its `ExecStop` is
   `docker compose stop`, which leaves the stopped container in place, so then
   run `docker compose -f <legacy config root>/phoenix.compose.yaml down`
   without `-v`, which removes the container and keeps the named volume.
   RetireCompose refuses while a container of the Compose project survives.
   Archive the volume `beep-ai-metrics-dankserver_phoenix_data` with a
   throwaway container into a dated tarball outside the volume, and record the
   tarball path and sha256.
2. `op run -- bunx alchemy deploy --stage prod --yes --env-file /dev/null`.
   Preflight checks the volume exists; RetireCompose disables the unit, archives
   it under `<legacy config root>/retired-compose/` and refuses to continue if a
   Compose container named `beep-ai-metrics-phoenix` is still present; the
   container starts on the same volume; TailscaleServe re-points HTTPS 8447 at
   loopback 6006; the container also joins `<composeProject>_default`, where the
   host's OTLP collector reaches it by name; Health waits until the container runs and answers `/healthz`
   on its own published loopback port, then checks Serve and the public URL. A
   failure in any step fails the deploy. The Phoenix image ships no shell, so
   the container carries no Docker healthcheck (`docker ps` shows no health
   column); the Health step is the gate.
3. Verify by hand: the Phoenix UI at the stack's `phoenixUrl` lists the existing
   projects (the data survived), and a test span posted to `otlpTraceUrl`
   appears. Then `bunx alchemy drift --stage prod` exits 0.
4. Save the outputs for rollback:
   `bunx alchemy state read HostsAiMetrics/prod/output > ~/.local/state/beep/infra-hosts/ai-metrics-prod-output.json`.

Rollback, in this order, because the Alchemy and Compose containers share one
name:

1. `op run -- bunx alchemy destroy --stage prod --yes --env-file /dev/null`
   removes the Alchemy container, network and context. The volume is a lookup
   and stays; Tailscale Serve stays on 8447 (Exec deletes nothing).
2. Run the saved `operatorCommands.rollbackToCompose` command. It restores the
   archived unit and starts it; `docker compose up` reattaches the same volume.
3. If the data itself is damaged, restore the step-1 snapshot into the volume
   with Phoenix stopped (`systemctl --user stop`, then `docker compose down`
   without `-v`): empty the volume and extract the tarball into it with a
   throwaway container, then `systemctl --user start ai-metrics-phoenix.service`.

Before the destroy has run, a failed deploy rolls back with step 2 alone: the
Compose root and files stay on disk (RetireCompose only disables the unit and
moves the unit file into `retired-compose/`).

To retire Phoenix entirely, run the saved `operatorCommands.tailscaleServeOff`
after the destroy.

### OpenClaw: rehearsal, apply, rollback

```sh
export BEEP_OPENCLAW_HOST_CONFIG=~/.local/state/beep/infra-hosts/openclaw.json
# 1. Rehearse: decodes the config and renders the generation; runs nothing.
bunx alchemy deploy openclaw.alchemy.run.ts --stage "dev_$USER" --yes --env-file /dev/null
# 2. Prod plan, then apply, in the terminal that holds the armed sudo ticket.
OPENCLAW_BACKUP_PASSPHRASE=op://<vault>/<item>/<field> \
  op run -- bunx alchemy plan openclaw.alchemy.run.ts --stage prod --env-file /dev/null
OPENCLAW_BACKUP_PASSPHRASE=op://<vault>/<item>/<field> \
  op run -- bunx alchemy deploy openclaw.alchemy.run.ts --stage prod --yes --env-file /dev/null
```

The steps run Preflight, Stage, Apply, Probe and (with a `backup` block)
BackupShip in order; each fails the deploy on a non-zero exit. The passphrase
reference is resolved by `op run` into the process environment only, so it
never reaches stack props or state. After the apply, run the stack output's
`operatorCommands.liveAcceptance` and `operatorCommands.driftAudit`. Roll back
with `operatorCommands.rollback` (it restores the previous generation from its
snapshot); `alchemy destroy` leaves the workstation untouched by design.

## OipWeb (oip.law)

`apps/oip-web/alchemy.run.ts` owns the configuration around the oip.law site; Vercel
deployments themselves stay with `.github/workflows/vercel-deploy.yml` (see
[Vercel deploys](vercel-deploys.md)). It replaced the Pulumi project `opip-web`
(stacks `production` and `staging`, backend `s3://oip-law-pulumi-state`; both stacks removed
2026-11-14, see "Cutover from Pulumi" below). Design and
rulings: the app README's "Infrastructure" section and the 2026-11-14 P4 decision files in
`goals/infra-alchemy-rebuild/decisions/`.

| Stage | Vercel project | Domains (adopted) | DNS records (adopted) | Assets bucket (new) |
| --- | --- | --- | --- | --- |
| `prod` | `oip-web` | `oip.law`; `www.oip.law`, `opip.law`, `www.opip.law` redirect 308 to `oip.law` | four, zones `oip.law` and `opip.law` | `oip-law-web-assets-prod` |
| `staging` | `oip-web-staging` | `staging.oip.law`; `staging.opip.law` redirects 307 to it | two | `oip-law-web-assets-staging` |
| `dev_$USER` | `oip-web-dev-<user>` (new) | none | none | `oip-law-web-assets-dev-<user>` |

Every name is pinned in `apps/oip-web/stack/OipWebConfig.ts`; none is derived from a
state-held instance id. The configuration schema refuses a personal stage that names a
live project, a live or retiring bucket, any domain or the HubSpot secret.

On `prod` and `staging` every adopted object (the project, its three variables, the domains
and the DNS records) is adopted per object (`adopt(true)`, D20) and, with the bucket, carries
`RemovalPolicy.protect()`: a plan, deploy or `alchemy destroy` that would replace or delete
one fails before anything is applied. Never try to work around it with `destroy`: after
adoption a destroy would delete the live objects.

What the first deploys can change on the live objects:

- **Projects:** nothing. The stack declares only `name` and `teamId`; the git link,
  framework, commands, root directory, Node version, system variables and deployment
  protection are not declared, so the provider never sends them, and `git.deploymentEnabled`
  lives in `apps/oip-web/vercel.json`, which no resource touches. Ids are kept, so
  `vercel-deploy.yml` and its pull-request jobs are unaffected.
- **Variables:** rewritten with the values they hold today (`NEXT_DISABLE_PWA=0`,
  `CRM_HUBSPOT_ACCOUNT_ID`, and the HubSpot token, verified equal); a Vercel variable change
  reaches new deployments only.
- **Domains:** nothing (same project, same redirects).
- **DNS records:** nothing. The stack declares the live comment
  (`Managed by Pulumi for oip.law Vercel routing.`), so every declared field already
  matches and the provider only lists the records.

Variables: `NEXT_DISABLE_PWA` (`0`) and `CRM_HUBSPOT_ACCOUNT_ID` are public literals.
`CRM_HUBSPOT_SERVICE_KEY` uses `valueFrom: { config: "CRM_HUBSPOT_SERVICE_KEY" }`: the
`@beep/alchemy-vercel` provider reads it at deploy time and keeps only its SHA-256 in
state. Alchemy persists any `Redacted` prop's plain text in state, so a secret never goes
in `value`.

### Deploy path

One job, `staging` then `prod`, each: `alchemy plan` (log teed to a file), the pre-deploy
check `bun apps/oip-web/stack/plan-guard.ts <log>`. It refuses any replace, delete or orphan
of the project, a variable, a domain, a DNS record or a bucket; on `prod` and `staging` it also
refuses every `create` outside an explicit allow-list (the assets bucket, the three variables and
that stage's domains), so a project or DNS record that failed to adopt can never be created a
second time. It fails closed on a log with no `Plan · <stage>` title or no `Plan:` summary, on a
resource line it cannot read, and on per-action counts that disagree with the summary; its
messages name FQNs and counts only. `CRM_HUBSPOT_SERVICE_KEY` must be set for the plan step
too: the stack reads it before declaring anything, so a missing key fails before any write, `alchemy deploy --yes`, then a curl poll of every hostname for its expected status.
The job runs only while the repository variable `OIP_WEB_INFRA_DEPLOY` is `enabled`.

```sh
# Arm: every later push to main that matches the workflow's paths deploys.
gh variable set OIP_WEB_INFRA_DEPLOY -R beep-effect/beep-effect --body enabled
# Run the armed job now, without a push.
gh workflow run deploy-oip-web-infra.yml -R beep-effect/beep-effect --ref main
# Disarm.
gh variable delete OIP_WEB_INFRA_DEPLOY -R beep-effect/beep-effect
```

The `oip-web-infra-prod` environment (branch policy `main`) carries:

| Name | Kind | Source |
| --- | --- | --- |
| `OIP_WEB_DEPLOY_ROLE_ARN` | variable | role `beep-alchemy-oip-web-deploy` (state bucket: bucket-level reads, object read, write and delete under `OipWeb/` only; every action on the two `oip-law-web-assets-*` buckets except `s3:DeleteBucket`, which is denied; trust `repo:beep-effect/beep-effect:environment:oip-web-infra-prod`) |
| `VERCEL_TOKEN` | secret | `op://BEEP_SECRETS/BEEP_SECRETS/CLOUD_VERCEL_TOKEN` (reads the team; `CLOUD_VERCEL_API_TOKEN` is refused) |
| `CLOUDFLARE_API_TOKEN` | secret | `op://BEEP_SECRETS/BEEP_SECRETS/CLOUD_CLOUDFLARE_ALCHEMY_TOKEN`, once it carries Zone · DNS · Read on zones `oip.law` and `opip.law` (DNS · Edit for any later record change) |
| `CLOUDFLARE_ACCOUNT_ID` | secret | `op://BEEP_SECRETS/BEEP_SECRETS/CLOUD_CLOUDFLARE_ACCOUNT_ID` |
| `CRM_HUBSPOT_SERVICE_KEY` | secret | `op://BEEP_SECRETS/OIP_SECRETS/CRM_HUBSPOT_SERVICE_KEY` (one token serves both stages) |

The exact bootstrap commands and their reversal are in the decision file
"OipWeb bootstrap: deploy role, environment, secrets and the Cloudflare grant".

### Personal stage

```sh
eval "$(aws configure export-credentials --profile elpresidank-vault --format env)"
export AWS_REGION=us-east-1
cd apps/oip-web
VERCEL_TOKEN=op://BEEP_SECRETS/BEEP_SECRETS/CLOUD_VERCEL_TOKEN \
CLOUDFLARE_API_TOKEN=op://BEEP_SECRETS/BEEP_SECRETS/CLOUD_CLOUDFLARE_ALCHEMY_TOKEN \
CLOUDFLARE_ACCOUNT_ID=op://BEEP_SECRETS/BEEP_SECRETS/CLOUD_CLOUDFLARE_ACCOUNT_ID \
  op run -- bunx alchemy plan --stage "dev_$USER" --env-file /dev/null
```

It plans `[AssetsBucket]`, `[EnvHubSpotAccountId]`, `[EnvNextDisablePwa]` and `[Project]`
as creates, all stage-named, and makes no Cloudflare call. `prod` and `staging` refuse to
run without `CI=true`.

### Live write rehearsal

Run this before arming after any change to a write path of `@beep/alchemy-vercel`. The fake Vercel API
only encodes rules someone has observed; the first arm failed on one it did not know (decision
`2026-11-14-first-armed-oipweb-deploy-failed-on-a-sensitive-variable-edit`).

- **Stack:** `apps/oip-web/test/live/rehearsal.alchemy.run.ts`, the `OipWebRehearsal` stack.
- **Objects:** a scratch project `oip-web-rehearsal-<stage>` with three variables shaped like the stack's
  (`encrypted` literal, `sensitive` `valueFrom`, `plain`).
- **Stages:** it refuses `prod` and `staging`, and touches no domain, DNS record or Cloudflare object.

Use the personal stage's environment above plus `OIP_WEB_REHEARSAL_SECRET`, a throwaway value that is
never a real secret. Run each step with `bunx alchemy <plan|deploy|destroy> test/live/rehearsal.alchemy.run.ts
--stage "dev_$USER"` from `apps/oip-web`:

1. **Seed:** deploy. Expect 4 creates.
2. **Adoption over existing objects:** `bunx alchemy state delete OipWebRehearsal/dev_$USER -r -c
   test/live/rehearsal.alchemy.run.ts`, then deploy with `OIP_WEB_REHEARSAL_ADOPT=true`. Expect
   `3 to create, 1 to adopted`, every write in place: same ids, no second variable.
3. **Edits:** deploy with `OIP_WEB_REHEARSAL_PLAIN_PREVIEW=true` (plain target change), with a new
   `OIP_WEB_REHEARSAL_SECRET` (rotation), and with `OIP_WEB_REHEARSAL_SENSITIVE_PREVIEW=true` (sensitive
   target change). Expect one update each. Then deploy with `OIP_WEB_REHEARSAL_SENSITIVE_KEY=REHEARSAL_SENSITIVE_RENAMED`:
   expect `1 to replace`, with the new variable created before the old one is deleted.
4. **A missing row:** reseed, delete only `OipWebRehearsal/dev_$USER/EnvSensitive`, and deploy with
   adoption. Expect `1 to adopted`, then `no changes`. (A row a failed create left behind is a
   `creating` checkpoint instead, which plans as `create`.)
5. **Teardown:** `destroy`, and confirm the scratch project is gone.

Then deploy and destroy the real `OipWeb` personal stage, which covers its project, variables and bucket.

Known limits, recorded when the cutover lane retired (2026-11-14):

- **Never exercised against a live stage.**
  - A variable key rename (create first): rehearsed on a scratch project only.
  - A variable type change (delete first): fake only.
  - `gitBranch` and `comment` edits: fake only. Whether Vercel accepts a `comment` edit on a
    sensitive variable is unconfirmed.
  - A domain move from another project: fake only.
  - Any new `Vercel.Project` setting: the stack declares only `name` and `teamId`. Rehearse a new
    setting on a scratch stage before declaring it.
- **Not encoded by the fake (unconfirmed against the real API).**
  - An upsert onto a sensitive variable with a weaker declared type.
  - A redirect to a domain that is not on the project.
  - The exact error codes of the refusals it does encode.

### Cutover from Pulumi (done 2026-11-14)

The packet gate session ran the cutover on 2026-11-14, staging first, with no downtime and no
change to any project, domain or DNS record. Decision:
`goals/infra-alchemy-rebuild/decisions/2026-11-14-oipweb-pulumi-cutover-done-both-stacks-removed.md`.

1. **Archive.** Both Pulumi stacks were exported to
   `~/.local/state/beep/infra-archives/pulumi-exports/opip-web-<stack>-2026-11-14.json`:
   staging has 18 resources, production 22. The step snapshots, comparisons, destroy previews and
   logs, and the cutover script (`oip-web-pulumi-cutover.sh`) and its steps file sit beside them.
   They are kept until P6.
2. **Arm and deploy.** The first dispatch (run 43585534113) stopped on staging at a sensitive
   variable edit and was disarmed. After the fix (#3339), run 43591525409 deployed both stages:
   - staging `Plan: 1 to create`. A failed create leaves a `creating` checkpoint, which plans as
     `create` and is adopted at apply time.
   - prod `Plan: 8 to create, 5 to adopted`.

   `OIP_WEB_INFRA_DEPLOY` stays `enabled`: every matching push to `main` deploys.
3. **Detach and remove.** Per stack:
   - `pulumi state delete` of the adopted URNs: the DNS records, domains, variables and project.
   - `pulumi state unprotect` and a targeted `pulumi destroy` of the empty old bucket
     (`staging-assets.oip.law`, `assets.oip.law`) and its four dependents.
   - `pulumi state delete` of the component, then `pulumi stack rm --force --preserve-config`.

   Each step was checked against a fresh `pulumi stack export`. Afterwards `pulumi stack ls -a` on
   `s3://oip-law-pulumi-state` lists only `organization/beep-ci-runners/production` (354 resources,
   untouched). The Pulumi program (infra/oip-web (removed in #3341) and infra/src/OipWeb.ts (removed in #3341)) was deleted after the
   cutover, together with the Storybook program and infra/src/Vercel.ts (removed in #3341).

**Rollback** (re-creates Pulumi state; the live objects never left Alchemy):

1. Disarm with `gh variable delete OIP_WEB_INFRA_DEPLOY -R beep-effect/beep-effect`.
2. Check out a commit that still has infra/oip-web (removed in #3341), such as `6e393d55c29`.
3. Run the archived script's `rollback <stack> --preview`, then `--apply --confirmed`. It runs
   `pulumi stack init`, then `pulumi stack import` of the archive, then
   `pulumi refresh --target <bucket urn> --target-dependents`, which drops the destroyed bucket
   from state. `pulumi up` then recreates the empty bucket under its old name if that name is free.
4. Leave Alchemy's `OipWeb/<stage>` rows in place unless Pulumi takes the objects over for good.
   Then remove them state-only: `bunx alchemy state delete OipWeb/<stage> -r` from `apps/oip-web`.

To hand one object back without deleting it, `alchemy state delete` its row. Never
`alchemy destroy` a live stage. Rewording the DNS comment to name Alchemy is its own deploy and
needs DNS · Edit.

## CI runners

`CiRunners` (`@beep/infra-ci-runners`) replaces the Pulumi runner fleet of
`beep-ci-runners/production`: the network, the heavy and shard-overflow pools
through `RunnerFleet`, the runner IAM policies and the reaper. Design and
resource table: the package README. Decisions:
`goals/infra-alchemy-rebuild/decisions/*-ci-runners-*.md`. Not deployed: the
workflow `deploy-ci-runners.yml` ships disarmed, its job running only while the
repository variable `CI_RUNNERS_DEPLOY_ARMED` is `true` (unset, a merge, push or
dispatch deploys nothing). The packet gate arms it for cutover step 1, after the
deploy role and the `ci-runners-prod` environment exist and the orchestrator
confirms the heavy burst cap is 6.

Personal stage. A plan needs AWS credentials for the configured account and
region (the state store and the account guard read them), but no GitHub App
credentials. A deploy builds a fleet that cannot launch or register a runner.
Rehearsals that launch runners are deferred while the overlap budget holds the
whole Spot quota (personal-stage fence decision):

```sh
eval "$(aws configure export-credentials --profile elpresidank-vault --format env)"
export AWS_REGION=us-east-1
cd packages/tooling/infra/ci-runners
bunx alchemy plan --stage "dev-$USER" --env-file /dev/null
```

The stage name must be canonical (`[a-z0-9-]`, equal to its slug; `dev_$USER`
is refused) and its fleet name must not prefix `beep-fleet-prod` or start
with it (`requireDistinctStage`).

Bootstrap (cutover step 1a): the first deploy is a `workflow_dispatch` with
`mode: bootstrap`, which excludes `DefaultSecurityGroup` from both the plan
and the deploy and accepts creates only, because the deploy role's
default-group grant is scoped to the new VPC and that VPC does not exist yet.
After the gate scopes the role to the new VPC (policy v2 from
`src/DeployRolePolicy.ts`), a dispatch with `mode: default-security-group`
accepts exactly the one `DefaultSecurityGroup` create (step 1b). Pushes run as
`routine`.

Read a saved personal plan log with `bun plan-check.ts log <plan log>`.

Pre-deploy gate and checked deploy. The workflow's plan step runs
`plan-check.ts plan --stage prod --out <file>`: it plans, refuses a replace,
delete or orphan of any resource, a binding replace, unbind or delete, a
resource outside the stack or a stack action (`src/PlanCheck.ts`, tested in
`test/PlanCheck.test.ts`), and saves the checked plan. The deploy step runs
`plan-check.ts deploy --stage prod --checked <file>`: it plans again, checks
again, and applies that same plan only when it equals the saved one; any
added, removed or changed resource, binding, property digest or action stops
it with `PlanDrift` before any write (`src/CheckedDeploy.ts`, tested in
`test/CheckedDeploy.test.ts`). Each `update` or `replace` row also names what
it changes, as `changes <name>` segments after its bindings: the top-level
declared properties whose new value differs from the row's prior props (never
a value). The prior props are the state's props, except for an interrupted
update (state `updating`), which is read against the props it last applied,
kept under `old`. A property known only after apply reads `(unresolved)` and
claims no change. A parenthesised segment is a fixed note: an update that
continues an interrupted update, finishes a pending replacement, follows a
rename or repairs drift names that first, and a replace of a stopped create
with an incomplete checkpoint reads `changes (incomplete checkpoint)` alone. A
Lambda function update from a settled state with none of those notes, no
changed property and no binding change reads
`changes code (bundle hash, inferred)`, because the plan does not carry the
bundle hash; the inference assumes the plan was made without `--force`, which
the plan step never passes. These names are part of the plan-rows digest and
of the drift comparison. The digest is over the printed lines: the plan step
prints every resource row, sorted bytewise, then one `[fqn] action <verb>`
line per stack action, sorted bytewise, and the digest is SHA-256 over those
lines in that order, joined with a line feed and no trailing one. The job never runs `alchemy deploy`. If either
step refuses, do not re-run or work around it: ask the CI goals driver through
the orchestrator. A change that must replace or delete a resource is an
operator-reviewed deploy, never the push job.

Plan only, and a deploy held to a read plan. A dispatch with `plan_only` runs
the plan step and stops: it prints one row per resource and the plan-rows
digest (SHA-256 over the sorted rows; no property value, secret or salt), and never
reaches the deploy or webhook step. It needs no arming, so
`CI_RUNNERS_DEPLOY_ARMED` stays the one switch for a write. Its log also
prints `plan-check: head sha <sha>`. A deploy dispatched with
`expect_plan_head` and `expect_plan_digest` set to those two values refuses
unless it runs on the plan-only run's commit and prints the same rows digest
(the digest is given as its 64 lower-case hex characters, with or without the
`sha256:` prefix; any other value is refused):
the head is compared before anything plans, the digest before any write. The
two pins travel together (one without the other is refused), and a
`bootstrap` or `default-security-group` dispatch is refused without them. A
push carries neither and runs as routine. The rows and digest print before the
check, so a refused plan is still read whole.

A plan-only run holds the `alchemy-ci-runners-prod` concurrency group, and
that group never cancels a run in progress but keeps only one pending run: a later run for the group
cancels the one already waiting. So do not dispatch `plan_only` while
`CI_RUNNERS_ROUTINE_ARMED` is set and a push run is pending, or one of the
two is cancelled. The digest covers the rows, labels, bindings and stack
actions, not the commit, so it stays the same across commits that plan the
same rows; `expect_plan_head` is what binds the commit. Relay both runs' head
SHA with the deploy run's `plan-rows digest` log line.

Resuming a stopped bootstrap. A deploy that stops part-way leaves a state row
`creating` for each resource it had started. The next plan shows such a row
as `resumed create`, with the bindings the stopped run saved as `noop` or
`update`. One row kind shows `resumed create (replace of an empty
generation)`: an event-source mapping checkpointed before its queue existed,
which Alchemy plans as a replace although no mapping was ever made. Step 1a
takes these; every other expectation refuses the replace
(`ResumeKind` in `src/CheckedDeploy.ts`). Before relaying such a plan, check
that no mapping targets a `beep-fleet-prod-*` function and that CloudTrail
shows no `CreateEventSourceMapping` since the stopped run. Never delete a
state row by hand to change what the plan shows.

Deploy role policy. The role holds the policy as customer managed policies
`ci-runners-deploy-<n>` under `/beep-alchemy-deploy/`, because the document
is longer than one inline policy. `bun deploy-role-policy.ts --out-dir <dir>
--vpc-arn <arn>` writes them as `managed-<version>-<n>.json`, split in
statement order at 6,144 characters (`managedPolicyDocuments`). The live role
holds v2, so pass the fleet VPC ARN (the one VPC tagged `alchemy::stack=CiRunners`
and `alchemy::stage=prod`). `--before-vpc` writes the step-0 v1 document
instead; a run with neither flag, or with both, fails
(`DeployPolicyVersionUnstated`) rather than silently writing v1. Apply a
version with `aws iam create-policy-version --set-as-default` on each, delete
the oldest non-default version first when a policy already has five, then run
the principal simulations on the live role. Which call needs which statement,
and what is deliberately not granted:
`goals/infra-alchemy-rebuild/research/p5-ci-runners-deploy-role-coverage.md`.

User data. The post-install travels gzip-compressed and base64-encoded and is
sourced by the user data shell (`packPostInstall`); inline it would push the
rendered user data past EC2's 16 KiB limit. `test/RunnerBootstrap.test.ts`
keeps the rendered size under the limit, and cutover step 3 proves each pool
boots and completes a real job.

Workflow move (cutover step 4, option A; decision "CI runners workflows end
on the beep-fleet labels"). Every workflow job that ran on the Pulumi fleet
requests the fleet's labels: `heavy.yml`'s nine jobs, `cache-warm.yml` and the
`fleet-lane-probe.yml` default request `beep-fleet-heavy`, and
`shard-overflow.yml` requests `beep-fleet-overflow`. `fleet-shadow-check.yml`
probed the overlap and was deleted with the Pulumi program in P6 (decision
"fleet-shadow-check is repointed for the overlap and deleted at the Pulumi
cleanup").
The runner groups keep their names, so a label and its group differ: the
CLI's `SHARD_OVERFLOW_RUNNER_LABEL` is `beep-fleet-overflow` and
`SHARD_OVERFLOW_RUNNER_GROUP` is `beep-shard-overflow`, and
`beep ci shard-overflow-preflight --webhook-url <url>` finds the group by its
name and expects the stack output `webhookUrl` (the Lambda function URL
`deploy-ci-runners.yml` prints as `webhookUrl=<url>`). The stack stays in
`overlap` until the phase PR, so jobs queue on the overlap caps (heavy 1,
overflow 2) in between; the phase moves to `primary` only after the drain
checks of step 4. Rollback is the step 4 rollback list, ending with a revert
of the workflow PR.

Outside IaC, owned by the operator: the org runner groups `beep-ec2-heavy` and
`beep-shard-overflow` (selected workflows only; the jobs in them request
`beep-fleet-heavy` and `beep-fleet-overflow`; `beep-shard-overflow` admits
exactly this repository's `shard-overflow.yml` and the seven `fleet-*.yml`
workflows of `beep-effect/inventory-import`, all at `refs/heads/main`, and
exactly those two repositories, which the preflight checks) and the GitHub App and webhook
that deliver `workflow_job` events to the fleet's function URL. Cutover order,
checks and rollback: decision "CI runners cutover from the Pulumi fleet".

Shared overflow accounting. Test Plan predicts hosted wait from this repository
alone. For each Check request, `shard-overflow-usage.yml` runs the default
branch's definition without a checkout. It counts the private partner's queued
and running `beep-fleet-overflow` jobs. The only published value is a count.
Check accepts one unexpired count from a single successful workflow run on
main for the exact Check run ID and attempt. It measures the two-minute
limit from GitHub's creation time for the count artifact. Time spent waiting
for a runner before collecting the count does not age it. A genuinely old
count still leaves every shard hosted, even if the workflow just completed.

Test Plan checks immediately and can wait another 40 seconds for a queued
collector, subject to a one-minute step timeout. Reruns skip the lookup
because GitHub does not send another `workflow_run: requested` event.
A job-only rerun can inherit the original split without rerunning Test Plan.
The called workflow checks the attempt and both switches at placement time.
It runs that same partition on `ubuntu-24.04` on every retry, preserving its
checks and artifacts. Both queues share the 48-runner ceiling. The snapshot cannot reserve
capacity against concurrent submissions.

Before admitting a partner, verify the triggers and fork guards of the
reusable workflows and their callers. Group membership checks only which
workflows can run. Keep private repository forking and workflows from fork
pull requests disabled until the workflows independently reject forks.

Before enabling the reader, the fleet owner restricts the
`shard-overflow-usage` environment to main and provides
`OVERFLOW_PARTNER_ACTIONS_READ` there with Actions read access to Inventory
Import alone. Keep this credential out of repository secrets and Check.
The exact demand count is public in the artifact name and payload. The
artifact expires after one day. Disabling collection cannot retract any
counts already seen. Leave `BEEP_SHARD_OVERFLOW_USAGE` unset unless the
fleet owner has approval to publish that count. After approval and pinning
the merged CI binary with `--partner-jobs`, set the repository variable
`BEEP_SHARD_OVERFLOW_USAGE=publish-count`. The existing
`BEEP_SHARD_OVERFLOW` switch still applies. There is no private lookup
on forks. A disabled reader, a missing credential, a failed or partial
listing, an expired count, a rerun without a new observation or an old
binary leaves Beep's shards hosted. A measured zero permits normal
routing. Turning the usage variable off restores the hosted fallback
without changing the partner's runner access.

Both pools install the Chromium libraries at boot, including on baked
images. A failed RPM transaction gets one retry after five seconds. A
second failure stops registration, which can leave jobs queued in either
pool. Before admitting partner traffic, verify a fresh runner in each pool
registers and a Chromium smoke test passes. If installs repeatedly fail,
restore the previous launch template versions for both pools. Switching
off overflow routing alone cannot recover jobs already assigned.

Runner image. `productionConfig.image.amiId` in `src/Config.ts` pins the AMI.
`bun run beep runners bake` writes a fresh image's id there and its receipt to
`runner-image.json` beside it; the merge of that pin deploys it through the
workflow above, and `check.yml`'s Repo Sanity job warns when the receipt does not match the pin
or the current lockfile and Bun (`bake --check --manifest`). The Pulumi fleet
(`beep-ci-runners/production`) was destroyed at cutover step 6, and its program
left the repository with `infra/` in P6.

## Acceptance evidence

`alchemy plan` has no changes-pending exit code and GitHub secrets re-upload on
every deploy, so the per-stack acceptance is: the plan log shows no create or
replace, and `alchemy drift --stage prod` exits 0. The plan step in every deploy
workflow is that log.

## Local stages

Personal stages (`live_$USER`, `dev_$USER`) use the same store. Export AWS
credentials for the bucket into the environment (the `export-credentials`
recipe above), pass the provider credentials through `op run` with `op://`
references, and always pass `--stage`. `prod` refuses to
run without `CI=true`, except `@beep/infra-hosts` (D21).

## Pins and patches

`alchemy`, `@alchemy.run/*` and `@distilled.cloud/*` are root catalog entries
pinned to exact versions; a bump is its own PR with `alchemy plan` no-op on
every stack (D13). An upstream fix merged but unreleased rides as a bun
`patchedDependencies` patch on the pinned version and is dropped in the bump
that ships it. Current: `patches/alchemy@2.0.0-beta.85.patch` carries the
`Artifacts.cached` fix (waiters settle on failure; verify at bump time with
`grep -n onExit node_modules/alchemy/lib/Artifacts.js`).

## Adding an infra package

```sh
bun run beep create-package infra-<name> --family tooling --kind infra --description "..."
```

Then add `alchemy.run.ts` at the package root declaring the shared store, the
`CI` guard on `prod`, and a deploy workflow per the shape above with its own
concurrency group. Every repo law applies: schema-first, `effect/<Module>`
leaves, tests on the `@alchemy.run/test` harness, `package-verify` before
handoff. Use the shipped primitive first; a repo-owned resource exists only
where `goals/infra-alchemy-rebuild/research/use-this-never-roll-that.md`
records a verified gap.

## Turbo cache

`@beep/infra-turbo-cache` (`packages/tooling/infra/turbo-cache`, stack
`TurboCache`) is the Turborepo remote cache: a Worker over an R2 bucket at
`https://beep-turbo-cache.beep-effect.workers.dev`, team `beep`. Policy,
protocol and the cache-input review: the package README.

### Deploy

`prod` deploys from `main` through `.github/workflows/deploy-turbo-cache.yml`
(environment `turbo-cache-prod`, concurrency group `alchemy-turbo-cache-prod`):
package tests, plan, deploy, then a smoke check that the Worker answers an
anonymous status request with 401 and an unknown path with 404. The
workflow also takes a bare `workflow_dispatch`; never dispatch it in a loop
during a busy hour, because each run takes a hosted runner slot (the condition
the ci-lane-economics window-5 owner cleared it on). The
environment holds `ALCHEMY_STATE_ROLE_ARN`, `CLOUDFLARE_API_TOKEN`,
`CLOUDFLARE_ACCOUNT_ID` and, optionally, `TURBO_CACHE_ALERT_EMAIL` (comma
separated; unset means no error alert).

The Cloudflare token needs, beyond what the Worker stacks use (Workers Scripts
Write, Account Settings Read), **Workers R2 Storage Write** for the bucket, and
**Notifications Write** once `TURBO_CACHE_ALERT_EMAIL` is set.

A personal stage, from the package directory:

```sh
eval "$(aws configure export-credentials --profile elpresidank-vault --format env)"
export AWS_REGION=us-east-1
CLOUDFLARE_API_TOKEN=op://BEEP_SECRETS/BEEP_SECRETS/CLOUD_CLOUDFLARE_ALCHEMY_TOKEN \
CLOUDFLARE_ACCOUNT_ID=op://BEEP_SECRETS/BEEP_SECRETS/CLOUD_CLOUDFLARE_ACCOUNT_ID \
  op run -- bunx alchemy deploy --stage dev_$USER --yes --env-file /dev/null
# ... and the same with `destroy --stage dev_$USER --yes` afterwards.
```

`destroy` refuses a bucket that still holds artifacts (`BucketNotEmpty`;
Alchemy's `R2.Bucket` has no empty-on-delete option): delete the personal
stage's objects first, through the R2 objects API or the dashboard, and never
touch another stage's bucket.

Only `prod` pins its names (`beep-turbo-cache` for the bucket and the Worker)
and retains the bucket and tokens on destroy; a personal stage gets generated
names and is removed completely.

### Issue a token

Tokens are `Random` resources in state, one per policy principal; they never
appear in a stack output or a log. `token.ts` reads one from state and writes
it to a receiving command's stdin, printing only `TURBO_API` and `TURBO_TEAM`.
Run it from the package directory with the state-store credentials exported
(the first two lines above):

```sh
# CI writer: protected main pushes only.
bun token.ts --stage prod --team beep --principal ci-main -- \
  gh secret set TURBO_CACHE_WRITE_TOKEN --env turbo-cache-write --repo beep-effect/beep-effect
# CI reader: same-repository pull requests (forks never receive secrets).
bun token.ts --stage prod --team beep --principal ci-pr -- \
  gh secret set TURBO_CACHE_READ_TOKEN --repo beep-effect/beep-effect
```

Pipe a trusted workstation's cache token from the mint into a 1Password
item template and store it through the PATH `op` shim. Retain the reference to
the corresponding item field.

P6 deleted the AWS cache's credentials (variables `TURBO_API` and `TURBO_TEAM`,
secrets `TURBO_READ_TOKEN`, `TURBO_TEAM` and `turbo-cache-write/TURBO_TOKEN`)
once cutover step 6(d) had destroyed that cache. `@beep/infra-github` lists the
Worker's secrets as unmanaged (the values come from this stack's state, not
from 1Password).

### Rotate or revoke a token

Raise the principal's `rotation` in `src/Worker.ts` (`cachePolicy`) and merge:
the deploy creates a new token for that principal only and the old one stops
working on the same deploy. Re-issue it with `token.ts`. To revoke a holder,
remove its principal and merge. To add one (a new trusted workstation), add a
principal with `access: "write"` (or `"read"`) and merge, then issue.

### Enroll a client

A client needs three values: `TURBO_API` (the Worker origin), `TURBO_TEAM`
(`beep`) and `TURBO_TOKEN` (its principal's token). For CI, the setup action
passes them from `vars`/`secrets`; for a workstation, put them in the
checkout's environment from 1Password references (`op run`), never as raw
values in a dotenv file. Verify with a remote round trip: `turbo run <task>
--summarize` in a clean cache directory reports `"source": "REMOTE"` on the
second run. A read token's upload is refused with `403 read_only`, so a PR job
can never seed the cache.

### CI enrolment (stage 2)

Every push and pull-request job that calls `.github/actions/setup-monorepo-ci`
with `turbo-remote-cache` reads the Worker cache: `heavy.yml`, `check.yml`,
`shard-overflow.yml` and `storybook.yml`. Each passes

| Input | Value |
| --- | --- |
| `turbo-api` | `vars.TURBO_CACHE_API` (`https://beep-turbo-cache.beep-effect.workers.dev`) |
| `turbo-team` | `vars.TURBO_CACHE_TEAM` (`beep`) |
| `turbo-token` | `secrets.TURBO_CACHE_WRITE_TOKEN` on pushes only (`turbo-cache-write` environment, principal `ci-main`) |
| `turbo-read-token` | `secrets.TURBO_CACHE_READ_TOKEN` (repository secret, principal `ci-pr`) |

and no `r2-*` inputs, so the R2 pilot's adapter never starts in CI and cannot
override `TURBO_API`. `beep ci job-env` decides the posture: protected `main`
pushes write; same-repository pull requests and `schedule` or
`workflow_dispatch` runs on `refs/heads/main` read (`local:rw,remote:r`, read
token only); forks and every other event stay local. The two callers that run
only on schedule or dispatch, `data-sync.yml` (dispatch only) and
`property-laws-nightly.yml` (schedule and dispatch), pass `turbo-remote-cache`,
`turbo-api`, `turbo-team` and `turbo-read-token` and never a write token. They
ran local-only from stage 2 until the follow-on chain landed: the `job-env`
read grant, the `beep-ci` pin bump that ships it (`beep-ci-69e898ef9350`), then
the restore of these inputs. The scheduled `cache-warm.yml` pass writes the Worker cache too
(`TURBO_CACHE_WRITE_TOKEN`), so the 30-day bucket expiry never leaves CI cold;
its R2 adapter now starts only for the explicit `r2_probe` qualification
dispatch.

The AWS Lambda cache is gone: cutover step 6(d) destroyed it on 2026-11-26, and
P6 deleted its names (`vars.TURBO_API`, `vars.TURBO_TEAM`,
`secrets.TURBO_READ_TOKEN`, `secrets.TURBO_TEAM` and the `turbo-cache-write`
environment's `TURBO_TOKEN`). A checkout whose `.env` still
points `TURBO_API` at the AWS host only loses its remote reads. The R2 pilot
(`vars.TURBO_R2_*`, `secrets.TURBO_R2_*`) stays enrolled for
`@beep/infra-turbo-cache`'s `r2-pilot`. Rollback of stage 2 no longer has an
old cache to fall back to: restore the Worker callers instead.
