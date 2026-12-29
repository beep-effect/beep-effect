---
title: "R10 amended: the Junie poller accepts a rotated refresh token"
date: 2026-12-09
lane: "fix/accounts-junie-rotated-refresh"
reversal: "Restore the rotation abort in junieRefreshOutcome and the switch_audience branch of AccountsUsage.service.ts"
---

Operator ruling 2026-12-09 (Benjamin chose the poller fix). R10 and R9 aborted a Junie poll when a JetBrains OAuth grant answered with a changed refresh_token, on the premise that JetBrains does not rotate on this route. JetBrains now returns a rotated refresh_token, so `beep accounts` reported JetBrains AI as needs-login while Junie itself was signed in.

Evidence (2026-12-09): the `junie-cli` Secret Service item was last modified 2026-09-25 and its access token expired that day, yet `junie` 26.12.1 started "Logged in" with licence AIP from those saved credentials. Junie refreshes from the stored token, discards the replacement and never writes back, so the stored refresh token stays valid after a rotation. The abort ran after the grant had already been spent, so it protected nothing.

The poller now does what Junie does: it uses the returned access token (and ID token) in memory, never uses or keeps the rotated refresh token, and writes nothing. Both grants (`refresh_token` and `switch_audience`) follow this rule. HTTP 400/401 from a grant stays NeedsLogin. Verified live: JetBrains AI Pro answered Ok with its cycle credits and reset date.
