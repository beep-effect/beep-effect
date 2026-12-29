# Foundation declaration tags

Applying the expanded documentation lint config to the source at
`a9ffc249197` reported 565 violations. Running the same config on the
migrated packages reported none. The config also covers shared UI.

| Package | Findings before migration | Identical declaration files |
| --- | ---: | ---: |
| Chalk | 94 | 8 |
| File Processing | 55 | 15 |
| GitHub Commands | 21 | 3 |
| Identity | 232 | 14 |
| Observability | 110 | 11 |
| Skill Contract | 3 | 2 |
| Text | 48 | 6 |
| Types | 2 | 2 |

Of the 565 tags, 537 were `@since 0.0.0` placeholders. The 61 module
overviews retained their metadata. The remaining tags covered ten parameters,
seven results, five effect requirements, four exceptions and two public
classes. Prose and examples now describe the inputs, results, required
services and failure behavior.

The two `@public` markers belonged to the GitHub Commands classes.
Their [explicit package exports](github-commands.md) remain unchanged.
All 53 package tests passed, including the public leaf and denied import
checks. No internal declaration changed visibility.

## Reproduce the comparison

Run `bunx oxlint -c .oxlintrc.docs.json` with the eight package paths.
For the baseline count, use the expanded config with the original sources.
Follow the [UI declaration comparison](ui-declaration-tags.md) separately
for each package, with fresh output directories at each revision. All 61
declaration files matched byte for byte with comments removed.

For the first change at `eef00b2d369`, compare the ordered fenced blocks and
the remaining source with declaration documentation removed, keeping
package overviews. The 406 fenced blocks and remaining source matched at that revision.
The subsequent IRI parser refactor preserved all 14 Identity declarations.
The two parsers agreed on 45,360 synthetic inputs covering scheme syntax,
user information, hosts, ports, paths, queries and fragments. Compare
the emitted declarations separately and run the Identity suite. The registry
generator now emits the version placeholder only in its module overview.

The [isolated GitHub Commands consumer](github-commands.md) also compiled
against the new declarations with library checking enabled.

## Remaining foundation work

For a diagnostic run only, set the declaration rule's file pattern to
`packages/foundation/*/*/src/**/*.{ts,tsx}` in a copy of the config at the
repository root. At this revision that exposed 2,016 remaining findings
across ten packages. The count includes 121 internal markers.

The broad test directory exclusion previously hid 21 findings in
`@beep/mcp-kit/test/Conformance`, including ten internal markers. Its
manifest exposes the test kit as a consumer entry point. The config now
includes foundation `src/test/**/*.test-kit.ts` files in documentation
checks. MCP Kit still needs export checks before declaration enforcement.
