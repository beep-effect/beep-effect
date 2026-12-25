# Practice Claude Code plugin: check and deliver

The `oip-practice` plugin (source `apps/practice-claude-mod`) gives the
attorney's Claude Code sessions five firm skills. The folder is a directory
marketplace whose one plugin is the folder itself. There is nothing to build.
Design history: [goals/practice-claude-mod/SPEC.md](https://github.com/beep-effect/beep-effect-goals-archive/blob/main/goals/practice-claude-mod/SPEC.md).

## Check

```bash
claude plugin validate apps/practice-claude-mod
```

## Try it on the operator machine

```bash
claude --plugin-dir apps/practice-claude-mod
```

Pass practice-kg for the session with `--mcp-config` pointing at a bundle
copy that no other process holds open.

## Deliver to the attorney's PC

1. If the PC's copy has a `plugin/` folder, it was delivered before version
   0.2.0. Export its verdict and timer rows with `/practice export` now if they
   are still wanted: the next step removes the command.
2. Copy `.claude-plugin/` and `skills/` into the PC's local marketplace folder
   (the operator's notes name it), replacing the old copy, and remove a leftover
   `plugin/` folder. Leave out `.claude-plugin/types/` if Claude Code wrote one.
3. First install only:
   `claude plugin marketplace add <folder>` then
   `claude plugin install oip-practice@oip-practice-local --scope user`.
4. Updates: in an open session run `/reload-plugins`; new sessions load the
   new copy automatically. If the old version still shows, run
   `claude plugin marketplace update oip-practice-local` and
   `claude plugin update oip-practice@oip-practice-local`.
5. Check: `claude plugin list` shows `oip-practice` at the version in
   `.claude-plugin/plugin.json`, and `/` offers its skills.
