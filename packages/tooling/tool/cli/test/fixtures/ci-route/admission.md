# CI classifier admission

The pinned corpus covers 8,321 heads and has 37 disagreement groups. Packet inputs live in
their owning packages. The citation engine and its integration shards are gone, so the 27
sharded law-practice groups are one `law-practice` group.

Corpus admission SHA-256: `140d950b68dc489ed584f662b676bd339190f5eca066c8a1f1596ed5897c9171`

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
