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

## Separate consumer checks

The three package trees on main at `94bdec6d86f` match the original inputs.
Test each revision in three empty projects outside the workspace. Copy source
and its export map into one. For the other two use the declarations above
and the publish export maps, with workspace dependencies staged from their
own built outputs and publish maps. Link dependencies under the declaring
package. Use strict ESNext bundler resolution with TypeScript extensions
enabled, no ambient types, no path aliases and no library skips.

| Root export | Public leaf | Forbidden leaf | Name absent from root |
| --- | --- | --- | --- |
| Codegen Kit `GeneratedModule` | `CodegenKit.models` | `internal/format` | `makeFormatter` |
| MCPB Kit `McpbTarget` | `McpbKit.models` | `internal/steps` | `copyDirectory` |
| Repo Gate Record `ROOT_RUNS_KEPT` | `RunId` | `internal/files` | `memoryFiles` |

All six projects compiled the public consumer. It assigns the root constructor
to the leaf constructor type, passes `linux-x64` through both target types and
checks the retention constant against both the literal `20` and its leaf type.
Adding the six forbidden imports produced exactly three TS2307 diagnostics
for the paths and three TS2305 diagnostics for the names in every project.
These checks cover type resolution. They do not execute the bundles.
