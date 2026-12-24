---
title: The push guard lets a command past when it proves that nothing in it can push
date: 2026-12-24
reversal: Return the refusal without asking commandDoubtOf in pushGuardOutput, and delete src/commands/Git/internal.
governs:
  - src/commands/Git/PushGuard.ts#doubtOf
  - src/commands/Git/internal/InertCommand.ts#commandDoubtOf
  - src/commands/Git/internal/InertPython.ts#pythonDoubt
  - src/commands/Git/internal/ShellReader.ts#readCommands
enforcedBy:
  - test/git-push-guard-inert.test.ts#each harmless shape beside a hostile one
---

Narrows `2026-11-30-push-guard-fails-closed.md`, which still decides what is suspect. Agents lost time to refusals of a commit message, a note, `| xargs wc -l` or a `$(date)` that sat beside the word `push`.
A suspect command now runs when a strict reader reads all of it and every program in it, nested ones included, is a literal name on a short list, with arguments that make it run nothing else. If no program can start `git push`, the word is text. The refusal names the first part it could not prove. `git commit` and `gh` pass with listed options only, each value one word: an unquoted glob or expansion can supply a verb or an option, and an editor or a browser can run anything, so a commit or comment needs its text on the command line. The git commands that read pass with listed options only as well. `git diff` and `git show` need one that prints no patch (`--stat`, `--name-only`), and `git blame` is not listed, because a patch or a blame runs the configured diff programs even when no option asks for them.
It proves what runs, never what a text means. A construct outside the reader's grammar, an unlisted program, a variable that steers the shell (`PATH`), an unquoted here-document, an escape code and an error inside the reader are all doubts.
A write must go to a file named like text (`.md`, `.txt`, `.log`) and outside `.git`, because a git command later in the list can run a hook. JSON can be a hook manager's or an agent's settings, so a `.json` write is a doubt under a dot-name, behind an expansion, or in a command that also runs `git`, `bun` or `cd`.
The reader refuses what no false refusal needed: a `{` or `}` among a command's words (zsh ends the command there: `{ echo a } always { git push }`), a line continuation that touches an operator or sits inside a word, a `#` after anything but a blank, a process substitution joined to other text, more than 1000 words, and an f-string field that is more than a name, an attribute or a simple call. A brace pair inside one word (`{a,b}`, `{}`, `stash@{0}`) stays, because no shell reads it as a group. Every zsh glob qualifier is refused, harmless ones too: `x(N)` vanishes when nothing matches, which turns `git push origin x(N)` into a push with no destination.
A Python here-document passes only when it names nothing outside an allowlist of modules and attributes and the command never mentions `git`. A command holds one script at most, outside any loop, because a second could run what the first wrote. A `node` or `bun` one is not read, so the older rule of `2026-12-23-push-guard-inert-text.md` alone lets it past: it is the whole command, nothing follows its closing line, and it says `push` only as a `.push(` call. The here-document must be the script's only input: any redirection but a plain write from stdout or stderr is a doubt, because the shell may feed the script something else.
Rejected: a list of dangerous programs, because one missing name lets a push through; letting `bun run`, `gh api`, `awk` or `git stash` past, because each can run or move something the guard does not see.
Accepted limits: a program the repository's configuration already ties to `git status`, `git log` or `git commit` (`core.fsmonitor`, `gpg.program`, hooks) still runs, as it does for every such command. a script that builds both words at run time stays uncaught, as before. A `json.py`, `re.py` or `pathlib.py` in the checkout or on `PYTHONPATH` would replace the module a script imports; that adds nothing new, because the guard already lets `python3 some-file.py` run unread.
