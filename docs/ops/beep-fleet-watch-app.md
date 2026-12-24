# beep-fleet-watch GitHub App

The identity behind `.github/workflows/fleet-missed-event-check.yml`. On its cron (which
GitHub throttles to a few runs a day) and whenever `Check`, `Heavy Admit` or `Cache Warm` is
requested, the workflow runs `beep ci fleet-missed-event-check`, unless its guard job (job token,
`actions: read`, no App token) finds a check that started less than eight minutes ago. The check
compares the jobs the runner fleet was asked to serve with the deliveries its `workflow_job`
webhook received and with the organization's self-hosted runners (goal `infra-alchemy-rebuild`,
P5). It only reads.

A checking run has three more jobs after the guard. The first-read job reads the runners and saves
the read as a job output. The gap job waits out the 5-minute timer of the `fleet-watch-gap`
environment before it takes a runner. The check job loads the first read, sleeps whatever is still
missing of the 300 seconds, and reads the runners again. When the first read is missing,
unreadable or more than 15 minutes old, the check job takes both reads itself.

## Shape

- Owner: the `beep-effect` organization. The App is private, with no webhook and no events.
- Permissions are all read-only. Each one covers an endpoint the check calls:

  | Permission | Level | Endpoint the check reads |
  | --- | --- | --- |
  | Actions (repository) | read | `repos/{repo}/actions/runs`, `actions/runs/{id}/jobs` |
  | Webhooks (repository) | read | `repos/{repo}/hooks/{id}/deliveries` and one delivery |
  | Self-hosted runners (organization) | read | `orgs/{org}/actions/runners` |
  | Metadata (repository) | read | required by GitHub |

  The check job's token request asks for exactly the first three, so the App holds nothing
  the token never uses. In particular it has no Administration permission: listing the
  organization's runners needs only Self-hosted runners read. That is the one permission the
  first-read job's token requests.
- Installed on **Only select repositories**: `beep-effect/beep-effect`.
- Credentials live in 1Password, item `beep-fleet-watch GitHub App` in vault `BEEP_SECRETS`,
  with fields `app_id`, `client_id`, `installation_id`, `slug` and `private_key` (concealed).
- Actions settings sit on the `fleet-watch` environment, whose deployment branch policy is
  `main` and which `@beep/infra-github` declares:
  - variable `FLEET_WATCH_APP_CLIENT_ID`: the `client_id`, not the numeric `app_id`;
  - secret `FLEET_WATCH_APP_PRIVATE_KEY`.
- The gap job uses the `fleet-watch-gap` environment, which holds no variable and no secret.

## Registration (two clicks and one install)

`packages/tooling/policy-pack/repo-configs/data/github-apps/beep-fleet-watch.manifest.json`
holds the manifest. `--dry-run` prints it unchanged.

1. Run `bun run beep github app mint beep-fleet-watch`. Before it listens, the launcher checks
   access to `BEEP_SECRETS` through the workstation's PATH `op` shim.
2. Open `http://localhost:8787` in the agent's Chrome profile as `kriegcloud`. If a sign-in
   prompt appears, paste the 1Password password and one-time code with `op-clip`. Click
   **Create beep-fleet-watch in beep-effect**.
3. On GitHub's page, click **Create GitHub App for beep-effect**. GitHub redirects to the
   loopback callback. The callback converts the manifest and pipes the item into
   1Password. The terminal then prints the App's slug and `app_id`. The private key never
   reaches the page, the terminal, argv or a file.
4. Install the App. On its settings page
   (`https://github.com/organizations/beep-effect/settings/apps/<slug>`):
   1. Click **Install App** in the left sidebar.
   2. Click **Install** beside `beep-effect`.
   3. Choose **Only select repositories**, pick `beep-effect/beep-effect`, and click
      **Install**.
5. Press Ctrl-C to stop the launcher.

Never use GitHub's "Generate a private key" button: it downloads a PEM. If conversion
succeeds but storage fails, do not reload the callback, because the code is single-use.
Revoke the new App's generated key, delete the uninstalled registration, and register
again.

## Wiring the environment

- `@beep/infra-github` declares the `fleet-watch` environment, with deployment branch policy
  `main`, and its variable `FLEET_WATCH_APP_CLIENT_ID` in
  `packages/tooling/infra/github/src/Production.ts`. The CI deploy creates both on the merge
  to `main`. The client id is not secret; `KNOWLEDGE_MINT_APP_CLIENT_ID` follows the same
  precedent.
- The private key is owned by the workstation-only `InfraGithubSecrets` stack
  (`packages/tooling/infra/github/secrets.alchemy.run.ts`). It reads
  `op://BEEP_SECRETS/beep-fleet-watch GitHub App/private_key` through `op run` at deploy
  time, so no credential that can read 1Password enters CI (packet-gate ruling 2026-11-13).
  The recipe and its guards are in the package README, under "Secrets from a workstation".
  The CI stack lists `fleet-watch/FLEET_WATCH_APP_PRIVATE_KEY` as unmanaged.
- `@beep/infra-github` also declares `fleet-watch-gap`, with the same branch policy and a
  5-minute wait timer. If the workflow runs before that deploy, GitHub creates the environment
  without the timer. The check job then sleeps the rest of the gap itself, and the deploy adds
  the timer and the branch policy to the environment it finds.

## Provisioned 2026-11-23

App `beep-fleet-watch`, app_id 5883973, client_id `Iv23libfygPGvZKKcDb4`, installation 184913707
(selected: `beep-effect/beep-effect`). The installation holds Actions, Webhooks and
Self-hosted runners read, plus Metadata read, and nothing else.
