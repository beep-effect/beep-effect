# Practice service: docket intake, review hub and daily notice

`apps/practice-service` is one always-on process for a law practice, run as a systemd user service
on the workstation. Nothing in the repository installs it. This runbook is the manual install. The
commands, the settings table and the exit codes are in the
[app README](../../apps/practice-service/README.md).

## 1. What runs

`serve` runs three loops. A loop that fails never ends another one.

| Loop | Switch | Default | What it does |
| --- | --- | --- | --- |
| Review hub | `PRACTICE_SERVICE_REVIEW_HUB` | on | Serves the attorney's review queue over MCP on `127.0.0.1:8787`. |
| Docket intake | `PRACTICE_SERVICE_DOCKET_INTAKE` | off | Reads the mailbox every five minutes and writes tentative entries to the calendar. |
| Daily notice | `PRACTICE_SERVICE_NOTICE` | off | At 08:30 emails the attorney how many questions wait. |

Docket intake writes to a real calendar. Turn it on only after section 7, and only with the
operator's approval.

## 2. Install from a pinned checkout

Run the service from a checkout that nobody works in, detached at a known `main` commit. A merge or
a branch switch elsewhere then cannot change what is running. `beep worktree reap` leaves such a
worktree alone.

```bash
git -C <clone> fetch origin main
git -C <clone> worktree add --detach <clone>-worktrees/practice-service origin/main
cd <clone>-worktrees/practice-service && bun install --frozen-lockfile
mkdir -p -m 0700 ~/.config/beep-practice-service <hub-data-dir>
install -m 0600 apps/practice-service/deploy/practice-service.env.example ~/.config/beep-practice-service/service.env
cp apps/practice-service/deploy/practice-service.service ~/.config/systemd/user/
```

Fill in the environment file (section 3) and the `REPLACE_` values of the unit, then check both and
start:

```bash
op run --env-file=$HOME/.config/beep-practice-service/service.env -- true >/dev/null
systemd-analyze --user verify ~/.config/systemd/user/practice-service.service
systemctl --user daemon-reload
systemctl --user enable --now practice-service.service
journalctl --user -u practice-service.service -f
```

The unit restarts the process 30 seconds after every exit except two. Exit code 78 means the `op`
shim could not resolve the references: run `op-doctor`. Exit code 4 means every loop that is
switched on has stopped: read the journal, fix the cause, then
`systemctl --user restart practice-service.service`. While a correctly set up hub runs, code 4 never
comes, and a stopped docket loop shows only in the places of section 9.

## 3. Settings

All settings come from one environment file that holds 1Password references, not values. The unit
runs the service under `op run --env-file=<file>`. Do not give the file to systemd's
`EnvironmentFile=`: systemd passes each reference through as a literal string, and the loops refuse
it.

- `op run` resolves the whole file before anything starts. One reference that does not resolve stops
  all three loops with exit code 78, so keep the lines of a loop that is off commented out.
- A switch is `true` or `false`. With all three off, or with a value that is no boolean, nothing
  starts and systemd tries again every 30 seconds.
- Write paths in full. Do not rely on `$HOME` or `~` in this file.
- Each loop reads its own settings. A missing or wrong one stops that loop, is logged once, and
  leaves the others running.
- A certificate thumbprint must be 64 hex digits without colons. A mailbox must not contain `/`,
  `\`, `..`, `%`, `?`, `#` or control characters. A loop refuses anything else, so look at values made
  for the older units first. This check prints `ok` and never the value:

```bash
op run --env-file=$HOME/.config/beep-practice-service/service.env -- sh -c \
  'printf %s "$DOCKET_INTAKE_CERT_THUMBPRINT_SHA256" | grep -qE "^[0-9A-Fa-f]{64}$" && echo ok'
```

After a change, restart the service.

## 4. The review hub

`PRACTICE_REVIEW_HUB_DATA_DIR` holds `items.jsonl`, `verdicts.jsonl`, `answers.jsonl` and the
`notice-sent/` directory. Keep the directory: it is the record of what the attorney decided.

