# Practice service: docket intake, review hub and daily notice

`apps/practice-service` is one always-on process for a law practice, run as a systemd user service
on the workstation. Nothing in the repository installs it. This runbook is the manual install. The
commands, the settings table and the exit codes are in the
[app README](../../apps/practice-service/README.md).

The commands use these names. Set them first in every shell you work in, with full paths. Words in
capitals, here and below, are yours to replace:

```bash
clone=/PATH/OF/YOUR/CLONE
deploy=$clone-worktrees/practice-service
env_file=$HOME/.config/beep-practice-service/service.env
hub_dir=/HUB/DATA/DIR
docket_dir=/DOCKET/STATE/DIR
practice() { (cd "$deploy" && op run --env-file="$env_file" -- bun run apps/practice-service/src/bin.ts "$@"); }
```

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
a branch switch elsewhere then cannot change what is running.

On a machine that runs the three older units, follow section 11. It says when to do 2a and 2b.

### 2a. Checkout and environment file

```bash
git -C "$clone" fetch origin main
git -C "$clone" worktree add --detach "$deploy" origin/main
(cd "$deploy" && bun install --frozen-lockfile)
mkdir -p -m 0700 ~/.config/beep-practice-service "$hub_dir"
test -e "$env_file" || install -m 0600 "$deploy/apps/practice-service/deploy/practice-service.env.example" "$env_file"
```

Fill in the environment file with sections 3 and 4, then test it. No output means that every
reference resolves:

```bash
op run --env-file="$env_file" -- true >/dev/null
```

### 2b. The unit

The `sed` command copies the unit file with its `REPLACE_` values filled in:

```bash
mkdir -p ~/.config/systemd/user
sed -e "s|/REPLACE_WITH_CHECKOUT_PATH|$deploy|" -e "s|/REPLACE_WITH_HOME|$HOME|g" \
  -e "s|/REPLACE_WITH_ENV_FILE|$env_file|" -e "s|/REPLACE_WITH_BUN_PATH|$HOME/.local/share/mise/shims/bun|" \
  "$deploy/apps/practice-service/deploy/practice-service.service" > ~/.config/systemd/user/practice-service.service
systemd-analyze --user verify ~/.config/systemd/user/practice-service.service
systemctl --user daemon-reload
systemctl --user enable --now practice-service.service
journalctl --user -u practice-service.service -f
```

The service ends when you log out, unless `loginctl show-user "$USER" -p Linger` says `yes`.

systemd starts the process again after every exit, first after 30 seconds and then more slowly, up to
8 minutes. A start or restart by hand sets the delay back to 30 seconds. It does not start it again
after these:

| Exit code | Meaning | What to do |
| --- | --- | --- |
| 2 | All three loops are switched off. | Switch one on. |
| 4 | Every loop that is switched on has stopped. This code never comes while the hub runs: watch the status file (section 9). | Find each `practice service loop stopped` record in the journal. Check `loop` and `label`, correct the setting or dependency, then restart the service. |
| 78 | The `op` shim has no 1Password credential. | Run `op-doctor`. |

Then run `systemctl --user restart practice-service.service`.

## 3. Settings

All settings come from one environment file that holds 1Password references, not values. The unit
runs the service under `op run --env-file=<file>`. Do not give the file to systemd's
`EnvironmentFile=`: systemd passes each reference through as a literal string, and the loops refuse
it.

- One reference that does not resolve keeps all three loops down. `op run` then ends with 1 and
  systemd keeps trying, each time with new 1Password reads: stop the service until the file is
  right. Keep the lines of a loop you do not use yet commented out.
- After every change, test the file with the last command of 2a, then restart the service.
- A switch is `true` or `false`. With any other value nothing starts.
- Write paths in full. Nothing expands `$HOME` or `~` in this file.
- Each loop reads its own settings. A missing or wrong one stops that loop, is logged once, and
  leaves the others running. Docket intake and the notice need `PRACTICE_REVIEW_HUB_DATA_DIR` too:
  without it the docket loop stops with the label `settings`.
- A certificate thumbprint must be 64 hex digits without colons. A mailbox must not contain `/`,
  `\`, `..`, `%`, `?`, `#` or control characters. A loop refuses anything else, so look at values made
  for the older units before you use them. This check prints `ok` and never the value. The notice has
  the same setting, `PRACTICE_REVIEW_NOTICE_CERT_THUMBPRINT_SHA256`:

