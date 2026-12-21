# Execution receipts

- 2026-12-21. Review of #3799 caught an unconditional parent-directory open and sync after
  publication. Windows desktop runtimes reject that operation, so even successful graph
  replacements could report failure. A filesystem fixture that rejects directory handles
  while exercising normal saves, proposals and repairs would have caught this before review.
- The static audit found two over-complex test paths after adding Windows coverage.
  Routing unrelated renames directly to the filesystem and sharing the expected success
  rule keeps the two fault matrices consistent. Running the static audit alongside the
  filesystem tests catches this independently of measured coverage.

- 2026-12-21. Independent review of `d079d5ccbe` found three persistence-contract gaps:
  parent-directory sync fails after graph rename, replacing a lone pointer loses historical
  commitment, and an unlocked reread can observe another writer. The follow-up adds explicit
  uncertain publication with prior bytes, a rooted predecessor chain, and snapshot responses.
  Faults after rename, fresh-process history recovery amid abandoned attempts and independent
  service interleaving belong in the original acceptance contract.
- 2026-12-21. The new before-image workflow passed runtime fixtures whose contexts exposed
  storage, while package verification caught `missingEffectContext: OntologyFileStore` in
  the service's captured-provider helper. Supplying the captured port explicitly fixes the
  real service boundary. A scoped cleanup fault also initially bypassed the wrapped removal
  because the native scoped helper captured its own filesystem; owning acquisition/release
  in the fixture makes that injection exercise the actual finalizer boundary.
- 2026-12-21. Package verification caught a predicate passed to Effect v4 `catchFilter`,
  which requires a Result-returning Filter. Reading the installed API and using `catchIf`
  preserves the typed platform error. The regression now proves an unreadable existing file
  is never treated as absent by a legacy write. The successful use-case package proof is
  preserved separately from an exit-130 batch whose desktop proof was interrupted. The scope
  journal attributes that interruption to the kernel OOM killer at the worker's 6 GiB memory
  cap and 256 MiB swap cap. Recording the per-package partial results and checking survivors
  prevents repeating the same oversized desktop audit or discarding the green use-case proof.
- 2026-12-21. Starting from a checkout that predated #2853 caused modify/delete conflicts
  with retired graph wiring. Comparing against the current remote base before applying
  local edits keeps unrelated wiring out of a feature change.
- 2026-12-21. `yeet open` starts a readiness monitor along with publication. Separating
  final-check verification from publication lets one owner handle the review window and
  prevents multiple monitors from following the same branch.
- 2026-12-21: Full package verification passed, but worker final-check's scoped Effect/Vitest
  lint found manual context provision and inner-scope lifetime review in the new integration
  fixture. Moving it under a framework-owned `it.layer` removed the findings; the unit layer
  also gained an explicit hook timeout. Running scoped Effect/Vitest lint before the first
  implementation commit would have caught these lifecycle requirements earlier.
- 2026-12-21: Two independent MCP clients in one shared transport fixture failed on the
  second initialize with "initialize must not include an MCP-Session-Id header". The session
  lives on the transport. Give each independent client a fresh layer and approve only the
  mutation it uses.
- 2026-12-21. The worker check accepted a release note for five private packages, and
  Repo Sanity on #3780 rejected it. `quality changeset-status` and `quality changeset-graph`
  cover different rules. Check the package graph before publishing any release note.
- On December 21 the hosted Lint Policy job on #3780 reported a single failing
  task. Its gate artifact identified `SFV4-arbitrary-tests` in the Session
  suite. The third codec assertion crossed the property coverage threshold.
  Surface the changed-file schema check on the worker and link the failing
  task to its artifact in the job summary.
- 2026-12-21: CodeRabbit's #3780 review and the filesystem write path exposed two audit
  gaps after the link work merged: the graph was published before its evidence, and a
  repeated semantic fingerprint reused old evidence paths. Fault injection at the actual
  file-store boundary and an A→B→A→B test would have caught both before publication.
- 2026-12-21: Hosted coverage job 156808727954 on #3780 reported regressions in ontology
  handlers and use-case provenance. Cross-package integration execution did not supply the
  owning package's coverage. Add package-owned approval, provenance and orchestration tests;
  keep the coverage floors unchanged.
- 2026-12-21: The bounded four-package proof waited behind shared host work, then ended with
  exit 130 before all reports returned. Its first use-case build found a strict layer-lifetime
  diagnostic. UUID generation now captures a service from layer composition rather than
  providing a layer inside the mutation effect. Record interrupted proof separately from
  passing focused tests; never treat partial reports as an exact-head proof.
- 2026-12-21. A later combined package verification reached the desktop audit and the
  kernel ended that job at the 6 GiB memory limit. Separate server and use-case checks
  passed, as did the desktop quick check and 15 focused desktop tests. Report the
  per-package exit status and peak memory so an interrupted audit stays distinguishable
  from a failing assertion.
- 2026-12-21. Review of #3799 found that saving an opened document could remove the
  evidence pointer. Both physical-store regression cases failed before the fix. Include
  ordinary document saves when testing recovery after governed writes.
- 2026-12-21. The desktop save review found that creating a new document takes the
  hard-link path. Only replacement writes tracked a lost acknowledgement. Exercise
  successful creation, a competing creator and failures after linking against the
  physical adapter whenever the publication protocol changes.
- 2026-12-21. A scoped Fallow audit found an unlisted schema dependency and excessive
  branching in the file-link fixture. Derive the cases from the existing Effect test
  dependency and separate graph creation faults from evidence-file faults. Run the
  scoped audit alongside coverage to catch test-only dependency changes.
- 2026-12-21. The server check reported TS377171 on four assertions that yielded
  effects inline. Read the journal and filesystem values before asserting on them
  so a failed read and a failed assertion remain distinguishable.
- 2026-12-21. The deprecated API check found no TypeScript project for the
  recovery subprocess in `test/fixtures/recover-evidence.ts`. Give that file a
  local project extending the server test configuration. Keep the vendored
  ontology fixtures outside its scope.
- 2026-12-21. The affected lint run caught two generator callbacks and one test
  policy finding after package verification passed. Check the affected lint tasks
  and the scoped Effect Vitest report before publishing the combined changes.
