# Driver declaration tags

At `1b8fde2438`, enabling the declaration rule for these five drivers
reported 188 placeholders. Every deleted line contained only the
`@since 0.0.0` tag and its comment prefix. The 22 module headers retain
their version tags. The package manifests and visibility annotations
are unchanged.

| Driver | Declaration placeholders removed | Identical declaration files |
| --- | ---: | ---: |
| HubSpot | 28 | 4 |
| M365 | 128 | 8 |
| PGlite | 9 | 3 |
| Sanity | 18 | 4 |
| SQLite | 5 | 3 |

Run `bunx oxlint -c .oxlintrc.docs.json` on the five driver source
directories using the expanded configuration at both revisions.
The migrated sources produced zero findings. Follow the
[declaration comparison](ui-declaration-tags.md) separately for each
driver with fresh output directories. All 22 emitted declaration files
matched byte for byte with comments removed.