```bash
op run --env-file="$env_file" -- sh -c \
  'printf %s "$DOCKET_INTAKE_CERT_THUMBPRINT_SHA256" | grep -qE "^[0-9A-Fa-f]{64}$" && echo ok'
```

## 4. The review hub

`PRACTICE_REVIEW_HUB_DATA_DIR` holds `items.jsonl`, `verdicts.jsonl`, `answers.jsonl` and the
`notice-sent/` directory. Keep the directory: it is the record of what the attorney decided.

**Bearer token.** Other local users can reach the loopback port and forge the login header, so the
hub also requires a token. Create a random one of 32 to 256 characters from letters, digits and
`. _ ~ + / = -` in 1Password, and put its reference in `PRACTICE_REVIEW_HUB_API_TOKEN`. Keep the
token out of command lines, URLs, source control and logs.

**Allowed logins.** `PRACTICE_REVIEW_HUB_ALLOWED_LOGINS` lists tailnet logins, separated by commas.
The match is exact and case-sensitive. The attorney's login is the `LoginName` under `User:` in the
output of `tailscale whois ATTORNEY_DEVICE_IP`.

A login names a Tailscale user, not a device. Every device signed in as that user can record answers
as the attorney, so his device should be the only one of its user. If it is not, invite him as his
own user.

**Tailnet address.** `tailscale serve` ends HTTPS on the workstation's tailnet name and sets
`Tailscale-User-Login` on each request. Look at what is served first: port 443 often belongs to
another service. The first command is needed once per machine:

```bash
sudo tailscale set --operator="$USER"
tailscale serve status
tailscale serve --bg --https=8787 http://127.0.0.1:8787
```

The address is `https://WORKSTATION.TAILNET.ts.net:8787/mcp`. With another `PORT`, change it here and
in section 5. Never use `tailscale funnel` for the hub: it would publish it on the internet. A tailnet
access policy must let the attorney's user reach that port.

## 5. Check the hub

Without a token the hub answers 403, also when the login header is forged:

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X POST http://127.0.0.1:8787/mcp \
  -H 'Tailscale-User-Login: ATTORNEY_LOGIN'
