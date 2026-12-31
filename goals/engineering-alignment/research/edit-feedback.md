# TypeScript edit feedback

On base `a1e1c112d71`, hook SHA-256
`2474438249d54581a3f5e38dbf70f680ae9379d2a8195059d90f30d826422be8`,
run `.claude/hooks/edit-feedback.test.sh` and
`.claude/hooks/edit-feedback.bench.sh` from the checkout root.

| File | Bytes | First run | Next 20 runs, p95 | Peak RSS in KiB |
| --- | ---: | ---: | ---: | ---: |
| Intake Docket.test.ts | 8954 | 0.64 s | 0.81 s | 230272 |
| CLI Quality.command.ts | 75245 | 1.02 s | 0.9 s | 289324 |

Each sample started fresh hook processes. GNU time measured the pending
Write transformation with one extra newline, JSON transfer and read-only
post-write diagnostics against the matching original file. The p95 is the
19th sorted repeat. RSS is the largest process high-water mark across the
21 samples per file. All samples ran formatting and lint. Diagnostics are
allowed, stale or incomplete results fail the benchmark.

The fixture script exercised repeat formatting, extra terminators, side-effect
import order, a competing writer during formatting, a shadow file replacing
the original with identical bytes, in-place changes, deletion, stale Write
input, symlinks, lint failures, skipped inputs, locations and repair messages.
It checked the staged tree and neighboring file remained intact.

These timings exclude editor dispatch and the editor's own write. The OS
page cache was not flushed. Live client handling of a race at the editor's
write still needs independent verification. The hook has no disk write
fallback for clients without a revision-aware editing operation.

## Isolated write and diagnostic check

On base `1865b648339`, the hook digest above was unchanged. Run
`.claude/hooks/edit-feedback.bench.sh` from the checkout with dependencies
installed. The benchmark copies the two inputs, hook and configurations into
a temporary directory. It uses the checkout's tools and lint plugin. For each
sample it restores the original copy, submits a Write with `debugger;;` on
a new first line, writes the returned bytes to that copy, and runs the
post-write hook. The first line must become `debugger` and the response must
locate `no-debugger` at line 1, column 1 of that file. A disposable copy of
the hook that exited successfully without post-write output failed sample 1.

| Original input | Bytes | First run | Next 20 runs, p95 | Peak RSS in KiB | Skipped |
| --- | ---: | ---: | ---: | ---: | ---: |
| Intake Docket.test.ts | 9019 | 0.59 s | 0.74 s | 231776 | 0 |
| CLI Quality.command.ts | 73729 | 0.69 s | 0.75 s | 232068 | 0 |

GNU time includes process startup, formatting, JSON transfer, the shell write
and diagnostics. Fixture setup and assertions are outside the timer. Each file
must stay below five seconds at the 19th sorted repeat and below 1048576 KiB
for the largest process across all 21 runs. This measures individual process
peaks, not the combined memory of concurrent processes. The first run starts
fresh processes with the existing OS cache. Editor dispatch, editor revision
checks and physical disk latency remain outside this temporary filesystem test.

## Aggregate memory on Linux

Run `.claude/hooks/edit-feedback.bench.sh --scope` from a user session with
systemd and cgroup v2 memory accounting. This starts a fresh scope for the
whole benchmark and reads its `memory.peak` after the last sample. Missing
counters, zero or malformed readings and peaks at or above 1 GiB fail the run.
Without this option the script measures individual process RSS only.

With the same base and hook, the scope peaked at **225132544 bytes** across
42 samples including setup, writes, checks and cleanup. Neither input skipped
a check. The Intake first run took 0.60 s and its repeat p95 was 0.63 s.
The CLI first run took 0.61 s and its repeat p95 was 0.64 s. Individual peak
RSS reached 232076 KiB and 257024 KiB respectively. A scope accounts for
memory charged to its processes, including cache, while RSS includes mapped
pages that can be charged elsewhere. The two counters need not rank in the
same order. This still excludes the editor process.

## Formatter exclusions

On base `1865b64`, hook SHA-256
`ea90bc205985f83bf8262ee131868c5356e7ad62db155ef226d715f944119cfd`,
the scoped run passed all 42 samples with a peak of **243363840 bytes**.
Intake took 0.79 s on the first run and 0.60 s at repeat p95 with peak RSS
of 223892 KiB on the first run and 232056 KiB overall. The CLI took 0.63 s
on the first run and 0.75 s at repeat p95 with peak RSS of 257964 KiB.
Neither input skipped a check.

The fixture checks exclusions before and after a write, including vendor
files and the identity registry. A similarly named vendor-tools directory
still receives formatting. The hook matches the current repository patterns
with Bash case globs. New glob syntax needs a matching fixture.

## Independent safety fixtures

The full Repo Sanity lane runs the sandbox suite without an editor. Node
executes the formatted module and the two imports must print `za` in that
order. During formatting a second writer edits, replaces, deletes, creates
or redirects the target. Each case must deny the pending write, preserve
the competing result and leave the sibling and Git index unchanged. This
tests the interval before the hook returns. A client still owns the final
revision check between receiving the response and writing the file.

## Diagnostic attribution

