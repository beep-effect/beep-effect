# CI classifier admission

The pinned corpus covers 8,321 heads and has 37 disagreement groups. Packet inputs live in
their owning packages. The citation engine and its integration shards are gone, so the 27
sharded law-practice groups are one `law-practice` group.

Corpus admission SHA-256: `f1f6b63e8f72609fa1a73ae7adb6b8cde41d7b17c0ae411c05066f431585c597`

## Documentation-only heads

`hosted` in the `lint-policy` group follows Laws. It runs on every code head and skips documentation-only heads.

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

The CLI and its libraries no longer depend on the package manifest parser or
the version parser. Six more historical changes therefore skip unit-a in the
dependency plan while the path selector still runs it (2167 to 2173).

Removing five workspace packages changes which historical paths map to a
workspace. The route-only counts fall by seven for law-practice and units
a, b, d, e, f, g and h. Unit c also loses the lockfile parser and its
dependency edges, so its route-only count rises by 18 overall. The corpus
and selection rules stay the same.

## Remove the last file discovery and YAML packages

Paths under the three retired packages lose their owners in the live test
plan. The route still starts the same jobs. The plan skips 22 fewer cases
in law-practice, all 14 CLI shards and unit-b, unit-e, unit-f, unit-g and
unit-h. It skips 20 fewer in unit-c and 19 fewer in unit-d. Unit-a stays
the same.

## Review evidence

The Review contract uses the shared text quote selector. The dependency plan now
selects unit-a and unit-f for six more historical heads each. The path route
already selected both jobs. The other 35 groups and the pinned inputs are unchanged.