```

With the token it answers. The command takes the token and the first allowed login from the
environment file:

```bash
cat > discover.json <<'EOF'
{"jsonrpc":"2.0","id":1,"method":"server/discover","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{},"io.modelcontextprotocol/clientInfo":{"name":"curl","version":"0.0.0"}}}}
EOF
op run --env-file="$env_file" -- sh -c \
  'printf "Authorization: Bearer %s\n" "$PRACTICE_REVIEW_HUB_API_TOKEN" |
    curl -s http://127.0.0.1:8787/mcp -H @- -H "Tailscale-User-Login: ${PRACTICE_REVIEW_HUB_ALLOWED_LOGINS%%,*}" \
      -H "content-type: application/json" -H "accept: application/json, text/event-stream" \
      -H "MCP-Protocol-Version: 2026-07-28" -H "Mcp-Method: server/discover" --data-binary @discover.json'
```

The answer names `"supportedVersions":["2026-07-28"]` and the server `practice-review-hub`.

If answers repeatedly fail with `store-unavailable` and
`The review store failed to append (AnswerLogError).`, stop the service and
all other writers to `PRACTICE_REVIEW_HUB_DATA_DIR`. Check whether
`answers.jsonl.lock` remains in that directory. A crash can leave the
claim behind. Never remove it based on age. Follow the
[server recovery steps](../../packages/law-practice/server/README.md#recovering-a-verdict-or-answer-writer-claim)
to preserve and reconcile the log before removing an abandoned claim or restarting.

## 6. The daily notice

The notice sends one email from the attorney's mailbox to itself. It holds the count of waiting
questions, never a question, and none is sent when nothing waits. It uses the agent outbox
registration ([outbox registration](m365-agent-outbox-registration.md)). Never use the docket intake
registration here: that one must never be able to send.

Fill in the notice lines of the environment file and set `PRACTICE_SERVICE_NOTICE=true`. The time is
08:30 in `PRACTICE_REVIEW_HUB_TIME_ZONE`. A service that starts after 08:30 sends the notice of that
day if it was not sent yet.

To send it by hand, run `practice notice`. It prints one JSON line whose `status` is `sent`,
`already-sent` or `nothing-waiting`, and works while the service runs.

The notice claims the day in `notice-sent/<YYYY-MM-DD>` before it sends, so a day never gets two
emails. A send that fails keeps the claim, because Microsoft Graph can fail after the message went
out. To send again on the same day:

1. Look in Sent Items for today's "Claude: N questions waiting". If it is there, stop. Delete an
   unsent copy in Drafts.
2. Remove the claim, with the time zone of the environment file, and send again:

   ```bash
   rm "$hub_dir/notice-sent/$(TZ=America/Chicago date +%F)"
   practice notice
   ```

**Answer link, optional.** The email can carry a link that opens Claude Code on the attorney's PC
with the request "Walk me through my waiting review questions."

1. On the PC, make a folder used only for this, with a `CLAUDE.md` that says: read the questions
   with `review_open_items`, go through them one at a time, and record an answer with
   `review_record_answer` only after the attorney picks one.
2. Set `PRACTICE_REVIEW_NOTICE_CLAUDE_FOLDER="C:/Users/USER/Review"`, with forward slashes.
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
   `DOCKET_INTAKE_START_AT`. Test the file with the last command of 2a and the check of section 3: a
   reference that does not resolve would keep the hub from starting too.
3. Run the read-only steps:

   ```bash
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
   practice undo --run RUN_ID --dry-run
   practice undo --run RUN_ID --yes
   ```

7. Set `PRACTICE_SERVICE_DOCKET_INTAKE=true` and restart the service. After the first cycle look at
   the status file (section 9).

`poll` and `undo --yes` need the lock on the state directory. While the docket loop runs, stop the
service first and start it again afterwards. A docket loop that finds the lock held waits for it.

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
   schtasks /create /f /tn beep-hub-token /sc once /st 23:59 /it /tr "powershell.exe -NoProfile -ExecutionPolicy Bypass -File C:\FOLDER\receive-token.ps1 -PipeName $pipe"
   schtasks /run /tn beep-hub-token
   $pipe
   ```

   Go on when the last line of `C:\FOLDER\status-recv.txt` is `listening`. A line that begins with
   `error:` means stop. Then, on the workstation and within three minutes, with the pipe name that
   was printed:

   ```bash
   op read -n 'op://VAULT/ITEM/FIELD' \
     | ssh USER@DEVICE 'powershell -NoProfile -ExecutionPolicy Bypass -File C:\FOLDER\send-token.ps1 -PipeName PIPE'
   ```

   The status file shows the length and the first 12 hex characters of the token's SHA-256. Compare
   them with `op read -n 'op://VAULT/ITEM/FIELD' | sha256sum`, then run
   `schtasks /delete /tn beep-hub-token /f`.
3. Register the hub. Windows PowerShell 5.1 needs the `\"`:

   ```powershell
   claude mcp add-json -s user practice-review-hub '{\"type\":\"http\",\"url\":\"https://WORKSTATION.TAILNET.ts.net:8787/mcp\",\"headersHelper\":\"powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File C:/Users/USER/AppData/Local/beep/practice-review-hub/headers.ps1\"}'
   ```

4. `claude mcp get practice-review-hub` reports `Connected`. Look in `.claude.json` and in the
   PowerShell history file, `(Get-PSReadLineOption).HistorySavePath`: neither may hold the token.

To rotate the token, change the 1Password field, restart the service and repeat step 2. Claude
Desktop's chat cannot reach the hub.

## 9. Watch the service

A stopped loop does not stop the process, so `systemctl status` stays green. Look at two places.

**The status file.** Docket intake writes `status.json` in its state directory after every cycle.
This line prints `true` when all is well. `false` means that the loop has stopped or that the last
good cycle is older than an hour, and somebody must look:

```bash
jq -e '.state == "running" and ((.lastSuccessAt // "1970-01-01T00:00:00Z") | sub("\\.[0-9]+Z$"; "Z") | fromdateiso8601) > now - 3600' "$docket_dir/status.json"
```

- `state` is `running` while the loop polls or tries again, and `stopped` when it does nothing until
  the service restarts. The file still says `running` after the service was stopped: look at its age.
- `lastSuccessAt` is the time of the last good cycle: one that finished and left no message failing.
  A cycle over a large backlog can take more than an hour.
- `consecutiveFailures` counts the cycles in a row that were not good. A restart sets it to 0.
- `label` is the short cause of the last failure:

| Label | Meaning |
| --- | --- |
| `settings` | Stopped. A setting is missing or wrong. The journal says `settings: NAME` for a recognized field, `settings source` if the provider failed, or `settings` if no known name was available. |
| `store: CAUSE` | The state files or the review files could not be used. At the start this stops the loop. |
| `model: CAUSE` | `stopped`: the provider rejected the key. `running`: the provider is out or the credit is used up, and no message is read until it answers. |
| `messages: N still failing` | The cycle finished, but N messages failed and are tried again. A calendar that refuses every write shows here. |
| Another stage, such as `mailbox: CAUSE` | Microsoft Graph failed. |
| `defect` | A program error. Use the timestamp of `docket intake cycle died` to identify the affected cycle. Reproduce it with synthetic inputs under a debugger at the cycle catch point. The journal omits exception text and stacks. |

The journal uses shorter labels than the status file. A stopped docket loop can report
`model: rejected`, the intake stage or the store operation. A hub restart reports `server`
for an unclassified server failure. A failed daily notice reports the mailbox operation,
`store: OPERATION` for a review item store failure, or `delivery`. Other failures may show
`startup`, `defect` or `interrupted`. No label includes a setting value or raw exception.

An outage never stops the loop: it goes on by itself when the provider is back. To start a stopped
loop again, fix the cause and restart the service.

**The journal.** After six hours without a good cycle the service logs one error, `docket intake has
not finished a cycle for six hours`. After a long downtime it can come soon after the start. This
finds it and the other lines that matter, those of the hub and the notice too, which have no status
file:

```bash
journalctl --user -u practice-service.service --since yesterday |
  grep -E 'six hours|loop stopped|could not start|intake waits|cycle failed|cycle died|server ended|notice failed|without the matter lookup'
```

Neither place is an alert, and with the machine or the service off nothing is written at all. Only a
check on another machine can notice that, and this repository has none.

**Entries that say "could not be processed".** A message gets one after three failed attempts about
the mail itself, or after 72 about a provider (six hours at the default interval). At most ten are
written a day. The other messages are tried once a day until they succeed or get their entry, and the
digest lists them as still failing. A message whose calendar entry cannot be written is tried again
without a limit.

## 10. Upgrade

Note the commit that the first command prints. The installed unit and environment file are copies:
make the changes that the last command shows in them by hand.

```bash
git -C "$deploy" rev-parse HEAD
git -C "$deploy" fetch origin main
git --no-pager -C "$deploy" diff HEAD origin/main -- apps/practice-service/deploy
```

Then:

```bash
systemctl --user stop practice-service.service
git -C "$deploy" checkout --detach origin/main
(cd "$deploy" && bun install --frozen-lockfile)
systemctl --user daemon-reload
systemctl --user start practice-service.service
```

To roll back, undo the changes you made by hand in the unit and the environment file, then run the
second block with the noted commit in place of `origin/main`.

## 11. Switch over from the older units

Before this service, three units did the work: `docket-intake.service`,
`practice-review-hub.service` and `practice-review-notice.service` with its timer. The new service
uses the same state files. The old units keep running until step 4.

1. Look up the old values. `hub_dir` is the `--data-dir` of the hub unit. `docket_dir` is the
   directory that holds the `state.json` of docket intake: look for the file itself, not only at the
   old setting. Set the names of the first block of this runbook.

   ```bash
   systemctl --user cat docket-intake.service practice-review-hub.service practice-review-notice.service
   ```

2. Do 2a without its test, and start nothing. The new checkout stands **beside** the old one. Do not
   upgrade the old checkout: the programs of the old units are gone on `main`.
3. Build the new environment file from the old ones:

   | From | Take |
   | --- | --- |
   | `~/.config/beep-docket-intake/service.env` | every `DOCKET_INTAKE_*` line except `DOCKET_INTAKE_REVIEW_HUB_DIR` and `DOCKET_INTAKE_MAX_CONSECUTIVE_FAILURES`, which are gone. Not the model key: section 7 makes a new one |
   | `~/.config/beep-practice-review-hub/hub.env` | `PRACTICE_REVIEW_HUB_API_TOKEN` |
   | `~/.config/beep-practice-review-hub/notice.env` | every `PRACTICE_REVIEW_NOTICE_*` line |
   | `ExecStart=` of the hub unit | `--data-dir`, `--allowed-logins` and `--port` as `PRACTICE_REVIEW_HUB_DATA_DIR`, `PRACTICE_REVIEW_HUB_ALLOWED_LOGINS` and `PORT` |
   | `ExecStart=` of the notice unit | `--time-zone` as `PRACTICE_REVIEW_HUB_TIME_ZONE`, and `--claude-folder`, if it is there, as `PRACTICE_REVIEW_NOTICE_CLAUDE_FOLDER` |

   Write `docket_dir` in full as `DOCKET_INTAKE_STATE_DIR`. `DOCKET_INTAKE_REVIEW_HUB_DIR` must have
   named the same directory as `--data-dir`. Leave docket intake and the notice switched off, and
   the model key commented out. **Go on only when this test ends without an error:**

   ```bash
   op run --env-file="$env_file" -- true >/dev/null
   ```

4. Stop and disable the old units. The second command must say `inactive` or `failed` three times.
   Then copy both state directories:

   ```bash
   systemctl --user disable --now practice-review-notice.timer practice-review-hub.service docket-intake.service
   systemctl --user is-active practice-review-notice.service practice-review-hub.service docket-intake.service
   cp -a "$docket_dir/." "$docket_dir.before-practice-service"
   cp -a "$hub_dir/." "$hub_dir.before-practice-service"
   ```

   Keep the old checkout, the three unit files, the timer and the old environment files as they are.
   The way back needs them.
5. Do 2b only. The environment file stays the one you built, and `tailscale serve` stays as it is.
6. Check the hub with the calls of section 5 and with `claude mcp get practice-review-hub` on the
   attorney's PC.
7. Turn on the notice (section 6). A notice the old timer sent today is not sent again, because the
   claim file is the same.
8. Docket intake comes last, through every step of section 7, and only with the operator's approval.

## 12. The way back

The old units still work on the same files, as long as everything that step 4 of section 11 keeps is
still there. Stop the new service first: two processes must never share port 8787 or the docket state
directory.

```bash
systemctl --user disable --now practice-service.service
systemctl --user enable --now practice-review-hub.service practice-review-notice.timer
```

Then check the hub (section 5). The old programs carry on from the files the new service wrote. Do
not restore the copies of section 11 unless a file is damaged: they lack every answer and write that
came later, and `undo` needs the newest journal.

Leave `docket-intake.service` off. The old program does not check its model key, and with a dead key
it fills the calendar with false entries. It also writes such an entry after three attempts of any
kind. If it must run, prove the key first:

```bash
cd /PATH/OF/THE/OLD/CHECKOUT
op run --env-file="$HOME/.config/beep-docket-intake/service.env" -- bun run apps/docket-intake/src/bin.ts dry-run --max-messages 10
```

Only when `processed` is above 0, `failed` is 0 and no `subject` in `entries` contains `Message could
not be processed`, run `systemctl --user enable --now docket-intake.service` and watch the first
cycle. The old program counts a message that already failed twice under `needsReview`, not `failed`,
so `failed` 0 alone does not prove the key.

When the way back is no longer needed, do section 14 if the machine ran mail tagging. Then remove the
old checkout, units and environment files.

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
`git -C "$clone" worktree remove "$deploy"`.

## 14. Retired: mail tagging

The mail tagging job is deleted. A host that still has its unit must drop the unit before the
checkout it runs from is upgraded or removed, because the program it starts is gone afterwards:

```bash
systemctl --user disable --now practice-mail-tagging.service
rm ~/.config/systemd/user/practice-mail-tagging.service
rm -rf ~/.config/systemd/user/practice-mail-tagging.service.d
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
  env PRACTICE_MAIL_TAGGING_STATE_DIRECTORY=/STATE/DIR \
  bun run apps/practice-mail-tagging/src/bin.ts undo --run RUN_ID --dry-run
```

The command needs the whole environment file, Graph and Box credentials included, and stops on a
missing setting before it reads the ledger. A run that is not in that ledger gives an empty report,
not an error. That checkout still has the mail tagging runbook. Its sections 1 and 4 have the
details.
