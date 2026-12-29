---
title: Docket intake outlasts every outage and stops only on a refused key, a wrong setting or an unreadable store
date: 2026-12-25
reversal: Count failed cycles in pollOnSchedule and end the loop at a limit from the environment, and drop the retry around runWith in docketLoop.
governs:
  - src/docket/Cycle.ts#pollOnSchedule
  - src/docket/Loop.ts#docketLoop
  - src/docket/Status.ts#makeDocketLoopMonitorLayer
enforcedBy:
  - "test/docket/Loop.test.ts#goes on through an outage of a day and recovers in the first cycle after it"
  - "test/docket/Loop.test.ts#waits while another process holds the state directory, leaves that process's status file alone, and then starts"
  - "test/docket/Loop.test.ts#leaves the status file of the process that holds the state directory alone when a setting is missing"
  - "test/docket/Loop.test.ts#stops on a model key rejected while it runs, and does not poll again"
  - "test/docket/Cycle.test.ts#checks the model before the first cycle and after a bad one, not after a good one"
---

A failed cycle, a model that does not answer and a mailbox that is down while the pipeline is built are recorded in the status file and tried again after the interval, for as long as it takes.
A held state directory only waits: the status file belongs to the process that holds the lock, so the waiting one writes nothing to it.
A stop is written only under that lock, so a second process that lacks a setting cannot mark the running loop as stopped.
The model is asked before the first cycle and after every cycle that was not good, so a dead key stops the loop before it reads a message.
Reason: a loop that stopped stays off until someone starts the service again, so a short outage would switch the deadline calendar off without anyone noticing.
Rejected: stopping after a number of failed cycles in a row, because the check already keeps a dead key from writing entries.
