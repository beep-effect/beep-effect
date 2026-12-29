---
name: grill-with-docs
description: Repo-native grilling session for beep-effect2 architecture work. Use when stress-testing a plan against the binding architecture standard, glossary, decision log, shared-kernel promotion records, and package topology before updating docs or implementation.
---

# Settle a design against the repository

Read [architecture](../../../docs/architecture.md), the
[standards](../../../docs/standards/README.md) and the relevant package
README and decisions. Use the [practice glossary](../../../docs/standards/glossary.md)
for shared terms. Follow the root agent guide for asking Benjamin.

## Establish the facts

Trace a representative request from caller through port to adapter. Inspect
manifests, exports, stored formats and tests. Distinguish the current law
packages from the planned rewrite. Identify which behavior must remain
compatible and what proves it. Resolve questions from evidence first.

## One decision at a time

1. State the highest-impact open decision, the constraint and a concrete
   consequence. Compare options against the same criteria.
2. Use the structured ask tool with two to four choices, recommended option
   first and a reason. Keep one question pending. Wait for an explicit
   answer. Silence and defaults confer no approval.
3. Record the answer immediately, with its reason and reversal. Revisit
   dependent assumptions before asking the next question.
4. Continue until the plan specifies ownership, error behavior, data
   compatibility, verification and rollback. Do independent work while
   awaiting an answer. Never decide a product or architecture question
   on the operator's behalf.

## Where the answer goes

- Put architecture rules and reasons together in the architecture page.
- Put a shared practice term in the glossary and local terms in the package README.
- Record a [package decision](ADR-FORMAT.md) only when it meets the admission test.
- Record goal-specific choices under that goal's decisions directory.

Finish with agreed decisions, evidence and any unresolved dependency.
