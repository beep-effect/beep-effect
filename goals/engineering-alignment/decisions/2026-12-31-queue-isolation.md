---
title: Isolate queue activation from managed branch protection
date: 2026-12-31
reversal: Withdraw queued entries, disable only the separate queue rule and compare applied protections with the private baseline.
---

InfraGithub reconciles the main ruleset against its declaration. The merge
command reads the combined rules applied to the target branch. Use a
separate queue-only ruleset so rollback preserves the required checks,
review policy and bypass settings. Admit one candidate at a time so the
gate can verify one pull request against the event base and head.

On main at `1ac9e3b`, all 503 tests across the gate, runner security,
event base, PR merge, merge decision and quality task suites passed.
The three live Actions contexts each matched one Check job. A historical
queue candidate passed the gate replay. Held and stale variants failed.
An isolated rule on an unused branch name was enabled, read back,
disabled and removed. The managed ruleset's writable fields matched
the private snapshot afterward.

This rehearsal covers configuration rollback and workflow selection.
Live admission, withdrawal and landing evidence remain outstanding.
