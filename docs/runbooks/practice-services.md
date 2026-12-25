# Practice services: docket intake as a user service

The docket intake job (`apps/docket-intake`) loops on its own:
`docket-intake run` polls the mailbox every five minutes. To keep it running,
install it as a systemd user service. The job schedules itself, so there is no
timer.

Nothing in the repository installs this unit. This runbook is the manual
install. Do the [docket intake first run](docket-intake-first-run.md) first.

| Unit | Sample | Environment file | Stops for good on |
| --- | --- | --- | --- |
| `docket-intake.service` | `apps/docket-intake/deploy/docket-intake.service` | `~/.config/beep-docket-intake/service.env` | 78 |

Every other non-zero exit is restarted after five minutes.

The attorney's review hub runs from the same deploy checkout: its MCP
endpoint on the tailnet, the questions docket intake stores for it, and its
daily notice are in [practice review hub](practice-review-hub.md).

## 1. A pinned deploy checkout

Run the services from a checkout that nobody works in, detached at a known
`main` commit. Then a merge to `main` or a branch switch in a working clone
cannot change what is running. Upgrades are deliberate (section 4).

```bash
git -C <clone> fetch origin main
git -C <clone> worktree add --detach <clone>-worktrees/practice-services origin/main
cd <clone>-worktrees/practice-services && bun install --frozen-lockfile
```

`beep worktree reap` leaves this worktree alone. It only retires a worktree
whose HEAD is the head commit of a merged pull request, and a detached `main`
commit is not one.

## 2. The environment file holds op:// references

The environment file holds 1Password references, not values, so the unit
runs its job under `op run --env-file=<file> -- bun run ...`. The `op` shim on
`PATH` (the user-local `op` shim) loads the agent credential itself, and `op run`
exits with the job's own exit code. Exit code 78 means the shim could not
resolve the references (run `op-doctor`). A restart does not fix that, so
the unit does not restart on 78.

Do not give this file to systemd's `EnvironmentFile=`. systemd passes every
`op://...` reference through as a literal string. Docket intake then stops at
start with `Schema validation failed` and
`Graph path identifiers must be non-empty and must not contain '/', '..', or percent-encoded input.`
because the mailbox id it received is the reference text. Nothing is written
in that case.

Copy `first-run.env` to `service.env` (mode `0600`).
Add `DOCKET_INTAKE_KG_BUNDLE_DIR` for the matter lookup. Without it every
entry is flagged `matter-lookup-failed`. Keep `DOCKET_INTAKE_STATE_DIR` on
the first-run directory so the cursor carries on, or point it at a fresh
directory and set `DOCKET_INTAKE_START_AT`. Entries found again by their
idempotency key are adopted, not created twice.

Check that the file resolves, with no output:

```bash
op run --env-file=$HOME/.config/beep-docket-intake/service.env -- true >/dev/null
```

## 3. Install and start

```bash
cp apps/docket-intake/deploy/docket-intake.service ~/.config/systemd/user/
# edit the REPLACE_ values in the copy: the deploy checkout, $HOME, the
# environment file, and the user-local mise shim for `bun`
systemd-analyze --user verify ~/.config/systemd/user/docket-intake.service
systemctl --user daemon-reload
systemctl --user enable --now docket-intake.service
```

The job adds only its own categories and leaves every other category on a
message in place.

`docket-intake run` logs only failures, so check progress through its state:

```bash
journalctl --user -u docket-intake.service -f
op run --env-file=$HOME/.config/beep-docket-intake/service.env -- bun run apps/docket-intake/src/bin.ts runs
```

Run `runs` from the deploy checkout. It calls no provider and is safe while
the service runs. When the saved cursor is far behind, the first docket cycle
works through the backlog, running the review loop on each candidate. It can
take many minutes before `runs` shows its line.

## 4. Upgrade

```bash
systemctl --user stop docket-intake.service
git -C <deploy checkout> fetch origin main
git -C <deploy checkout> checkout --detach origin/main
cd <deploy checkout> && bun install --frozen-lockfile
systemctl --user start docket-intake.service
```

To roll back, check out the previous commit the same way.

## 5. Attended writes and undo

Stop the unit before an attended writing command (`poll`, `undo --yes`), then
start it again. The job holds a lock on its state directory while it writes.
Undo is per run, as in the first-run runbook.

## 6. Remove

```bash
systemctl --user disable --now docket-intake.service
rm ~/.config/systemd/user/docket-intake.service
systemctl --user daemon-reload
```

Keep the state directory: it holds the journal and ledger that undo
needs. Remove the deploy checkout with `git -C <clone> worktree remove <path>`.

## 7. Retired: mail tagging

The mail tagging job is deleted. A host that still has its unit must drop the
unit before it upgrades the deploy checkout, because the program it starts is
gone afterwards:

```bash
systemctl --user disable --now practice-mail-tagging.service
rm ~/.config/systemd/user/practice-mail-tagging.service
rm -r ~/.config/systemd/user/practice-mail-tagging.service.d # only if it exists
systemctl --user daemon-reload
```

Keep these three directories. The first two hold the only record of which Outlook
categories the job added. The third holds the settings that an undo needs:

- `~/.local/state/beep/practice-mail-tagging`
- `~/.local/state/beep/practice-mail-tagging-backfill`, where the backfill ran
- `~/.config/beep-practice-mail-tagging`

The categories stay on the messages. To take back one run, work from a checkout of
the tag `pre-great-deletion-2026-12-24`. Name the state directory whose
`tag-ledger.jsonl` lists the run. Set it after the `--`, because the environment
file sets one too. Start with a dry run:

```bash
op run --env-file=$HOME/.config/beep-practice-mail-tagging/service.env.refs -- \
  env PRACTICE_MAIL_TAGGING_STATE_DIRECTORY=<state directory> \
  bun run apps/practice-mail-tagging/src/bin.ts undo --run <runId> --dry-run
```

The command needs the whole environment file, Graph and Box credentials included,
and stops on a missing setting before it reads the ledger. A run that is not in
that ledger gives an empty report, not an error. Sections 1 and 4 of
`docs/runbooks/practice-mail-tagging.md` at the tag have the details.
