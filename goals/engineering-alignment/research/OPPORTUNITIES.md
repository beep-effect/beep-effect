# Opportunities

## 2026-12-31 · Test the practice service at the process boundary

With all three loops off, `bun --no-env-file run apps/practice-service/src/bin.ts serve`
exited 2 but printed the refusal to standard output on both `01622643236`
and `577e2e7f845`. The runtime reported the failure after the command's
logger scope ended. Capture both streams alongside the exit code so a
diagnostic cannot enter a consumer's JSON input unnoticed.

## 2026-12-31 · Check the rehearsal target before testing queue withdrawal

The saved lab rules require `queue-lab-gate`. The withdrawal workflow
filtered both its event and its live base to `main`, so a lab hold could
never exercise it. Check both filters against the exact rehearsal branch
and reject a pull request retargeted between the event and the live read.
The opening and admission commands also restrict the base to `main`.
Keep the unrelated lab history separate and test the admission route
before submitting a synthetic change.

## 2026-12-29 · Workspace fixtures without process-wide changes

The first boundary fixture passed alone. Package verification then failed in
`vitest-isolation-census.test.ts` because `withTempWorkingDirectory` changes
the process working directory. The renderer accepts an explicit root, so the
fixture now uses a scoped temporary directory and absolute file paths. Both
suites passed together. Show this pattern alongside the working-directory
helper so new tests reserve process isolation for commands that need it.

## 2026-12-30 · Resolve re-exports after stripping declarations

Comparing CLI declaration files with and without `--stripInternal` showed
that the root and Runners barrels named seven missing exports. Check each
entry point with the TypeScript resolver after emission. A file comparison
alone misses a broken reference that exists on both sides.
## 2026-12-30 · Numeric prefixes in doctest observations

Running `docgen doctest mark --filter=@beep/cli-kit --include=src/Fmt.ts`
failed upstream transform validation. The parser recovered a number from
`2 tests` and `1m 3s`, and the planner emitted the whole phrase as code.
Require a single complete expression without syntax errors before rewriting
and quote expected display strings in executable examples.

## 2026-12-30 · Internal examples missing from the CLI type check

Removing the internal path exclusions locally and running
`bun run beep docgen doctest types --filter=@beep/repo-cli` exposed 171 faults
in 2,051 examples. Of those, 125 were missing module diagnostics. For example,
the SummaryTable example imports a private command through a package subpath.
Use relative imports for private siblings and check those examples in the same
compiler pass so export changes cannot silently invalidate them.

## 2026-12-29 · `S.is` on a transformation tests the decoded side

The Alchemy check used `S.is(RegistryAddress)` to recognise build addresses
in `bun.lock`. `RegistryAddress` decodes a string to a struct, so the guard
tested the struct side and reported every valid address as "not a build
address". Only the fixture tests caught it, because the type check passes.
Decoding with `S.decodeUnknownOption` fixed it. A lint hint on `S.is` applied
to a schema whose encoded and decoded types differ would have caught it.

## 2026-12-30 · Private test imports reopened by one alias

A synthetic `@beep/example/*` path resolved a future internal module in the
shared Vitest converter. The shared config probe in
`quality-host-budget.test.ts` failed with "Missing expected exception".
Reject patterns in both keys and targets when converting paths, and keep
a positive fixture with literal punctuation next to the denials.

## 2026-12-29 · Bun keeps a stale hash for a local archive

A probe rebuilt a `file:` override's archive under the same path. Both
`bun install` and `bun install --frozen-lockfile` reported no changes and
kept the old `sha512` in `bun.lock`. A vendored archive changed in place
would install unnoticed. The vendor repin now writes each hash and the check
compares it. Any other `file:` archive in the repository has the same gap.

## 2026-12-29 · `holds lint` and `decisions check` skip untracked decision files

After the Alchemy repin, `bun run lint:holds` reported all 22 new overrides
as undecided although their decision file existed. Both checks read only
tracked files, so a new decision counts after `git add` and not before. The
message "has no decision file" sent the search the wrong way. The message
could say that untracked files are not read.

