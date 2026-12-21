# Execution receipts

- 2026-12-21: Updating the assigned stale checkout to current `origin/main` required preserving
  pre-existing Graft wiring edits in a named stash. Reapplying them produced modify/delete
  conflicts because main removed those files. The stash is retained; implementation uses main's
  wiring. Preparing T3 lanes from current origin/main would prevent this recovery work.
- 2026-12-21: The implementation brief requires Yeet open but prohibits monitors. The current
  `Yeet.command.ts` describes open as submitting a detached readiness monitor, and `Handler.ts`
  owns that tail. A supported publication flag that hands monitor ownership to the parent would
  avoid this incompatible requirement; do not patch the workflow merely to evade it.
- 2026-12-21: Full package verification passed, but worker final-check's scoped Effect/Vitest
  lint found manual context provision and inner-scope lifetime review in the new integration
  fixture. Moving it under a framework-owned `it.layer` removed the findings; the unit layer
  also gained an explicit hook timeout. Running scoped Effect/Vitest lint before the first
  implementation commit would have caught these lifecycle requirements earlier.
