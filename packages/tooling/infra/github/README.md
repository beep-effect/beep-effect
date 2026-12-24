# @beep/infra-github

The `InfraGithub` Alchemy stack: the `beep-effect/beep-effect` repository settings, its
`main` ruleset (with the beep-reviewer advisory switch), the deploy environments and their
variables, repository variables and labels. Packet: `goals/infra-alchemy-rebuild` (P3, D10,
D20). Runbook: `docs/runbooks/alchemy-infra.md`.

Status: built and planned read-only against the live repository. Not deployed; the deploy
workflow ships disarmed until the reviewed live adoption.

## Design

Design order is schema, typed configuration, then resources.

1. **Schema** (`src/Config.ts`): `StackConfig` and its parts (`RepositorySettings`,
   `MainRuleset`, `EnvironmentSpec`, `VariableSpec`, `LabelSpec`, `UnmanagedObject`), with
   `LiteralKit` domains for every literal set (`MergeMethod`, `BypassActorType`,
   `BypassMode`, `RulesetEnforcement`, `ObjectClass`).
2. **Configuration** (`src/Production.ts`): `productionConfig`, the live state captured
   2026-11-13 restricted to what the stack owns, plus `unmanaged`, every live object the
   stack leaves alone with its reason. The configuration does not depend on the stage.
3. **Resources** (`src/Stack.ts`): `declareStack(config)` declares shipped
   `@alchemy.run/github` resources only (`Repository`, `Ruleset`, `Environment`,
   `Variable`, `Label`); no repo-owned resource.

### Ownership on day one