## 2026-12-29 · A repin changes behaviour that fakes pinned as writes

At upstream `a9196b9` the GitHub ruleset provider compares the live ruleset
before it writes. Two `@beep/infra-github` tests expected a ruleset `PUT` on
every deploy, so they failed although no guard changed. The type check
passed; only the consumer test suites found it. A repin is qualified by the
consumers' tests, not by their type checks alone.

## 2026-12-29 · Missing declarations in a reused checkout

Running the lint rules package build after switching branches reported TS6305
for identity declarations and secondary type errors. Building prerequisites
with `bunx turbo run build --filter='@beep/lint-rules^...'` restored the
declarations. Include this step in the focused rule test recipe so a missing
build output is distinguishable from a rule regression.

## 2026-12-29 · Coverage after consolidating components

On #4070 the coverage check reported zero lines for the retired button.tsx
even though the replacement covered all four metrics fully. Include a scoped
coverage comparison against the base in the rename checklist. Regenerate the
affected package with `bun run coverage -- --filter=@beep/ui --write-baseline`
and review the generated diff for unrelated changes before staging it.

## 2026-12-30 · Test paths and executable examples

On #4245 CLI Kit's unit tests passed, but `bun run beep:doctest` failed
seven examples with errors such as `Cannot find package '@/Fmt'`.
The tests use private package paths while the examples use a local source
prefix. Exercise both config modes when changing a package's aliases.

## 2026-12-30 · Internal example coverage

The Corpus Restore doctest still counted 25 examples after 42 internal
examples were added. The DoctestTypes file filter skips internal modules
even when the package barrel exports their schemas. Compiling the examples
next to their modules caught use of the global console. Include opted-in
internal trees in type checks and report a count by tree.

## 2026-12-29 · Missing compiler diagnostics

On #4076 the check and build reports showed zero units and one error.
Running `bun run beep:check` in the lint rules package exposed three TS2345
diagnostics. Include the failed task name and its first compiler diagnostic
in the gate summary when the report parser collects no units.

## Tooling identity headers escaped documentation checks

Oxlint reported "No files found to lint" for the AI Sync identity module.
Running the same documentation configuration with `--no-ignore` exposed
`tsdoc-characters-after-block-tag` on its package name. Include tooling
identity modules when checking documentation so new composers get the
same syntax checks as application identities.

## Generated Alchemy checksums

The pre-commit spelling check read part of the Domain archive digest as
a word. Preserve the digest verbatim. Match the generated archive cell
and its 16 hexadecimal digits together so the same text in prose still
gets checked.

## 2026-12-29 · A lock receipt can hide an unfinished projection

A cold Review read after a judgment and a terminal lock returned an open
item and an empty latest index. The log already contained both facts.
The projection subscribes only to judgments. Waiting for the lock did
not establish that it had processed the previous judgment. The host now
waits on the last judgment in each batch. Keep the single-stream cold
rebuild case in the journal tests. A prior query can mask the race.

## 2026-12-29 · Five choices exceed the default symbolic list range

The Question proof tried lengths two through four when the option array
allowed two through five. Splitting the same range into two through four
and exactly five lets the verifier check both branches. Keep the concrete
search alongside the proof. Generated uppercase choice IDs fail the real
lowercase schema and the solver cannot construct every calendar day.
A passing symbolic result alone does not verify executable examples.

## 2026-12-29 · Check runtime obligations when adding a workspace

On #4116, the CLI coverage test found that the new Matters contract ran
under both Bun and Node but was missing from `test/fixtures/runtime-obligations.json`.
This stopped the coverage job before it compared results. Have
`beep create-package` prompt for a review of runtime obligations and run
the focused assertion against the generated workspace before publishing.

## 2026-12-29 · Check the consuming authority when moving a query

The focused access tests passed, but package verification for the practice
server reported TS2322 on both reads. Alchemy's in-process client adds
RpcClientError to the query even when its handler cannot fail. Check the
consumer's error channel alongside the domain package before moving a port.

