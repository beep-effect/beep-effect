# Contributing

Read the [architecture](docs/architecture.md), [engineering standards](docs/standards/README.md)
and the affected package README. Agents also follow [AGENTS.md](AGENTS.md).

1. Work on a branch. Install with `bun install --frozen-lockfile`.
2. Read package decisions with `bun run beep decisions for <path>`.
3. Add a focused test and update any examples or operational instructions.
   Keep client material, credentials and private notes outside the repository.
4. Run `bun run beep quality package-verify <@beep/package>` for each changed
   package and `bun run beep docs links` for documentation.
5. Commit the change, run `bun run beep push` and open a pull request with
   `bun run beep pr open --title "<title>" --body-file <path>`. Describe the
   behavior, checks and limits. Address review findings and wait for the
   [merge conditions](AGENTS.md#quality-operator).
