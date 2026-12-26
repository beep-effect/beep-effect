# CI classifier admission

The pinned corpus covers 8,321 heads and has 42 disagreement groups. Packet inputs live in
their owning packages. The citation engine and its integration shards are gone, so the 27
sharded law-practice groups are one `law-practice` group.

Corpus admission SHA-256: `dd6357fb5b48bc80f1cb9286cf76a53af6a8fe36cda1cf86e7e2421bc6b48b07`

## Documentation-only heads

`heavy` in the `docgen` and `lint-policy` groups is what the heavy caller does with the head: a
documentation-only head runs no heavy lane. The comparison used to read the lane skips alone, so
it counted 1,121 of the 1,176 documentation-only heads as heavy runs that hosted CI never made.
The lanes that run on each head are unchanged. On 44 of them the Lint Policy scope is full while
the lane is skipped.

## Turbo inputs

The ontology loader and CLI now read package fixtures covered by default inputs. The runner
retirement check has no remaining consumer.
The root policy and Fallow tasks no longer load the archived codemod plugin. These changes
leave cache flags, qualification scope, profile and epoch unchanged.
