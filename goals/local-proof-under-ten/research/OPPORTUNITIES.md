# Friction receipts

## A partial install left local builds on stock tsrs

Slice 16's initial install was interrupted while replacing a Git hook. The local build still ran,
but `tsrs --version` reported the stock compiler. Hosted builds caught `strictEffectProvide`
and `effectFnOpportunity` that the stock compiler had missed.

`bun run prepare` restored the pinned Effect compiler. After an interrupted install, check for
`+effect-tsgo` in the compiler version before accepting a local package build as evidence for
the hosted type gate.

[Hosted strict Effect diagnostic](https://github.com/beep-effect/beep-effect/actions/runs/46314836527/job/141511346249)
