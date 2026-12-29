# beep-effect

A TypeScript workspace for running a law practice. The practice service
processes incoming mail, proposes calendar entries for review and sends a
daily notice. A separate read-only server answers questions about matters
from a local knowledge graph.

The repository contains code and synthetic fixtures. Mail, client records
and graph bundles stay outside it.

## Find the right entry point

| To understand | Start with |
| --- | --- |
| A message becoming a tentative calendar entry | [Practice service](apps/practice-service/README.md) |
| Matter lookup and access checks | [Graph server](apps/practice-kg-mcp/README.md) |
| Why the outbox checks drafts and refuses automated sending. A person sends from Outlook | [Microsoft 365 outbox](packages/drivers/m365-mcp/README.md) |
| Practice rules and their adapters | [Architecture](docs/architecture.md) |
| Reusable values and infrastructure | [Foundation](packages/foundation/) and [drivers](packages/drivers/) |
| The public websites | [Beep](apps/beep-effect-web/) and [OIP](apps/oip-web/) |
| Repository commands | [CLI](packages/tooling/tool/cli/) |

## Get started

Use Git and the Bun version specified in [package.json](package.json).
From the repository root, install dependencies with lifecycle scripts enabled.
The install prepares the compiler used for Effect diagnostics.

```sh
bun install --frozen-lockfile
bun run beep --help
bun run beep docs links
```

These commands require no mailbox or corpus. To check a package, pass its
manifest name to the verification command.

```sh
bun run beep quality package-verify @beep/schema
```

Read the [toolchain notes](docs/runbooks/typescript-toolchain.md) if the
compiler patch fails. See [contributing](CONTRIBUTING.md) for changes and
[security](SECURITY.md) for reporting a problem.

## Read further

- [Documentation](docs/README.md) links operating instructions and design rules.
- [Engineering standards](docs/standards/README.md) explain schemas, Effect and testing.
- [Roadmap](docs/ROADMAP.md) lists active and paused work.
- [License](LICENSE) and [third-party notices](THIRD_PARTY_NOTICES.md)