On base `1865b64`, hook SHA-256
`ba8b950f8db2c3db2dc8064905bc6c49c37139106279495122da2ee348f12924`,
the scoped run passed all 42 samples with zero skipped checks and a peak of
244973568 bytes. Intake took 0.66 s on the first run and 0.67 s at repeat
p95 with peak RSS of 230788 KiB. The CLI took 0.65 s on the first run and
0.66 s at repeat p95 with peak RSS of 255788 KiB.

The sandbox rejects multiple JSON reports, a different filename and missing
coordinates. Seven diagnostics must produce a summary naming the six shown
and the total count.

## Shared files during a pending write

On base `2ca43b3d156`, the fixture for a hard-linked target failed before
the change. The updated hook denied the pending Write both for an existing
second name and for a name linked by the formatter fixture. Neither case
returned updated input. The original bytes and staged tree survived.

The hook with SHA-256
`673cc5fa83b6fa293149ade26acf3fe85f3f294e1f69e692169e7ae81c625f9d`
passed `.claude/hooks/edit-feedback.test.sh` and
`.claude/hooks/edit-feedback.bench.sh --scope`. Each file had one initial
sample and 20 warm samples. All 42 returned the required diagnostic.

| File | Initial | Warm p95 | Peak process RSS |
| --- | ---: | ---: | ---: |
| Docket.test.ts | 0.69 s | 0.61 s | 231208 KiB |
| Quality.command.ts | 0.69 s | 0.81 s | 258716 KiB |

The scope's peak memory charge was 224350208 bytes. This measures the hook
and simulated write. The interval after the hook returns still depends on
the editor's own revision check.

## Caller directory and Write content

The nested-directory test failed on `0f6f26e4b1f`. Without a working
directory in the event the hook inspected a same-named path relative to
the repository root. Resolve the caller before changing directories.
The safety suite now checks that an ambiguous relative path yields no
replacement, while an absolute path or an explicit root still works.
Missing tool names, malformed working directories and missing or non-string
Write content produce incomplete feedback on both sides of the edit.

Hook SHA-256 `2eed72ea3e567688a8538092fb003993f5ea5d3c9b506fe82aafc3dade705117`
passed the safety suite and the same scoped benchmark. All 42 samples
returned a diagnostic. The scope peaked at 200384512 bytes.

| File | Initial | Warm p95 (20 samples) | Peak process RSS |
| --- | ---: | ---: | ---: |
| Docket.test.ts | 0.60 s | 0.68 s | 203488 KiB |
| Quality.command.ts | 0.68 s | 0.68 s | 235840 KiB |

## Redirects before formatting

The pending Write assertion failed on `0431e6e1012`. The updated fixture
checks a link to a neighboring file, a dangling link and a directory link
above a missing file. The hook denies each pending Write and supplies no
replacement. The post-edit check only reports the redirect. The neighbor,
missing paths and staged tree remain unchanged.

Hook SHA-256 `6d549955bb1bca900f61911fbffc33c9d48a676788fdf7c3001b4d482e5a18c8`
passed the safety suite and the scoped benchmark with no skipped samples.
The simulated write benchmark peaked at 210657280 bytes across the scope.
It does not exercise a live editor's final write.

| File | Initial | Warm p95 (20 samples) | Peak process RSS |
| --- | ---: | ---: | ---: |
| Docket.test.ts | 0.70 s | 0.73 s | 216132 KiB |
| Quality.command.ts | 0.67 s | 1.18 s | 236656 KiB |

## Changes while preparing a response

The fixture runs a competing write after jq serializes the formatted input
or parses the lint report. The hook rejects the pending Write and reports
stale post-edit results. Both checks preserve the competing bytes and index.
The editor must still check the revision when applying the response.

Hook SHA-256 `0a3798bb1a358478392c934ee7891c53df43f55cf8128da060fc8513f09e6ee6`
passed the fixtures and all 42 scoped samples. The simulated edit path
peaked at 225386496 bytes in the scope with zero skipped checks.

| File | Initial | Warm p95 (20 samples) | Peak process RSS |
| --- | ---: | ---: | ---: |
| Docket.test.ts | 0.52 s | 0.54 s | 236348 KiB |
| Quality.command.ts | 0.51 s | 0.65 s | 262028 KiB |

## Write boundary in the synthetic client

The fixture requests formatting for an absent path. A competing process
creates the destination after the reply. The client's exclusive link
operation fails and preserves the competing inode and bytes. A successful
exclusive create then serves as a control for each post-write test. The
hook accepts the submitted bytes and reports stale input after an edit,
replacement or deletion. The index and sibling remain unchanged.

This tests create-if-absent on a local filesystem. It proves neither a
conditional replacement of an existing file nor how a live editor applies
a pending Write. The hook itself never opens the target for writing.

## Configured commands

The same CI fixture reads the command and five-second timeout from each
client configuration. It matches synthetic Write events before dispatch,
then Edit and Write events after dispatch, plus Codex single-file
`apply_patch`. The shell commands run in an isolated Git repository with
the actual formatter and a deterministic lint diagnostic. The test checks
the full JSON response, including location, rule and repair, and checks
that the source, sibling and staged tree remain unchanged.

Removing `apply_patch` from the Codex post-edit matcher in a disposable
copy caused the fixture to reject the missing dispatch. Both checked-in
configurations passed. The fixture simulates matching and event delivery.
It does not launch either editor or establish which events it actually emits.
