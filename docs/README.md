# Documentation

Start with [architecture](architecture.md) and the [engineering standards](standards/README.md).
The [roadmap](ROADMAP.md) orders work. Each [goal](../goals/README.md) owns its status.

## Practice operations

- [Docketing](product/solo-firm-docketing.md) and [practice service](runbooks/practice-service.md)
- [Intake registration](runbooks/docket-intake-entra-registration.md) and [outbox registration](runbooks/m365-agent-outbox-registration.md)
- [Contacts grant removal](runbooks/practice-m365-contacts-seeding.md) and [secret references](runbooks/onepassword-beep-secrets-layout.md)
- [Practice workstation](runbooks/practice-box-how-to.md) and [skill delivery](runbooks/practice-claude-mod-delivery.md)

## Development and hosting

- [TypeScript](runbooks/typescript-toolchain.md), [cloud setup](runbooks/cloud-environments.md) and [design lint](runbooks/design-system-lint.md)
- [Runners](runbooks/ci-runner-reliability.md), [hosted checks](runbooks/ci-hosted-settings.md) and [cache inputs](runbooks/turbo-cache-inputs.md)
- [Infrastructure](runbooks/alchemy-infra.md), [cost controls](runbooks/aws-cost-operations.md) and [deployments](runbooks/vercel-deploys.md)
- [Coverage artifacts](runbooks/ci-coverage-artifacts.md) and [Fallow cache](runbooks/fallow-audit-cache.md)
- [Threat model](security/threat-model.md) and [all runbooks](runbooks/)

Keep private notes under the ignored `docs/_internal/` directory. Never commit them.
