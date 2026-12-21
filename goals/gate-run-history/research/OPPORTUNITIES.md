# Friction receipts: gate-run-history

Recorded while building the first pull request (2026-11-20 to 2026-11-22).

1. **Local coverage under Bun hides files the hosted coverage job measures under Node.** Doing:
   publishing #3446 with the CLI's history files at "100% under Bun". Evidence: hosted Coverage
   Regression on `b5b08499093` was red on five new CLI files, because their suites were skipped
   outside Bun. Prevention: the new-file coverage command names the hosted runtime and provider
   (Node and V8) and refuses another one.
2. **Coverage floors set from one random-seed sample turn `main` red later.** Doing: attributing
   #3446's second coverage red. Evidence: `@beep/xlsx` `workbookPart.ts` fell below its floor on
   `main` itself (episode started at `ebe2b3799b0`), and repeated local and hosted runs showed more files
   whose uncovered lines change with the seed (#3447, #3452). Prevention: coverage runs draw
   property tests from a fixed seed.
3. **A local coverage figure does not say which provider made it.** Doing: reporting the sweep
   behind #3452. Evidence: the runs forced Istanbul, and one file read 82.5% of branches against
   a 97.5% floor the hosted V8 run meets exactly. Prevention: the coverage report prints provider
   and runtime beside the figures.
4. **Gates outside `package-verify` fail only in `final-check`.** Doing: handing back green
   packages. Evidence: cache-policy drift on one new workspace edge, dead exports, an inventory
   row, a fixture without a tsconfig owner and a deprecated `exec` took four `final-check` runs.
   Prevention: `package-verify` lists the repository gates it does not run.
5. **A model limit stopped the owning session for an hour with review threads open.** Doing:
   waiting on #3446. Evidence: every run failed from about 02:40Z to 03:49Z on 2026-11-22, and the
   messages sent meanwhile were answered by nobody. Prevention: a failed run raises the thread to
   the orchestrator at once.
6. **Assigned lane predates the goal and cannot start the CLI.** Doing: starting P4 on the
   assigned implementation lane. Evidence: the packet directory was absent and `beep session
   open` failed with `Cannot find module '@beep/utils'`. Prevention: prepare implementation
   lanes from the admitted baseline. Preserved unrelated wiring in a named stash and
   fast-forwarded the lane to current `origin/main`; the CLI then started successfully.
7. **Existing graph omits current baseline consumers.** Doing: locating P4 integration with
   the orchestrator's existing Graft graph and `--no-refresh`. Evidence: `HostedBaseline`
   had no hits; the next query reported unreadable indexed CLI files. Prevention: stamp
   graph coverage alongside task admission. Verified the named live files in the assigned
   lane without refreshing or editing the shared graph.
8. **Port-review source pin is unavailable in the configured reference.** Doing: P5's
   named-source review. Evidence: `git cat-file -t 1cf1ab94` fails; the available revision
   lacks the named persist-transaction and retention migration files, and the cited
   reader span now discusses coverage. Prevention: retain the packet's exact source
   revision and a source receipt when the port ships. Recorded the available revision
   separately and left P5 open rather than substituting another source.
9. **The consumer rejected artifact names hosted main actually uploads.** Doing: reading
   grouped unit-test artifacts from main run 49689884252. Evidence: suffixes such as
   `test-unit-shard-repo-cli-1+repo-cli-6` contain `+`, while FeedJobKey admitted only
   letters, digits, dots, underscores and hyphens. Prevention: validate the consumer's
   job domain against the workflow's emitted names. Added `+` to that existing domain
   and a regression test; the real consumer then downloaded the grouped artifact.
10. **Concurrent package-wide verification exhausted the shared host.** Doing: package
    verification beside sibling lanes. Evidence: two T3 server restarts cancelled
    checks; the orchestrator attributed the episodes to repo-cli package-wide docgen
    and supplied a shared memory-bounded wrapper. Prevention: proof admission includes
    every package-wide process. Resumed serial proofs through that wrapper; the
    orchestrator explicitly assigned CLI lint/check plus focused tests locally and
    full CLI docgen to hosted verification.
11. **A snapshot may omit the failing item.** The new tests reproduced a
    missing notice and a later import replacing nearer coordinates for the
    same run. Exercise mixed evidence and both import orders against memory
    and SQLite before treating a stored snapshot as sufficient.
12. **The entry point needs a real test path.** The first hosted comparison
    found 15 uncovered lines in `GateBaseline.ts` and missed its command
    callback. The new tests run the command against scripted processes,
    fixture paths and an in-memory store. This also catches invalid inputs
    and bounded lookup failures without contacting a hosted service.
13. **Local package proof left two repository checks uncovered.** The hosted
    lint and sanity jobs exposed inline schema compilation and a stale
    generated shard. Reuse the compiled schema, regenerate just the changed
    catalog, and check the touched TypeScript files with the root rules.
