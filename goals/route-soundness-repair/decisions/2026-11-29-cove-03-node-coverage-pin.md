---
title: "Slice 8 binds coverage to Node 22.23.4"
date: 2026-11-29
kind: checkpoint
lane: "t3/cove-03-node-coverage-pin"
reversal: "Revert the pin, guards, bootstrap provisioning and their tests together."
---

Root coverage and baseline writes check the Node executable on PATH before touching existing coverage output. The hosted producer accepts the same exact Node version for V8 invocations, and Bun invocations keep their canonical runtime and argv. The drift test reads all three check.yml coverage jobs and the overflow producer. Cloud bootstrap installs the coverage Node beside the default toolchain. The live CI binary closure excludes every changed file, so the slice requires no binary pin follow-up. Hosted A/B parity on @beep/acp plus two to four V8 packages remains the admission gate under the shared-host restriction.
