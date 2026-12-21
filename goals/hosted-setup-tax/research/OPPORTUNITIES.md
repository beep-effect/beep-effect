# Hosted setup tax opportunities

## 2026-12-21 — reporting schema imports widen the pre-toolchain binary

While preparing PERIH-05, adding the existing task-outcome and gate projection
commands to the CI bootstrap made `bun build --compile` fail with
`Could not resolve: "@vitejs/devtools/config"`. `CiTaskOutcomes.ts` reads
`Route.schemas.ts`, whose lane-name schema import reached the full
`CiLane.ts` dispatcher and its tool dependencies. Moving only the lane-name
schema into a shared leaf removed that dependency; the binary compiled with
776 modules. A closure test that requires report schemas to stay independent
of the full dispatcher would catch this coupling before a future bootstrap
command exposes it.