## 2026-12-29 · Include catalog attribution in path parser checks

The focused parser tests passed while the server audit failed at
`PracticeKg.families.test.ts`. Ignoring a filename citation changed an
unresolved client to the folder client. Run the folded-row attribution
fixtures alongside the parser tests whenever changing evidence precedence.

## 2026-12-29 · Check shared module state under coverage

On #4117 the isolated RPC test passed while the law-practice shard failed
at `Exit.hasDies`. Running both authority tests with coverage and one worker
reproduced the failure. Exercise module replacements after another test
has loaded the consumer and restore each replacement when its test ends.

## 2026-12-29 · Exercise missing assertion lists under coverage

On #4128 the focused tests passed and package verification succeeded, but
Repo Sanity rejected three string concatenations and Coverage Regression
found one uncovered branch in `CoverageArtifacts.ts`. Run Oxlint on both
changed files and the artifact tests with Istanbul coverage. Include a
passing suite with no assertion list alongside the missing individual checks.

## 2026-12-30 · Run deep model checks sequentially within each file

With concurrent Vitest tests, the four-command Question enumeration took
14.5 seconds and the neighboring proof was skipped. The JSON report showed
zero failed tests but two failed suites. Run the nightly profile with
`--sequence.concurrent=false --hookTimeout=120000` and check the suite result
and expected assertions. All 36 Review tests then passed, including the proof.

## 2026-12-30 · Check replay validation complexity before publishing

The focused tests and package audit passed while `bun run fallow:health:check`
reported cyclomatic complexity 12 in `failedLockReplay`. Checking the isolated
report counts and file cardinality together with a schema keeps the validation
explicit. Running the affected health check alongside the focused tests would
have caught this before the local commit.

## 2026-12-30 · Check transitive declaration references

Technical Drawing emitted an empty LabelOutline declaration with internal
stripping while its public sheet declarations still imported LabelFace.
Comparing only public files missed the broken reference. Include an external
consumer check of the transitive types when changing package visibility.

## Package tests need their own aliases

Removing the Commands wildcard exposed three suites that relied on the
root alias. The test project type-checked, but Vitest reported that
`./internal/capture` was not exported. Check both a separate workspace
consumer and the owning Vitest project after changing export maps.

## 2026-12-30 · Verify test aliases with Fallow

On #4149, TypeScript and Vitest accepted the GitHub Actions test paths, but
Fallow reported three unresolved imports. Naming runner and runnerFile
explicitly in the test project cleared the dead-code check. Run that check
when replacing a package wildcard with private test aliases.

## 2026-12-30 · Exercise private imports in executable examples

The Git package audit passed on #4149, but the hosted doctest job could
not resolve classification or execution in three examples. After closing
export paths, run the package's executable doctests as well as example
type checks. Keep the aliases in the package Vitest config.

## 2026-12-30 · Include runner policy when testing a new workflow

The Review repair workflow passed actionlint and its synthetic Git tests.
The full repo-cli package audit caught three jobs over the seven-minute
limit and three unregistered hosted contexts. Run `ci-job-budget.test.ts`
and `ci-runner-security.test.ts` alongside the workflow test when adding
jobs. Pin the permissions and checkout settings in the workflow test.

## 2026-12-30 · Exercise documentation imports separately from test aliases

CLI Kit tests resolved the seven helper imports, but the example compiler
reported TS2307 on all seven. Its package-local source alias resolves those
examples without extending the published export map. Check both compilers
when closing an export path.

## 2026-12-30 · Check generated route types without blanket disables

Removing the default TanStack header exposed TS6196 for the generated
`createStart` import in `bun run beep:check` and a generated `as any` in
Oxlint. Exercise regeneration, type checking and lint together when changing
router versions. A build alone succeeded with the unused import.

## Runtime calls hidden in pipelines

