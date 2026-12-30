# Tooling library declaration checks

Applying the four-tag rule to the source at `8ae25861b4f` found 91
`@since 0.0.0` placeholders, 13 parameter tags and five result tags.
The migrated sources produced zero documentation diagnostics across
18 files, including the internal modules.

| Package | Tag findings before migration | Unit tests passed |
| --- | ---: | ---: |
| @beep/codegen-kit | 13 | 5 |
| @beep/mcpb-kit | 47 | 47 |
| @beep/repo-gate-record | 49 | 33 |

Run Oxlint with `.oxlintrc.docs.json` on the three source directories.
The rule rejects parameter and result tags, so these packages no longer
ask authors to add those tags. Signatures, prose and examples describe
inputs and outputs. Module headers retain their metadata.

For each package and revision, run `tsrs -p tsconfig.json` with
`--emitDeclarationOnly --removeComments --declarationMap false`.
Use separate output directories and build info files for each run.
Compare relative paths and file contents first with `--stripInternal true`
and then with `--stripInternal false`. All 18 declaration files matched
byte for byte in each mode. Package verification passed lint, audit and
example checks for all three packages.
