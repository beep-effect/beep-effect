# beep-knowledge-mint GitHub App

The App whose installation token two workflows push with, because a push made with
`github.token` starts no Check run:

- `.github/workflows/beep-ci-binary.yml` opens the pull request that pins a new CLI binary.
- `.github/workflows/skills-update-train.yml` pushes the skills relock.

The name comes from the workflow it was registered for, which is gone.

## Shape

- Owner: the `beep-effect` organization; private; no webhook; no events.
- Repository permissions: Contents, Pull requests and Issues read and write; Metadata read.
  Issues write is only for the `ready-for-heavy` label, which create-pull-request applies
  through the Issues labels API.
- Installed on **Only select repositories**: `beep-effect/beep-effect`.
- Credentials: 1Password item `beep-knowledge-mint GitHub App` in vault `BEEP_SECRETS`,
  fields `app_id`, `client_id`, `installation_id`, `slug`, `private_key` (concealed).
- Repository Actions settings: variables `KNOWLEDGE_MINT_APP_CLIENT_ID` (the `client_id`,
  not the numeric `app_id`) and `KNOWLEDGE_MINT_APP_SLUG`; secret
  `KNOWLEDGE_MINT_APP_PRIVATE_KEY`.

## Provisioned 2026-10-14

App `beep-knowledge-mint`, app_id 5321422, installation 171500598 (selected:
`beep-effect/beep-effect`). An in-memory installation token confirmed the permissions
above and the single-repository scope, and was revoked after the check.
