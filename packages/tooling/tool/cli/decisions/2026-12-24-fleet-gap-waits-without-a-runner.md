---
title: The fleet missed-event check waits between its two runner reads without holding a runner
date: 2026-12-24
reversal: Delete the first-read and gap jobs and FLEET_FIRST_READ from .github/workflows/fleet-missed-event-check.yml; the command without a saved read takes both reads 300 seconds apart in one job. The fleet-watch-gap environment can then leave packages/tooling/infra/github/src/Production.ts.
governs:
  - src/commands/Ci/FleetMissedEvent.command.ts#settleFirstRead
  - src/commands/Ci/FleetMissedEvent.ts#fleetFirstReadDecision
enforcedBy: []
---

The check held a hosted runner for 300 seconds of sleep out of about 6:25. Benjamin ruled on 2026-12-24 that it becomes two short jobs around the gap and keeps the full 300 seconds.

One job takes the first read and saves it. A gap job names the `fleet-watch-gap` environment, whose 5-minute wait timer GitHub runs before it assigns a runner. The check job then loads the first read and takes the second.

The timer is only the cheap way to wait. The check job measures the time since the first read ended and sleeps whatever is missing of 300 seconds, so a missing timer, a new environment without protection or a failed gap job costs runner time and never shortens the gap. A saved read that is missing, does not decode, ends in the future or is older than 15 minutes is discarded, and the check takes both reads itself.

The eight-minute guard and the 30-minute cadence count from the start of a run's check. For a run that reused the first read that is the start of its first-read job, because the check job starts more than five minutes later: counting from there would delay the next check by that much. Only the command knows whether it reused the read, so the check job records it as a step, which GitHub's jobs API shows to later runs.

The saved read holds only the runners of the watched pools. GitHub prints a step's environment in the public log, and the check judges no other runner.

Rejected: a shorter gap, because a runner idle in two reads close together may simply not have picked its job up yet. Also rejected: relying on the timer alone, because GitHub creates a missing environment without any protection.