A search for runner references found five pipeline steps in domain and CI
runner tests that passed the direct-call lint rule. Include both standalone
and fluent pipelines in the rule fixtures, with a runner as inert input to
guard against reporting every reference.

## Local partition previews

Running `beep ci lane test-unit --plan-partitions --affected` locally required
a workflow run and attempt. Integration planning failed at `GITHUB_OUTPUT`.
Separate owner selection from artifact identity and exercise a console preview
with both workflow inputs absent. Keep the hosted output mandatory.

## Affected checks on a moving base

The integration planner and worker in `check.yml` both used a remote branch
name. A fresh checkout between jobs could give the same name two different
commits. The same argument appeared in lint, property and heavy jobs. Use
the event base for affected lanes and compare the selected owners before and
after moving the remote ref in the Git fixture.

## Missing evidence in edit timing

The original `edit-feedback.bench.sh` checked an existing file and accepted
empty post-write output. A hook that skipped lint could appear fast. Require
a diagnostic tied to bytes written during each timed sample. A silent hook
now fails the first sample.

## Working directory in edit events

Running `edit-feedback.test.sh` from a nested fixture exposed a wrong-file
lookup when the event omitted its working directory. Test both the caller
directory and an explicit event directory before accepting relative paths.

## Changes during response preparation

The response fixture in `edit-feedback.test.sh` changed the target while
serializing a formatted Write. The hook still returned replacement bytes.
Test that phase and lint report parsing before treating a revision as current.

## Redirected writes

The symlink fixture in `edit-feedback.test.sh` checked for the word
`redirected`. A skipped check passed even when it left a Write pending.
Assert the actual denial, absence of replacement input and unchanged target
for both leaf and directory links. Check the post-edit report separately.

## Shared names during edit feedback

The original hook accepted a hard link in `edit-feedback.test.sh`. A canonical
path alone cannot establish exclusive ownership of the bytes. Check the link
count before and after formatting and include both cases in the race fixtures.
Run the scope benchmark with the user runtime directory set when the shell
has no session bus address.

## Misattributed edit diagnostics

The edit fixture accepted a one-file report naming another path and rendered
missing coordinates as `null`. The wrong-file fixture failed before the fix.
Validate a single report against the requested path and positive locations
before summarizing any findings. Tell the reader when the summary omits rows.

## Nightly report diagnostics

Removing the Docket suite, changing its proof to inconclusive and lowering
its search depth all made `bun run beep quality nightly-models` print only
`Nightly model verification failed.` Preserve the verifier's explanation
so a missing report can be distinguished from a failed evidence check.

## 2026-12-30 · Check private test imports with Fallow

In #4196, tests and type checks passed with aliases in the test configuration
and Vitest. Fallow still reported 24 findings. The package TypeScript alias
cleared 14, including every unresolved import. Making the remaining unused
exports local cleared ten more. Run the scoped check when changing export
maps with private test imports, for example
`bunx fallow dead-code --workspace @beep/repo-workspaces`.

## Practice Service test collection across runtimes

On #4197, Bun ran the service claim test but the Node unit shard reported
`Received protocol 'bun:'` before collecting the suite. Share the rollback
fixture that selects the SQLite driver at runtime and run the service suite
under both runtimes when changing its imports.

## Checking a seal with a read-only SQLite connection

The Review host journal test returned `attempt to write a readonly database`
when a writable client set `PRAGMA query_only` before inspection. Both drivers
start writable transactions with `BEGIN IMMEDIATE`. Open the file again with
`readonly: true` to test inspection in a deferred transaction and prove the
seal survives a new connection.

### Documentation checks across migrations

Running `bun run lint:jsdoc` on the combined CLI and Turbo cache changes
reported three version tags in a newly shared helper and eleven requests
for tags the cache migration had removed. Include private modules in each
migrated package and run the declaration policy on the combined tree. A
temporary copy of the private state reader with two declaration version
tags produced both expected errors. The clean package passed afterward.

### Turbo cache integration output

