---
title: Docket intake outlasts every outage and stops only on a refused key, a wrong setting or an unreadable store
date: 2026-12-25
reversal: Count failed cycles in pollOnSchedule and end the loop at a limit from the environment, and drop the retry around runWith in docketLoop.
governs:
  - src/docket/Cycle.ts#pollOnSchedule
  - src/docket/Loop.ts#docketLoop
enforcedBy: []
---

A failed cycle, a model that does not answer and a mailbox that is down while the pipeline is built are recorded in the status file and tried again after the interval, for as long as it takes.
A held state directory only waits: the status file belongs to the process that holds the lock, so the waiting one writes nothing to it.
The model is asked before the first cycle and after every cycle that was not good, so a dead key stops the loop before it reads a message.
Reason: a loop that stopped stays off until someone starts the service again, so a short outage would switch the deadline calendar off without anyone noticing.
Rejected: stopping after a number of failed cycles in a row, because the check already keeps a dead key from writing entries.