**Bearer token.** Other local users can reach the loopback port and forge the login header, so the
hub also requires a token. Create a random one of 32 to 256 characters from letters, digits and
`. _ ~ + / = -` in 1Password, and put its reference in `PRACTICE_REVIEW_HUB_API_TOKEN`. Keep the
token out of command lines, URLs, source control and logs.

**Allowed logins.** `PRACTICE_REVIEW_HUB_ALLOWED_LOGINS` lists tailnet logins, separated by commas.
The match is exact and case-sensitive. The attorney's login is the `LoginName` under `User:` in the
output of `tailscale whois <attorney-device-ip>`.

A login names a Tailscale user, not a device. Every device signed in as that user can record answers
as the attorney, so his device should be the only one of its user. If it is not, invite him as his
own user.

**Tailnet address.** `tailscale serve` ends HTTPS on the workstation's tailnet name and sets
`Tailscale-User-Login` on each request. Look at what is served first: port 443 often belongs to
another service.

```bash
sudo tailscale set --operator="$USER" # once
tailscale serve status
tailscale serve --bg --https=8787 http://127.0.0.1:8787
```

The address is `https://<workstation>.<tailnet>.ts.net:8787/mcp`. Never use `tailscale funnel` for
the hub: it would publish it on the internet. A tailnet access policy must let the attorney's user
reach that port.

## 5. Check the hub

Without a token the hub answers 403, also when the login header is forged:

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X POST http://127.0.0.1:8787/mcp \
  -H 'Tailscale-User-Login: <attorney-login>'
