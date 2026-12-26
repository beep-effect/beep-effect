---
title: "The old Yeet commands run the new pull request commands"
date: 2026-12-26
reversal: "Revert the pull request. The old handlers are still in Yeet until step 6, so the names point back at them at once."
---

Benjamin's answer to question 7 of the CLI round, and step 5 of the plan: every caller uses
`beep push` and `beep pr`.

- `yeet merge-gate`, `merge`, `open`, `ready` and `reply` run `pr merge`, `pr open`, `pr ready` and
  `pr reply`. `yeet publish` and `yeet gh` have ended: they name what to use and fail.
- Three cases stay on the old gate until step 6: `--relaxed`, `--force-window` and a stacked pull
  request. So does every pull request while `main` requires the `beep-reviewer` check.
- `AGENTS.md` asks for no local check before a push. The yeet skill is one page.
- The hooks that read Yeet's inbox end. The push guard refuses a push when it cannot run; until now
  it let every command run in that case. A plain git command still runs, so `git status` works in a
  checkout without an install.
- The approved permissions lose the seven Yeet commands and gain `beep push`, `beep pr open`,
  `beep pr list` and `beep pr reply`. `beep pr merge` is not among them.

Where this differs from the plan:

- `yeet inbox` still lists and acknowledges rows, because the monitor and its jobs write rows until
  step 6. The plan had it print the new commands.
- `yeet-pr-wave-notifier.sh` stays until step 6, because the monitor starts it.
- A merge no longer comments on the other open pull requests of the same goal. `yeet siblings <pr>`
  lists them, and `AGENTS.md` tells their owners to merge `main`.
- The test that compared the gate list of `yeet final-check` with three documents goes: the
  documents no longer hold that list. No other test reads `AGENTS.md`, so a pull request that changes
  only that file now takes the documentation route in CI.