Both local Worker suites passed all four tests under `bun run test:integration`
in the Turbo cache package. The Worker also logged `OTLP collector rejected
spans` with HTTP 404. Distinguish a local trace receiver failure from a cache
request failure in the test harness and check telemetry separately before
claiming that spans arrived.

### Cache state helper visibility

After closing the cache package wildcard, `bun run fallow:dead-code:json`
reported `readOnlyStateLayer` in StateReader.ts. Only the state reader
itself builds this layer. Checking the export graph with the proposed
manifest before writing the public map would reveal local helpers earlier.

### Theme coverage scope

The UI coverage text report showed only the URL helper, although the
package ran 40 tests. The shared config merges file patterns and the
text summary hides fully covered files. Check the per-file entries in
`coverage/coverage-summary.json` before changing the package include list.

### Cost controls declaration paths

While checking provider exports, the cost controls manifest pointed at
`dist/index.js` while its TypeScript root includes stack entry points and
puts declarations under `dist/src`. Resolve the publish map against emitted
declarations in a separate consumer before accepting an export change.
## Verify public paths against emitted declarations

A consumer of `@beep/infra-github/Config` reported TS2307 after a successful
package build. The old publish map expected `dist/Config.js`. TypeScript
emits `dist/src/Config.d.ts` because the stack also has root entry points.
Test the publish map with an isolated consumer of the actual declarations.
A fixture that invents the files named by the map misses this mismatch.
## Checking CLI subpaths before narrowing the source map

Removing the CLI command wildcard in a local probe produced 276 TS2307
diagnostics in package verification and 57 Fallow findings. A scan of
runtime imports alone misses documentation examples and test aliases.
Compare the doctest resolver, test project and dead-code report against
the proposed map before changing command visibility.

## Coverage can drift while package tests stay green

At `af0154a773f`, package-local `bun run coverage` passed but Chalk branch
coverage was 80.88% against 82.71%. Runtime Env function coverage was 99.43%
against 99.44% and statement coverage was 99.71% against 99.72%. Compare
the four summary percentages with the committed ledger before opening a
migration PR. Exercising grayscale hex conversion and both public call forms
of `ColorLevel.fromEnv` brought those metrics above their floors.

### Missing and escaped registry inputs

Two new command fixtures failed. The literal prefilter missed an escaped
package name and the source reader reported success when a file disappeared.
Parse sources that contain escapes and propagate directory and file errors.
Keep escaped names in a separate file so plain imports cannot mask the gap.

### Wrapped registry imports

The registry fixture missed three literal loads when parentheses or erased
assertions separated a literal from its call. Test both the callee and the
specifier with wrappers, alongside a literal type and a second argument
that must remain unreported.

## 2026-12-30 · Schema topology fixtures

Running the CLI package tests from its package directory can leave the schema
collector looking under the wrong root. Missing files yield no diagnostics, so
an empty result alone cannot establish that the real schema is canonical.
Populate the valid fixture explicitly and check the repository separately with
`bun run beep lint schema-topology`.

## Checking identity placement in slice layers

The domain naming rule rejected `LawPracticeDomainId.ts`, while
`lint identity-registry` rejected `internal/identity.ts`. A fixture with a
nested domain workspace now checks the accepted location, an alternate
filename and a foreign slug. Include a nested workspace when testing new
package layout rules.

### Service template and app identity migration

Running the create-package service fixture with the proposed app identity
rule produced `lint identity-registry: violations found`. The template wrote
`FreshSvcId.ts` while the rule recognized only `identity.ts`. Run the
generated workspace fixture alongside the lint fixtures whenever a private
identity location changes. Each branch had passed independently.

## Scoped names in generated documentation

Package verification passed while Laws reported `tsdoc-characters-after-block-tag`
in six identity headers. Service templates also put scoped names in prose.
Check rendered documentation with `lint:jsdoc` and reserve the scoped spelling
for code spans and fenced examples.

### Test kit export checks

On #4240, Laws and Repo Sanity both rejected the inline type import in
`seed.property.test.ts` even though package verification passed. Running
`bun run lint:oxlint` on the edited test reproduced the error. Include
changed tests in the package lint check to catch this before CI.