```

With the token it answers 200. Save this body as `discover.json`:

```json
{"jsonrpc":"2.0","id":1,"method":"server/discover","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{},"io.modelcontextprotocol/clientInfo":{"name":"curl","version":"0.0.0"}}}}
```

```bash
op run --env-file=$HOME/.config/beep-practice-service/service.env -- sh -c \
  'printf "Authorization: Bearer %s\n" "$PRACTICE_REVIEW_HUB_API_TOKEN" |
    curl -s http://127.0.0.1:8787/mcp -H @- -H "Tailscale-User-Login: <attorney-login>" \
      -H "content-type: application/json" -H "accept: application/json, text/event-stream" \
      -H "MCP-Protocol-Version: 2026-07-28" -H "Mcp-Method: server/discover" --data-binary @discover.json'
```

The answer names `"supportedVersions":["2026-07-28"]` and the server `practice-review-hub`.

## 6. The daily notice

The notice sends one email from the attorney's mailbox to itself. It holds the count of waiting
questions, never a question, and none is sent when nothing waits. It uses the agent outbox
registration ([outbox registration](m365-agent-outbox-registration.md)). Never use the docket intake
registration here: that one must never be able to send.

Fill in the notice lines of the environment file and set `PRACTICE_SERVICE_NOTICE=true`. The time is
08:30 in `PRACTICE_REVIEW_HUB_TIME_ZONE`. A service that starts after 08:30 sends the notice of that
day if it was not sent yet.

To send it by hand, run this from the deploy checkout. It prints `sent`, `already-sent` or
`nothing-waiting`, and works while the service runs:

```bash
op run --env-file=$HOME/.config/beep-practice-service/service.env -- bun run apps/practice-service/src/bin.ts notice
```

The notice claims the day in `notice-sent/<YYYY-MM-DD>` before it sends, so a day never gets two
emails. A send that fails keeps the claim, because Microsoft Graph can fail after the message went
out. To send again on the same day:

1. Look in Sent Items for today's "Claude: N questions waiting". If it is there, stop. Delete an
   unsent copy in Drafts.
2. `rm <hub-data-dir>/notice-sent/$(TZ=<time-zone> date +%F)`, then run the command above.

**Answer link, optional.** The email can carry a link that opens Claude Code on the attorney's PC
with the request "Walk me through my waiting review questions."

1. On the PC, make a folder used only for this, with a `CLAUDE.md` that says: read the questions
   with `review_open_items`, go through them one at a time, and record an answer with
   `review_record_answer` only after the attorney picks one.
2. Set `PRACTICE_REVIEW_NOTICE_CLAUDE_FOLDER="C:/Users/<user>/Review"`, with forward slashes.
3. Click the link once, allow it to open Claude Code and trust the folder. The link types the
   request but does not send it. The attorney presses Enter only when it reads exactly as above,
   because a forged email could open the same folder with another request.

If the link does nothing, start `claude` in a terminal on the PC and send one prompt: Claude Code
registers its link handler then.

## 7. First run of docket intake

An operator does this by hand with the undo ready. The
[Entra registration](docket-intake-entra-registration.md) comes first. Keep
`PRACTICE_SERVICE_DOCKET_INTAKE=false` until the last step.

1. **Make a model key for this service alone** and put its reference in `AI_ANTHROPIC_API_KEY`. A
   key shared with other tools can be replaced or used up without anybody thinking of the calendar.
2. Fill in the docket lines of the environment file. `DOCKET_INTAKE_STATE_DIR` names the existing
   state directory, if there is one, so that the saved cursor carries on. With no saved state, set
   `DOCKET_INTAKE_START_AT`.
3. In the deploy checkout, shorten the command for this session, then run the read-only steps:

   ```bash
   practice() { op run --env-file=$HOME/.config/beep-practice-service/service.env -- bun run apps/practice-service/src/bin.ts "$@"; }
   practice smoke
   practice dry-run --max-messages 10
   practice dry-run
   ```

   `smoke` ends with `PASS smoke`. `dry-run` calls the model for every message and writes nothing to
   Outlook, the hub or the saved state. The last line covers the whole backlog and can take long.
4. Show the operator the `entries` of the dry run. Look for wrong dates, for entries that are
   plainly no deadline, and for a high `failed` or `needsReview` count. **Go on only with his
   approval.**
5. One small live run, then look at every entry in Outlook:

   ```bash
   practice poll --max-messages 10
   practice runs
   ```

   Each entry is tentative, has a `Docket - *` category and links to its email. Reminders sit 30,
   14, 7 and 1 days before the date.
6. If something is wrong, take the run back. The run id is in the output of both commands. `undo`
   keeps an entry the attorney changed the category of.

   ```bash
   practice undo --run <runId> --dry-run
   practice undo --run <runId> --yes
   ```

7. Set `PRACTICE_SERVICE_DOCKET_INTAKE=true` and restart the service.

`poll` and `undo --yes` need the lock on the state directory. While the docket loop runs, stop the
service first and start it again afterwards.

## 8. Connect Claude Code on the attorney's PC

Claude Code gets the token from a `headersHelper`, a command it runs on every connection. The token
stays in a file that Windows encrypts for that user (DPAPI), never in `.claude.json`, the shell
history or a command line. The scripts are in `apps/practice-service/deploy/windows/`.

1. Copy `headers.ps1` to `%LOCALAPPDATA%\beep\practice-review-hub\`, and `receive-token.ps1` and
   `send-token.ps1` to a working folder. In `headers.ps1` replace `REPLACE_WITH_HUB_URL` with
   exactly the `url` of step 3. The script answers only for that URL.
2. Store the token. The receiver must run in the attorney's desktop session, as the same Windows
   user as the sender. From an SSH session on the PC:

   ```powershell
   $pipe = "beep-hub-" + [guid]::NewGuid().ToString("N")
   schtasks /create /f /tn beep-hub-token /sc once /st 23:59 /it /tr "powershell.exe -NoProfile -ExecutionPolicy Bypass -File <folder>\receive-token.ps1 -PipeName $pipe"
   schtasks /run /tn beep-hub-token
   $pipe
   ```

   Go on when the last line of `<folder>\status-recv.txt` is `listening`. A line that begins with
   `error:` means stop. Then, on the workstation:

   ```bash
   op read -n 'op://VAULT/ITEM/FIELD' \
     | ssh <user>@<device> 'powershell -NoProfile -ExecutionPolicy Bypass -File <folder>\send-token.ps1 -PipeName <pipe>'
   ```

   The status file shows the length and the first 12 hex characters of the token's SHA-256. Compare
   them with `op read -n 'op://VAULT/ITEM/FIELD' | sha256sum`, then run
   `schtasks /delete /tn beep-hub-token /f`.
3. Register the hub. Windows PowerShell 5.1 needs the `\"`:

   ```powershell
   claude mcp add-json -s user practice-review-hub '{\"type\":\"http\",\"url\":\"https://<workstation>.<tailnet>.ts.net:8787/mcp\",\"headersHelper\":\"powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File C:/Users/<user>/AppData/Local/beep/practice-review-hub/headers.ps1\"}'
   ```

4. `claude mcp get practice-review-hub` reports `Connected`. Look in `.claude.json` and in the
   PowerShell history file, `(Get-PSReadLineOption).HistorySavePath`: neither may hold the token.

To rotate the token, change the 1Password field, restart the service and repeat step 2. Claude
Desktop's chat cannot reach the hub.

## 9. Watch the service

A stopped loop does not stop the process, so `systemctl status` stays green. Look at these two
places.

**The status file.** Docket intake writes `status.json` in its state directory when it starts and
after every cycle:

| Field | Meaning |
| --- | --- |
| `state` | `running` or `stopped`. A stopped loop stays stopped until the service restarts. |
| `lastSuccessAt` | UTC time of the last finished cycle, also from before the last start. Absent when there was none. |
| `consecutiveFailures` | Failed cycles in a row. A finished cycle or a restart sets it to 0. |
| `label` | Short cause of the last failure or stop: `settings`, `store: <cause>`, `<stage>: <cause>`, `model: <cause>` or `defect`. |
| `changedAt` | UTC time of the last change to the file. |

A loop that stopped because of a rejected model key looks like this:

```json
{"changedAt":"2030-01-02T15:00:04.000Z","consecutiveFailures":0,"label":"model: <cause>","lastSuccessAt":"2030-01-02T14:55:02.000Z","state":"stopped"}
```

A process that was killed cannot write, so the file then still says `running`. Always check the age
too. This line prints `true` and exits 0 only when the loop runs and finished a cycle in the last
six hours:

```bash
jq -e '.state == "running" and ((.lastSuccessAt // "1970-01-01T00:00:00Z") | sub("\\.[0-9]+Z$"; "Z") | fromdateiso8601) > now - 21600' <docket-state-dir>/status.json
```

**The journal.** After six hours without a finished cycle the service logs one error, `docket intake
has not finished a cycle for six hours`, once per outage. It needs no status file. The other lines
to look for:

```bash
journalctl --user -u practice-service.service --since yesterday |
  grep -E 'six hours|loop stopped|cycle failed|cycle died|server ended|notice failed|without the matter lookup'
```

The hub and the notice have no status file. For them look at the journal and make the calls of
section 5.

Neither place is an alert. Nobody gets a message, and with the machine or the service off nothing is
written at all. Only a check that runs on another machine can notice that, and this repository has
none.

To start a stopped loop again, fix the cause and restart the service. After a rejected key run
`practice dry-run --max-messages 1` (section 7) first.

## 10. Upgrade

```bash
systemctl --user stop practice-service.service
git -C <deploy checkout> fetch origin main
git -C <deploy checkout> checkout --detach origin/main
cd <deploy checkout> && bun install --frozen-lockfile
systemctl --user start practice-service.service
```

The installed unit and environment file are copies: read the changes to
`apps/practice-service/deploy/` first. To roll back, check out the previous commit the same way, but
never one from before the hub checked the bearer token.

## 11. Switch over from the older units

Before this service, three units did the work: `docket-intake.service`,
`practice-review-hub.service` and `practice-review-notice.service` with its timer. The new service
uses the same state files.

1. Make the new checkout (section 2) **beside** the old one. Do not upgrade the old checkout: the
   programs of the old units are gone on `main`.
2. Stop the old units, then copy both state directories:

   ```bash
   systemctl --user stop practice-review-notice.timer practice-review-hub.service docket-intake.service
   cp -a <docket-state-dir> <docket-state-dir>.before-practice-service
   cp -a <hub-data-dir> <hub-data-dir>.before-practice-service
   ```

   The docket state directory is the one that holds `state.json`. Look at the file itself, not only
   at the old setting.
3. `systemctl --user disable practice-review-notice.timer practice-review-hub.service docket-intake.service`.
   Keep the three unit files, the timer and the old environment files as they are. The way back
   needs them.
4. Build the new environment file from the old ones:

   | From | Take |
   | --- | --- |
   | `~/.config/beep-docket-intake/service.env` | every `DOCKET_INTAKE_*` line except `DOCKET_INTAKE_REVIEW_HUB_DIR`, which is gone. Not the model key: section 7 makes a new one |
   | `~/.config/beep-practice-review-hub/hub.env` | `PRACTICE_REVIEW_HUB_API_TOKEN` |
   | `~/.config/beep-practice-review-hub/notice.env` | every `PRACTICE_REVIEW_NOTICE_*` line |
   | `ExecStart=` of the hub unit | `--data-dir`, `--allowed-logins` and `--port` as `PRACTICE_REVIEW_HUB_DATA_DIR`, `PRACTICE_REVIEW_HUB_ALLOWED_LOGINS` and `PORT` |
   | `ExecStart=` of the notice unit | `--time-zone` as `PRACTICE_REVIEW_HUB_TIME_ZONE` |

   `PRACTICE_REVIEW_HUB_DATA_DIR` must be the directory that `DOCKET_INTAKE_REVIEW_HUB_DIR` named.
   Set both switches to `false` and comment out the docket lines.
5. Install and start the unit (section 2). `tailscale serve` stays as it is.
6. Check the hub with the calls of section 5 and with `claude mcp get practice-review-hub` on the
   attorney's PC.
7. Turn on the notice (section 6). A notice the old timer sent today is not sent again, because the
   claim file is the same.
8. Docket intake comes last, through every step of section 7, and only with the operator's approval.

## 12. The way back

The old units still work on the same files, as long as all of this is true:

- `practice-service.service` is stopped and disabled. Two processes must never share port 8787 or
  the docket state directory.
- The old checkout still stands at its old commit with its dependencies, and the old unit files, the
  timer and the old environment files are still there.

```bash
systemctl --user disable --now practice-service.service
systemctl --user enable --now practice-review-hub.service practice-review-notice.timer
```

The file formats did not change, so the old programs carry on from what the new service wrote, and
they ignore `status.json`. Do not restore the copies of step 2 unless a file is damaged: they lack
every answer and write that came later, and `undo` needs the newest journal.

Leave `docket-intake.service` off. The old program does not check its model key, and with a dead key
it fills the calendar with false entries. If it must run, prove the key with its own `dry-run` first
and watch the first cycle. Remove the old checkout, units and environment files when the way back is
no longer needed.

## 13. Remove

```bash
systemctl --user disable --now practice-service.service
rm ~/.config/systemd/user/practice-service.service
systemctl --user daemon-reload
tailscale serve status
tailscale serve --https=8787 off
```

Leave the other listeners of `tailscale serve` alone. Keep both state directories: undo needs the
docket journal, and the hub directory holds the attorney's answers. Remove the checkout with
`git -C <clone> worktree remove <path>`.

## 14. Retired: mail tagging

The mail tagging job is deleted. A host that still has its unit must drop the unit before it
upgrades the deploy checkout, because the program it starts is gone afterwards:

```bash
systemctl --user disable --now practice-mail-tagging.service
rm ~/.config/systemd/user/practice-mail-tagging.service
rm -r ~/.config/systemd/user/practice-mail-tagging.service.d # only if it exists
systemctl --user daemon-reload
```

Keep these three directories. The first two hold the only record of which Outlook categories the job
added. The third holds the settings that an undo needs:

- `~/.local/state/beep/practice-mail-tagging`
- `~/.local/state/beep/practice-mail-tagging-backfill`, where the backfill ran
- `~/.config/beep-practice-mail-tagging`

The categories stay on the messages. To take back one run, work from a checkout of the tag
`pre-great-deletion-2026-12-24`. Name the state directory whose `tag-ledger.jsonl` lists the run.
Set it after the `--`, because the environment file sets one too. Start with a dry run:

```bash
op run --env-file=$HOME/.config/beep-practice-mail-tagging/service.env.refs -- \
  env PRACTICE_MAIL_TAGGING_STATE_DIRECTORY=<state directory> \
  bun run apps/practice-mail-tagging/src/bin.ts undo --run <runId> --dry-run
```

The command needs the whole environment file, Graph and Box credentials included, and stops on a
missing setting before it reads the ledger. A run that is not in that ledger gives an empty report,
not an error. That checkout still has the mail tagging runbook. Its sections 1 and 4 have the
details.