| Object | Disposition | Why |
| --- | --- | --- |
| Repository settings sent by `GitHub.Repository` | adopted (`adopt(true)`, `protect()`) | singleton (D20); converged by name |
| Settings `GitHub.Repository` does not send (squash/merge commit title and message, update-branch, signoff, security and analysis) and `description`, `visibility` | unmanaged | provider gap; the stack never sends them |
| Ruleset `main` (10240248) | adopted (`adopt(true)`, `protect()`) | singleton (D20); same-name ruleset reads as `Unowned` |
| Ruleset `queue-lab` (26917133) | unmanaged | `goals/merge-queue-lab` parks it and `merge-group-parity` re-arms it by a live edit |
| Environments `beep-effect-web-prod`, `turbo-cache-prod`, `turbo-cache-write` | owned, adopted by name | Alchemy deploy environments; branch policy `main` |
| Environment `fleet-watch` | owned, created by the stack | the fleet missed-event check (`fleet-missed-event-check.yml`); branch policy `main` |
| Environment `fleet-watch-gap` | owned, created by the stack | the same check's five-minute gap: a 5-minute wait timer holds the gap job before it takes a runner; branch policy `main`, no secret and no variable |
| Environment `professional-desktop-release` | unmanaged | its policy is a tag pattern; the provider recreates missing policies as branch policies |
| Environment `storybook-prod` and its variable `ALCHEMY_STATE_ROLE_ARN` | unmanaged | left by the destroyed Storybook stack; deleting it is an attended act |
| Vercel-created environments (`Preview*`, `Production*`, `vercel-*`, 22 in all) | unmanaged | owned by the Vercel App; the OIP stack (P4) decides |
| Env variable `ALCHEMY_STATE_ROLE_ARN` on `beep-effect-web-prod` and `turbo-cache-prod` | owned | value is known and non-secret |
| Repo variables `KNOWLEDGE_MINT_APP_CLIENT_ID`, `KNOWLEDGE_MINT_APP_SLUG` | owned | App config fed as stack config (D10) |
| Repo variable `BEEP_SHARD_OVERFLOW` | unmanaged | an operator switch flipped live |
| Repo variables `TURBO_*` | unmanaged | the turbo cache cutover sets them |
| All 26 labels | owned, adopted by name | `GitHub.Label` observes by name and updates |
| Every secret (10 repository, 10 environment) | unmanaged | see "Secrets" |
| Environment secret `INFRA_GITHUB_APP_PRIVATE_KEY` on `infra-github-prod` | operator-set, not managed by the stack | the deploy identity; only the token-mint step reads it (ruling 2026-11-14) |
| Repository webhook 714397446 (`workflow_job`, the CiRunners fleet's function URL) | unmanaged | the ci-runners stack owns its secret. Cutover step 6b (2026-11-26) deleted the Pulumi controllers' hooks 663255260 and 711445970; 714397446 is the fleet's only delivery path |
| Actions permissions | unmanaged | no `@alchemy.run/github` resource (verified gap) |

Every resource is retained on removal (`RemovalPolicy.retain()` over the whole stack): a
dropped declaration or a destroyed stage forgets the object and deletes nothing. The
repository and the `main` ruleset are also `protect()`ed, so a plan that would replace or
delete them fails before anything is applied.

### Secrets

`GitHub.Secret` re-uploads its value on every deploy, so a secret is managed only when the
deploy can read its value. On day one the stack manages none:

- Has a 1Password source: `KNOWLEDGE_MINT_APP_PRIVATE_KEY` (`beep-knowledge-mint GitHub App`
  item, `private_key`); `fleet-watch/FLEET_WATCH_APP_PRIVATE_KEY` (`beep-fleet-watch GitHub App`
  item, `private_key`). `VERCEL_TOKEN` has two candidate fields (`CLOUD_VERCEL_TOKEN`,
  `CLOUD_VERCEL_API_TOKEN`) and no record of which one it holds.
- No known source: `APP_ENV`, `APP_LOG_FORMAT`, `APP_LOG_LEVEL`, `APP_NAME`, `NEXT_PUBLIC_ENV`.
- Produced by another stack (named, not duplicated): `TURBO_R2_READ_ACCESS_KEY_ID`,
  `TURBO_R2_READ_SECRET_ACCESS_KEY`, `TURBO_CACHE_READ_TOKEN`,
  `turbo-cache-write/{TURBO_R2_WRITE_ACCESS_KEY_ID,TURBO_R2_WRITE_SECRET_ACCESS_KEY,TURBO_CACHE_WRITE_TOKEN}`
  (turbo cache); `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` on
  `beep-effect-web-prod`, `turbo-cache-prod` (each stack's deploy). The same two
  names also remain on `storybook-prod`, whose stack is destroyed.

Ruling (packet gate, 2026-11-13): every secret stays unmanaged on day one, and no
1Password service-account token goes into CI for this stack. The lists above are what a
later decision works from. Amended 2026-11-14 for one credential, the deploy identity. The
`beep-infra-github` App's private key is an environment secret on `infra-github-prod`
(`main`-only branch policy). It enters CI only in the token-mint step, which exchanges it
for a one-hour installation token. It is never a repository secret, and the operator mints
and stores it (decision `2026-11-14-packet-gate-ruling-the-infra-github-app-key-is-the-one-credential-that-enters-ci`).

### Secrets from a workstation: `InfraGithubSecrets`

`secrets.alchemy.run.ts` is a second stack with its own state. It owns only the environment secrets
that `productionSecretsConfig` (`src/Production.ts`) declares, and it reads each value from
1Password at deploy time (decision
`2026-11-23-environment-secrets-come-from-a-workstation-only-infragithubsecrets-stack`). Today
that is one secret, `fleet-watch/FLEET_WATCH_APP_PRIVATE_KEY`, from the
`beep-fleet-watch GitHub App` item.

- `secrets.env` holds one `NAME="op://..."` reference per secret and never a value. A test
  holds it equal to `secretsEnvFile(productionSecretsConfig)`.
- No workflow references the stack, and a test checks that. Every stage writes the live
  repository's secrets, so the stack has no preview: any stage other than `prod` dies with
  `SecretsStageIsNotProd` before it reads configuration or sends a request, and the read-only
  provider set refuses `Secret` writes too. On `prod` it refuses to start when `CI` is set and
  requires `INFRA_GITHUB_SECRETS_PLANE=workstation`.
- Values stay `Redacted`, so they never reach logs or state, and the upload is sealed to the
  environment's public key. `op run` masks values in its output.
- The CI stack keeps each of these secrets in `unmanaged`, so the two stacks never compete.
- An apply is an announced live step. Run it from this directory, with the PATH `op` shim
  (the agent service account can read the item) and the AWS state credentials exported as
  in the runbook:

  ```sh
  GITHUB_TOKEN="$(gh auth token)" INFRA_GITHUB_SECRETS_PLANE=workstation \
    op run --env-file=secrets.env -- bunx alchemy deploy secrets.alchemy.run.ts --stage prod --yes --env-file /dev/null
  ```

  Read back the timestamp only:
  `gh api repos/beep-effect/beep-effect/environments/fleet-watch/secrets/FLEET_WATCH_APP_PRIVATE_KEY --jq .updated_at`.

### Credential

The workflow's own `GITHUB_TOKEN` cannot administer rulesets, environments or variables, and
no installed App has those permissions (`beep-ci-fleet-controller` has administration but is
the runner fleet's identity). Accepted (packet gate, 2026-11-13): a dedicated App
`beep-infra-github`, minted by `bun run beep github app mint beep-infra-github` from the
manifest checked in under the repo-configs policy data (`github-apps/beep-infra-github.manifest.json`,
D10), installed on `beep-effect/beep-effect` only, with repository permissions
`administration` (settings, rulesets), `environments`, `actions_variables` and `issues`
(labels) at write and `metadata` at read; no secrets permission while no secret is managed.
The mint is the operator's; the steps are in the runbook's InfraGithub section. Its id is the
`infra-github-prod` environment variable `INFRA_GITHUB_APP_ID` and its key the environment
secret `INFRA_GITHUB_APP_PRIVATE_KEY`; the workflow mints a one-hour installation token with
`actions/create-github-app-token`. `@alchemy.run/github` beta.86 also ships `GitHub.fromApp`,
which could mint in-process instead.

### The beep-reviewer switch

The stack does not own the `beep-reviewer` check (window-5 requirement, option (b)): the
deploy reads the live ruleset and writes its `beep-reviewer` entry back exactly as it is,
App binding included, so `beep reviewer ruleset release|require --apply` stays the only
switch, armed or not. The ruleset is written as a whole body, so leaving the check out of it
(option (a)) would remove it; carrying it is what the resource model supports. Tests prove a
live check survives a deploy present and absent. Because the body is built from a capture,
`src/RulesetWriteGuard.ts` wraps the `GitHub.Ruleset` provider: immediately before the PUT
it re-reads the live ruleset and refuses its PUT if it no longer equals the capture. The
refusal stops that PUT only: writes other resources completed earlier in the same deploy stand. This closes the capture-to-PUT window except for the single GET-to-PUT round-trip: a
switch flipped inside that round-trip is overwritten and not detected. Tests cover the equal
case and the check flipped either way. The post-deploy check (`--reviewer-from`) fails when the
ruleset differs from what the deploy wrote, which means it moved after the write and nothing was
undone. The remaining round-trip is covered by practice: the switch is not flipped while a
`Deploy infra-github` run is in progress (runbook, InfraGithub section).

### The ruleset 10240248 guard

`src/RulesetGuard.ts` states every field the deploy writes for ruleset 10240248 (name,
target, enforcement, conditions, bypass actors, the rule types in order, the pull request
settings and merge methods, the strict policy, required checks with their integration ids)
and compares it with a capture of the live ruleset. The guard fails closed: the capture is decoded strictly, so an unknown key, an
unknown rule type, a missing field, or a setting the provider never sends standing away
from its default (required reviewers, an enabled dismissal restriction,
`do_not_enforce_on_create`) refuses the deploy in both modes instead of being skipped. `ruleset-guard.ts`
is its command. The deploy workflow runs it between plan and deploy and again after the
deploy. `--diff-only` prints the same field-by-field diff without failing: the read-only
pre-arming evidence (runbook, InfraGithub section). On 2026-11-14 the diff against live was
empty.

### The prod create guard

`src/ProdWriteGuard.ts` wraps every `prod` provider. Only the logical ids on
`productionCreateAllowList` (`src/Production.ts`) may take the create path, and those are
the ids whose providers converge an existing object by name. `MainRuleset` is not on it,
because the shipped ruleset create path POSTs a second ruleset: a plan that cannot find the
live one fails. The repository's create path must find the live repository. A planned
`replace` fails the plan, and `precreate` and `delete` always fail. The tests prove the
first prod plan on the seeded fake is `{"create":39,"adopted":1}` with no deletions and no
writes, and that the deploy sends no POST and no DELETE. Runbook: "The prod create guard".

## Commands

```sh
bun run test     # census snapshot + stack tests on an in-memory GitHub, no token
```

Read-only preview against the live repository. A non-`prod` stage cannot write: its GitHub
providers (`src/ReadOnlyProviders.ts`) keep read and diff and fail create, update and
delete with `PreviewStageIsReadOnly` before any request, so `alchemy deploy` on it fails
closed whatever token is present:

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
