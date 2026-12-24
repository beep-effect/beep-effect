# GOAL: cut the repository down to one practice's back office

Repo root: the current working directory. All paths are repo-relative.

Outcome: `main` holds only what the law practice's back office, the two public
sites and the remaining tooling need, and checks are faster for it.

This is a compact `/goal` launcher. The contract is in:

- `goals/great-deletion/README.md`
- `goals/great-deletion/SPEC.md`
- `goals/great-deletion/PLAN.md`
- `goals/great-deletion/decisions/`
- `goals/great-deletion/ops/manifest.json`

Read those first, then `AGENTS.md`. The operator's rulings in `decisions/`
outrank older standards that they supersede.

Scope:

- In: everything listed under What Goes in `SPEC.md`, its registrations, CI
  rows, docs, skills and goal packets, and the refactors that free it.
- Out: data, backups, infra shared with inventory-import, the attorney's
  mailbox and calendar, and the todox Vercel project.

Workflow:

1. Work the phases in `PLAN.md` in order. Do not stop between them.
2. Confirm on current `main` that a target is still unreached before deleting
   it. The survey was static and dates from 2026-12-24.
3. Delete a package in the same PR as its last importer's change.
4. Keep PRs small, at most three open, each merged through the normal gate.
5. Record surprises and changed calls as files under `decisions/`.
6. Update phase status in `PLAN.md` and `ops/manifest.json` as work moves.

Come back to Benjamin only for: spend, deleting something that holds data, a
production release, restarting docket intake after he has read its dry run, or
a keep-list item that cannot survive as planned.

Acceptance: every box in `SPEC.md` is ticked, with measured before and after
figures, a reflection exists, and
`bun run beep goals completion refresh --slug great-deletion` prints verified.

Verification:

```sh
test "$(wc -m < goals/great-deletion/GOAL.md)" -le 4000
jq . goals/great-deletion/ops/manifest.json
git diff --check -- goals/great-deletion
```