Removing wildcard exports exposed six findings in the test kits under
`bun run fallow:dead-code:json`. The schema round trip alone did not
exercise the public type companion of `MemoryFileSystemSeedEntry`.
Checking a mixed seed against the public type in the root-normalization
test distinguishes a consumer contract from an unused internal alias.

### CLI boundary checks

On #4226 both Laws and Repo Sanity reported the same unresolved enforcer
after a test title changed. Run `bun run lint:decisions` when renaming a
boundary test. Redirecting the source-only CiBinaryPin key to CiBinaryClosure
also passed all three export tests. Verify each command key against its path
before checking file existence.

Adding the source-only command assertion inside the file check on #4226
raised cognitive complexity to 10. Fallow health and audit caught this
even though the fixture passed. Keep the mapping assertion independent of
filesystem setup and run both checks on the changed test.

### Declaration lint file discovery

On the combined declaration migration, Oxlint's directory scan saw 2,811 of
2,827 tracked TypeScript and JavaScript files. A checkout-local Git exclusion
hid 16 tracked skill scripts. Compare `oxlint --debug=files` with the Git
inventory and lint explicit paths before reporting complete coverage.
### Strict Alchemy consumers after a branch switch

A frozen offline install retained patched Domain declarations after switching
to an unpatched branch. Comparing the installed Query declaration to the
archive exposed the mismatch. Reinstall the affected dependency in isolation
and compare the emitted files before relying on a negative control.

### Checking schema helpers after a move

The five Intake lookup JSON Schema documents matched even when the practice
suites failed at import with `MatterLookupResult.match is not a function`.
Annotating the union after adding tagged helpers removed the matcher.
Exercise the public helpers alongside wire comparisons when moving schemas.
The Intake lookup result test now dispatches every variant.

### Moving the last marked example between packages

On #4278, moving the scope example to Matters left law practice with no
marked example. Running `bun run beep lint package-scripts --write` reported
zero drift but retained the old `beep:doctest` implementation. The CLI's
`doctest-lane.test.ts` still classified that package as an owner and failed
discovery. Flag orphaned implementations during generation so a move can
retire the old task or give it another executable example in the same change.

PR #4279 addresses this by retiring the generated command when the last marked
example moves and reporting custom commands for review.

## 2026-12-31 · Check applied rules alongside the managed ruleset

While preparing queue admission, `beep ci ruleset --check` verified the
contexts on 10240248. The CLI reads all rules applied to the branch, while
InfraGithub compares its managed rule set with its declaration. A queue
added directly to that declaration's live counterpart would cause drift.
Compare both views before and after activation. The hosted CI runbook now
covers the separate queue rule and its reversal.

## 2026-12-31 · Prove queue withdrawal with a hosted run

The scripted withdrawal test passed while GitHub restricted the
`pull_request_target` trigger on this public repository. A parsed workflow
and a mocked mutation cannot prove event delivery or token permissions.
Require a successful job that records the removed entry, then independently
check that the same PR is open and no longer queued before rollout.

## 2026-12-31 · Exercise dequeue authorization on a held entry

[Run 52961008125](https://github.com/beep-effect/beep-effect/actions/runs/52961008125/job/163973565719)
read the queued entry for #4292 but failed at `dequeuePullRequest` with
`Resource not accessible by integration`. Manual withdrawal left the PR
open and held. Start the lab with one build slot and test the job token
against a real entry before relying on automatic withdrawal. Restore zero
build slots on exit.

## 2026-12-31 · Keep standalone Question search reproducible

Running `Question.search.test.ts` directly with `BEEP_MODEL_NIGHTLY=true`
completed all 368,928 histories but skipped the proof with
`HookTimeoutError: Hook timed out in 10000ms`. The synchronous search
occupied the worker while the proof layer was starting. The nightly
workflow already serializes tests. Give the search that ordering in the
file too so a focused replay needs no extra runner flags.
