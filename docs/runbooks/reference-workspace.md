# Reference workspace (`.repos/effect`)

First-party work lives under `packages/`, `apps/`, `goals/`,
`explorations/`, `standards/`, and the authored `docs/` tree. Everything under
`.repos/` is a gitignored link into a reference workspace that agents validate
Effect APIs against; nothing there is part of the tracked tree.

## Layout

The reference workspace holds `effect` and `effect-tsgo` child clones.
Run `machine-tools refs provision --checkout .` to clone missing members and
link them into the checkout. The list is part of `machine-tools`. The default
root is `$HOME/YeeBois/references/effect`.
`BEEP_REFERENCES_ROOT` overrides the workspace root.

- `.repos/effect` points to the [Effect-TS/effect](https://github.com/Effect-TS/effect)
  child, whose `main` is Effect v4, so existing relative source links stay valid.
- `.repos/effect-tsgo` points to the tsgo child.
- `.repos/effect-workspace` points to the parent.

## Refresh

Agents may inspect the plan with `machine-tools refs plan`. Only the operator
runs `machine-tools refs refresh`. The workstation operations repository
supplies the [timer units](systemd-timers.md).

## Do not add subtrees

Do **not** add git subtrees under `.repos/`. Historical subtree imports still
sit in git objects and poison naive `git log` author counts; those names are
not first-party contributors.
