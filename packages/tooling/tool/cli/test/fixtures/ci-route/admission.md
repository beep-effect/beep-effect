# CI classifier admission

The pinned corpus covers 8,321 heads and has 37 disagreement groups. Packet inputs live in
their owning packages. The citation engine and its integration shards are gone, so the 27
sharded law-practice groups are one `law-practice` group.

Corpus admission SHA-256: `0bc8fe040b2a915e03214ac51f3b9aafac814c679817d21f2b08502732d2d175`

## Documentation-only heads

`heavy` in the `lint-policy` group is what the heavy caller does with the head: a
documentation-only head runs no heavy lane. The comparison used to read the lane skips alone, so
it counted 1,121 of the 1,176 documentation-only heads as heavy runs that hosted CI never made.
The lanes that run on each head are unchanged.

`AGENTS.md` and the yeet skill left the code route, because the test that read them is gone. That
moves 21 heads to the documentation-only route, 1,197 in all. The deleted `yeet-inbox.sh` hook has
no owner any more, so the old heads that changed it plan the complete tests.

## Turbo inputs

The ontology loader and CLI now read package fixtures covered by default inputs. The runner
retirement check has no remaining consumer.
The root policy and Fallow tasks no longer load the archived codemod plugin. These changes
leave cache flags, qualification scope, profile and epoch unchanged.

## Test shards

The documentation generator is gone and its tests ran in `unit-g`. The 30 heads that needed that
shard only for it now skip it.

## Deleted baselines

`standards/check-census.regression-baseline.jsonc` is gone and has no owner. The 4 heads that changed it
plan the complete tests, not only those of the CLI.

## Codegen inputs

Four more heads skip codegen in both the profile and the workflow. Their only
codegen input was `.gitattributes`, which the job no longer inspects.

## Machine commands

Deleting the parcel package removes a unit shard member and the owner of its old paths.
The CLI also drops its edges to Chalk, managed sections, MCP and observability. The historical
path sets therefore select different dependent tests. The CLI shards move from 1,427 to 1,428
disagreements each. Integration and security rows are unchanged.

## Markdown and HTML models

Historical paths under the two deleted workspaces lose their owners. The planner
runs the full unit selection for unowned changes, while the CLI drops its Markdown
dependency and the two model suites leave their shards. This changes the law-practice,
repo-cli-1 through repo-cli-14 and unit-a through unit-h rows. Only unit-h has
more disagreements, since the Markdown suite no longer selects that shard.
Coverage, integration and security rows stay the same.

## TOML package ownership

Head c4562ef4ec31 includes the former TOML date-time source. Its path no longer has a workspace
owner, so the test plan now includes the law-practice shard as the route already did. This removes
one disagreement from that shard. All other groups are unchanged.

## Retired foundation packages

Config-file belonged to unit-b and managed-section to unit-e. Removing those owners
and their dependency edges changes which historical paths select unit tests. The
eight unit partitions and law-practice move. CLI, integration and security rows stay fixed.

## Workspace discovery with Effect

Removing the glob, walker and YAML dependency edges narrows the test plan for
historical parser changes. The route still runs the same jobs. The skip count
rises by 20 in unit-e, which holds repo-workspaces and repo-tsconfig, and by
two each in unit-d, unit-g and unit-h. The other groups stay fixed.

## Remove the Markdown workspace

Old Markdown paths lose their workspace owner. Changes to the former
parser no longer reach the CLI, cli-kit or repo-utils through that dependency.
The route still starts the same jobs. The test plan skips 17 more cases per
CLI shard and in unit-g and unit-h, 15 more in unit-d, one fewer in unit-a
and four fewer in each remaining group.
