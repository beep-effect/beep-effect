# Friction receipts

## A partial install left local builds on stock tsrs

Slice 16's initial install was interrupted while replacing a Git hook. The local build still ran,
but `tsrs --version` reported the stock compiler. Hosted builds caught `strictEffectProvide`
and `effectFnOpportunity` that the stock compiler had missed.

`bun run prepare` restored the pinned Effect compiler. After an interrupted install, check for
`+effect-tsgo` in the compiler version before accepting a local package build as evidence for
the hosted type gate.

[Hosted strict Effect diagnostic](https://github.com/beep-effect/beep-effect/actions/runs/46314836527/job/141511346249)

## SCHE-02 slice 13a: format the final edits before package proof

The scoped scheduler fixtures passed on both runtimes, but
`bun run beep quality package-verify @beep/repo-cli --quick` rejected the final
optional CPU-pool field with `Formatter would have printed the following content`.
The package lint scanned 1,989 files in about 40 seconds for that one formatting
mismatch. The field was formatted with the existing Biome command and the normal
package proof was rerun. A focused formatter pass over every owned source path
after the last edit would have prevented the failed proof. No baseline, exception
or gate changed.

The commit also stopped with `Author identity unknown` because the worker account
had no Git identity. A command-scoped identity matching the public author already
on `origin/main` avoids changing machine settings. Provisioning the worker account's
Git identity as described by the existing agent-pools runbook would prevent this
stop; it does not require a repository policy exception.
