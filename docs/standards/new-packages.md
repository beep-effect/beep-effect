# Reuse and package creation

## Upstream-first foundation and modeling

Search the installed Effect modules, then workspace source and public exports.
Use an existing abstraction when it expresses the same invariant. A reusable
name alone does not justify another package. A short local composition such
as a positive integer check may be clearer than a shared wrapper.

When upstream covers a modeling concept, count consumer lines using covered
and uncovered members separately. Migrate covered callers and remove those
members in the same change. Retire the whole concept unless lines using its
uncovered members outnumber those using the covered ones. In that case keep
only the missing behavior. Leave no forwarding alias. Verify wire formats,
persisted identities and failures before replacing an implementation.

Remove deprecated in-repo code when you encounter it. Migrate its readers,
including examples, scripts and generators, so a future change cannot
accidentally pick the obsolete path. Check dynamic paths and manifests too.

## A new owner

1. Identify its callers and its [allowed dependencies](../architecture.md).
   Split only at a real ownership or runtime boundary.
2. Run `bun run beep create-package --help` and use the generator. Supply the
   app kind for an app. Never copy a neighboring manifest.
3. Review the generated identity, TypeScript overlays, workspace registration,
   test configuration, scripts and Turbo outputs. Expose only supported imports.
   Keep runtime app code private.
4. Describe use, boundaries and verification in the README. Keep decisions
   beside the package. Add a test through a public import.
5. Run `bun run beep lint package-scripts` and `bun run beep tsconfig-sync --check`.
   Repair generated scripts with `bun run beep lint package-scripts --write`.
6. Check the runtimes used by the unit and coverage scripts against
   [the runtime fixture](../../packages/tooling/tool/cli/test/fixtures/runtime-obligations.json).
   A Bun unit run and Node coverage run require an entry under `bun and node`.
   Confirm the scripts are correct before changing the fixture. Keep the
   package names sorted and run the check printed by the generator.
7. Review the generated diff and run package verification.

Before removing a package, search for consumers outside TypeScript, including
workflow filters, command entry points and scripts that open files by path.
Keep a test of every surviving behavior. See [testing](testing.md).

## Business slices

Use `bun run beep create-package review-domain --family context --dry-run`
to preview a domain package. Omit `--dry-run` to create it. The last segment
names the layer. Choose `contract`, `domain`, `host`, `web` or `local` and
create only the layers with callers.

For example, `case-review-host` becomes `@beep/case-review-host` under
`packages/case-review/host`. The generator writes `beep.family` as `context`,
`beep.context` as `case-review` and `beep.layer` as `host`. Omit `--kind`,
`--parent-dir` and `--dir-name`. Fallow checks the name and all three fields
against the directory before it generates dependency rules.
