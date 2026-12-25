# github-actions — upstream design notes

Provenance: ~/YeeBois/references/effect/effected @ af7566a9da2eff169cb74955efcc5ede1e5de9f8, the
`okf/` documents named below. Only the parts about `ActionEnvironment` and `ActionOutputs` are
here. The text is the upstream package's; port decisions live in README.md → Port notes.

---
<!-- okf/interfaces/actions-runtime.md -->
### `ActionEnvironment`

The webhook payload's `R` carries no `FileSystem` requirement: the layer
resolves it once at construction. A scoped environment override never
touches the process environment — it seeds an immutable map once at
construction, held in a `Context.Reference` (v4's replacement for a v3
`FiberRef`), so an override is fiber-scoped and two fibers overriding the
same variable concurrently never see each other's values. The trade-off is
explicit: a variable exported mid-run, or set by a child process, is not
observed by an already-seeded reader — the correct trade, since an
action's environment is fixed at start by GitHub's own model. That the
layer is the package's **only** reader of ambient process state is pinned
by an invariant, below.

`GitHubContext.headRef` is an `Option<string>`, not a string: outside a
pull request the runner does not merely omit `GITHUB_HEAD_REF`, it may
write the **empty string**, and both spellings of absence decode to
`None` — the trap lives in the type, not in a call-site check. The
derived `branch` accessor owns the universal fallback (`headRef` when
present, else `refName`), so no consumer hand-rolls the chain. The
encoded form is `string | null` (`Schema.OptionFromNullOr`), so an
encoded context stays plain JSON.

### Outputs

Reporting a failure emits the annotation but does not set the exit code, so a
recovered failure is not doomed by a side effect it cannot undo. Runner-file
delimiters are derived, never random, so a value containing the delimiter
cannot terminate its block early. `ActionOutputError` is a per-reason tagged
union.

---
<!-- okf/invariants/ambient-process-state-read-once.md -->
# ActionEnvironment is the only reader of ambient process state

## The property

`ActionEnvironment` reads `process.env` **once**, at layer construction,
into an immutable map held in a `Context.Reference`, and nothing in
the package mutates it afterwards.

Two consequences follow. `ActionEnvironment.withEnv` is fiber-local and
parallel-safe, because an override seeds a scoped copy of the map rather
than touching the process. And a variable exported mid-run (by
`exportVariable`, or by a child process) is **not** observed by an
already-seeded reader — the correct trade, since GitHub's own model
targets *subsequent* steps with an exported variable.

## Why it must hold

A second reader of `process.env` is a second source of truth. The
incident that motivated the rule found duplicate `GITHUB_SHA` reads with
divergent fallbacks, so which fallback won depended on which code path
ran first.
A hand-rolled set/restore around `process.env`, which the package this
one replaced used for overrides, is not parallel-safe and admitted as
much in a comment.

## The mechanism

`test/ambientReads.test.ts` walks every `.ts` file under `src/`,
tokenizes it (string literals and comments are skipped, so prose
mentioning `process.env` never matches), and collects every
`process.env` / `process.arch` / `process.platform` token triple. Each
site must appear on an allowlist keyed on **file and line text** — not
line number, so an edit above a sanctioned site does not move it off the
list — and every allowlist entry carries a stated reason. An unlisted
site fails the suite naming the file and line; a listed site that no
longer exists fails too, so the list cannot grow stale in either
direction.

## What would break it

Adding a `process.env` read anywhere in `src/` without adding it to the
allowlist with its reason, or widening the allowlist to admit a read that
is not a caller-overridable default. A new sanctioned default belongs on
the list; a new *reader* of the environment belongs in
`ActionEnvironment`.
