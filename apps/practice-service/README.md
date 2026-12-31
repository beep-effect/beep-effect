# @beep/practice-service

The always-on service of a law practice. One process runs three loops:

- **Docket intake** watches one mailbox and puts every deadline that arrives by
  mail on the attorney's calendar as a tentative entry.
- **The review hub** serves the attorney's review queue over MCP on `127.0.0.1`.
- **The daily notice** emails the attorney how many questions wait.

The app only reads the environment, wires the layers and runs the commands. The
intake pipeline is `@beep/law-practice-use-cases/DocketIntake` and its live
adapters are `@beep/law-practice-server/DocketIntake`.

Install, first run, attorney PC, monitoring, upgrades and removal:
[practice service runbook](../../docs/runbooks/practice-service.md). The sample
user unit and environment file are in `deploy/`. Nothing installs them.

## Safety boundaries

Keep the executable body of `src/bin.ts` to one statement, `BunRuntime.runMain(main, { disableErrorReporting: true })`.

- `serve` and `poll` read no message before the model check passed. A rejected key
  stops docket intake; it never becomes a calendar entry. An outage never stops
  the loop: it tries again at the next interval.
- A failing loop never ends another loop, and a stopped loop is logged.
- The names, keys and formats of the files on disk do not change: `state.json`,
  `journal.jsonl`, `state.lock`, `items.jsonl`, `verdicts.jsonl`, `answers.jsonl`
  and `notice-sent/`. Writers also create `verdicts.jsonl.lock` and `answers.jsonl.lock`
  during file appends. Older checkouts must still read the stored rows. Stop all
  writers and reconcile any leftover claims before rollback.
- No docketing dates here. The app derives today's practice day and the 08:30
  time of the daily notice, nothing else.
- Logs and spans carry ids, counts and stage names only. Fixtures are
  synthetic (`*.invalid` hosts, `FIX-0001` style references).
- Never run `serve`, `poll`, `smoke --write`, `undo --yes` or `notice` against a
  live mailbox from an agent session unless the operator asked for that run.

## Commands

Run from the repository root with
`bun run apps/practice-service/src/bin.ts <command>`, under `op run` when the
environment holds `op://` references.

| Command | What it does |
| --- | --- |
| `serve [--interval-minutes <n>] [--since <instant>]` | Runs every loop that is switched on until it is stopped. Prints nothing; it logs. The interval is that of docket intake and defaults to 5. |
| `poll [--since <instant>] [--max-messages <n>]` | One docket cycle: reads new mail, processes it, writes every digest that is owed, and prints its run id and counts. |
| `dry-run [--since <instant>] [--max-messages <n>]` | One full pass that writes nothing, and prints what it would have written. |
| `runs` | Prints one line per run in the write journal, newest first. Calls no provider. |
| `undo --run <runId> [--dry-run] [--yes]` | Takes back one run's writes. Needs `--yes` unless `--dry-run`. `--run latest` picks the newest run. |
| `smoke [--write]` | Read-only check of the mailbox connection. With `--write` it also creates, finds and deletes one test event. |
| `notice --data-dir <dir> --time-zone <zone> [--claude-folder <folder>]` | Sends the notice of today and prints one JSON line whose `status` is `sent`, `already-sent` or `nothing-waiting`. The flags fall back to the variables below. |

- `--since <instant>` (UTC ISO-8601) is where a first run starts reading. It
  overrides `DOCKET_INTAKE_START_AT`. Both only seed the cursor when none is
  saved. Each poll re-reads a two-hour window behind the cursor to catch mail
  that arrives late.
- `--max-messages <n>` processes at most `n` pending messages, oldest first. The
  cursor stops before the first one left, so the next `poll` picks up the rest.
- A digest is a calendar entry, when there was anything to report, and a file
  under `digests/`. Every day that is over gets one, earliest first, at most 62
  per cycle.
- `dry-run` runs both agents and the review loop, so it costs model calls. It
  works on a copy of the real state in `dry-run/`, emptied at the start. The real
  cursor, ledger, journal and lock are never touched, and it can run while the
  service runs.
- `undo` deletes a calendar entry of the run only when every category on it is
  one of `Docket - unverified`, `Docket - needs review`, `Docket - reminder` and
  `Docket - digest`. An entry with no category, with `Docket - verified` or with
  a category of the attorney's own is kept. It takes `Docket - entered` off the
  run's messages, leaves their other categories, and moves the cursor back so a
  later `poll` reads them again. A message a later run marked again is left
  alone. An undo that stopped halfway can be run again. It needs the Graph
  settings, not the model key.

## The three loops

| Loop | Switch | What stops it for good | What it retries |
| --- | --- | --- | --- |
| Review hub | `PRACTICE_SERVICE_REVIEW_HUB`, default `true` | A missing or wrong setting. | A server that cannot start or dies, every 30 seconds. |
| Docket intake | `PRACTICE_SERVICE_DOCKET_INTAKE`, default `false` | A missing or wrong setting, a store that cannot be read at the start, or a model key the provider rejects. | Everything else, at the next interval and without a limit: an outage, used-up credit, a failed cycle, a lock another process holds. |
| Daily notice | `PRACTICE_SERVICE_NOTICE`, default `false` | A missing or wrong setting. | A failed send, on the next day. |

- Each loop reads its own settings. Its failure is logged once and never ends
  another loop. A stopped loop stays stopped until the process starts again.
- `status.json` in the docket state directory holds `state` (`running` or
  `stopped`), `lastSuccessAt`, `consecutiveFailures`, `label` and `changedAt`. A
  good cycle finished and left no message failing, and only a good cycle moves
  `lastSuccessAt`. After six hours without one the service logs one error. A
  service that was stopped leaves `running` behind, so a reader also checks the
  age. Labels and a one-line check: section 9 of the runbook.
- Docket intake asks the model provider whether the key works before it reads
  the first message, and `poll` does the same before its cycle. A rejected key
  stops the loop with nothing written to the mailbox or the calendar. A provider
  that does not answer is a failed cycle. After a cycle that was not good the
  check runs again before the next one.
- A message that fails is tried again in the next cycles. After 3 failed attempts
  about the mail itself, or 72 about a provider, it gets an entry that says it
  could not be processed. At most ten such entries are written a day, so an outage
  cannot flood the calendar. The other messages are tried once a day until one
  succeeds or gets its entry. A message whose calendar entry cannot be written is
  tried again without a limit.
- The notice goes out at 08:30 in `PRACTICE_REVIEW_HUB_TIME_ZONE`. A service that
  starts after 08:30 sends the notice of that day if it was not sent yet. The day
  is claimed in `notice-sent/<YYYY-MM-DD>` before the send, and a failed send
  keeps the claim, so a day never gets two emails.

## Settings

`serve` reads its settings from the environment only.

| Variable | Required | Meaning |
| --- | --- | --- |
| `PRACTICE_SERVICE_REVIEW_HUB` | no | Runs the review hub. Defaults to `true`. |
| `PRACTICE_SERVICE_DOCKET_INTAKE` | no | Runs docket intake. Defaults to `false`. |
| `PRACTICE_SERVICE_NOTICE` | no | Runs the daily notice. Defaults to `false`. |
| `PRACTICE_REVIEW_HUB_DATA_DIR` | for the hub, the notice and docket intake in `serve` | Directory of the review items, answers, verdicts and notice claims. Docket intake stores its questions there. `poll` stores none when it is unset. |
| `PRACTICE_REVIEW_HUB_ALLOWED_LOGINS` | hub | Tailnet logins that may reach the hub, separated by commas. Matched exactly. |
| `PRACTICE_REVIEW_HUB_API_TOKEN` | hub | Bearer token every request must carry, 32 to 256 characters. |
| `PORT` | no | Port of the hub. Defaults to `8787`. |
| `PRACTICE_REVIEW_HUB_TIME_ZONE` | notice | IANA time zone of the 08:30 notice. |
| `PRACTICE_REVIEW_NOTICE_TENANT_ID`, `_CLIENT_ID`, `_CERT_THUMBPRINT_SHA256`, `_CERT_PRIVATE_KEY`, `_MAILBOX` | notice | The agent outbox registration, in the same form as the five docket settings below. |
| `PRACTICE_REVIEW_NOTICE_CLAUDE_FOLDER` | no | Absolute Windows folder on the attorney's PC, with forward slashes. With it the email links to Claude Code there. |
| `DOCKET_INTAKE_TENANT_ID` | docket | Entra tenant id. |
| `DOCKET_INTAKE_CLIENT_ID` | docket | Entra application id. |
| `DOCKET_INTAKE_CERT_THUMBPRINT_SHA256` | docket | SHA-256 thumbprint of the registered certificate: 64 hex digits, no colons. |
| `DOCKET_INTAKE_CERT_PRIVATE_KEY` | docket | Private key of that certificate, in PEM form. Never printed. |
| `DOCKET_INTAKE_MAILBOX` | docket | User id or address of the watched mailbox. |
| `DOCKET_INTAKE_TIME_ZONE` | docket | IANA time zone of the practice, for example `America/Chicago`. |
| `DOCKET_INTAKE_START_AT` | no | UTC ISO-8601 time a first run starts reading from. Defaults to the time of the first start that has every setting. |
| `DOCKET_INTAKE_STATE_DIR` | no | State directory. Defaults to `$XDG_STATE_HOME/beep/docket-intake`, else `~/.local/state/beep/docket-intake`. |
| `DOCKET_INTAKE_REVIEW_NEGATIVES` | no | Whether the secretary also reviews messages the paralegal found nothing in. Defaults to `true`. |
| `DOCKET_INTAKE_REVIEW_MAX_ROUNDS` | no | Review rounds, `1` to `10`, after which an item that was not accepted is flagged. Defaults to `3`. |
| `DOCKET_INTAKE_REVIEW_ACCEPT_THRESHOLD` | no | Confidence score, `0` to `1`, an item needs to be accepted. Defaults to `0.85`. |
| `DOCKET_INTAKE_KG_BUNDLE_DIR` | no | Directory of the practice knowledge-graph bundle for the matter lookup. |
| `DOCKET_INTAKE_DOCKET_SHEET_CSV` | no | CSV export of the attorney's docket sheet to check dates against. |
| `AI_ANTHROPIC_API_KEY` | docket, except `runs`, `undo` and `smoke` | Key for the model both agents use. Make one for this service alone. |
| `AI_ANTHROPIC_MODEL` | no | Model id. Defaults to that of the Anthropic driver. |

The Microsoft 365 settings refuse a value that still is an `op://` reference: start
the service under `op run`.

## Output and exit codes

`poll`, `dry-run`, `runs`, `undo` and `notice` print JSON lines on standard output.
Logs go to standard error. Neither carries the text, sender or subject of a mail
message. A `dry-run` entry carries the subject the service would write on the calendar.

| Command | Line |
| --- | --- |
| `poll` | `runId`, `seen`, `processed`, `entered`, `needsReview`, `notDocket`, `failed`. `failed` counts every message that still fails, tried in this cycle or not. |
| `dry-run` | The same counts, `dryRun: true`, and `entries`: one `{ messageId, kind, category, date, flags, subject }` per entry it would create. |
| `runs` | `runId`, `startedAt`, `eventsCreated`, `eventsAdopted`, `messagesMarked`, and what undos did: `eventsDeleted`, `eventsKept`, `eventsGone`, `messagesUnmarked`, `messagesGone`. |
| `undo` | `runId`, `dryRun`, `deleted`, `kept`, `gone`, `unmarked`, `messagesGone`, `ledgerCleared`, `messagesKept`, `alreadyUndone`. |
| `notice` | `status`, and with `sent` or `already-sent` the day in `sentOn`. `sent` adds the `message` with its count. |

| Code | Meaning |
| --- | --- |
| 0 | The command finished. |
| 1 | It failed. Standard error names the stage and the cause. `serve` also ends with it when a switch is not a boolean. |
| 2 | Refused: `undo` without `--yes` or `--dry-run`, or `serve` with all three loops off. |
| 3 | Microsoft Graph throttled the command. |
| 4 | `serve`: every loop that is switched on has stopped. |

A hub with correct settings never stops, so while it runs `serve` does not end with
4 and a stopped docket loop shows only in `status.json` and the log.

## What is on disk

The formats of these files do not change. An older or newer checkout must be able
to carry on from them.

| Directory | Files |
| --- | --- |
| Docket state directory | `state.json` (cursor and ledger), `journal.jsonl` (every write, for `undo`), `state.lock`, `status.json`, `digests/`, `dry-run/` |
| `PRACTICE_REVIEW_HUB_DATA_DIR` | `items.jsonl`, `verdicts.jsonl`, `answers.jsonl`, `verdicts.jsonl.lock`, `answers.jsonl.lock`, `notice-sent/` |

- One process at a time uses a docket state directory. The docket loop, `poll`
  and `undo --yes` hold `state.lock`, so stop the service before the last two. A
  stale `state.lock` is taken over at the next start.
- The hub never takes over `answers.jsonl.lock` or `verdicts.jsonl.lock` on restart.
  Follow the [recovery procedure](../../packages/law-practice/server/README.md#recovering-a-verdict-or-answer-writer-claim)
  before resuming writes after a crash.
- `journal.jsonl` gets one line per calendar entry created and per message
  marked, after the write succeeded and synced to disk. A cycle that cannot write
  its line stops, rather than leave a write that `undo` cannot find. An entry
  found on the calendar that no line names gets an `event-adopted` line.

## What docket intake writes

1. A paralegal agent decides whether the message carries a deadline or a required
   action with a date, and enters what the message states.
2. A secretary agent reads the source for itself, the attached PDF included, and
   criticises the entry. The paralegal revises or defends what is disputed, for a
   limited number of rounds.
3. The pipeline works out the due date from what the two agents read. It never
   guesses one. When the two dates differ it uses the earlier one and says so.
4. The entry goes on the calendar as an all-day event in a `Docket - *` category,
   with reminders 30, 14, 7 and 1 days before, and the message gets
   `Docket - entered`.

Mail in Sent Items, Drafts and Outbox is ignored. Mail in Junk Email and Deleted
Items is processed, and its entry names the folder. Every entry carries an
idempotency key, so reading a message again creates nothing new. The service never
sends, moves or deletes mail, and it changes no category but its own.

An item is accepted, and its entry marked `[UNVERIFIED]`, only when the automatic
checks pass and the confidence score reaches the threshold. Anything else becomes
one entry in `Docket - needs review`, without reminders, on the earliest date either
agent read, or the day after receipt when neither read one. Nothing on it is
confirmed. Its subject says why:

| Subject starts with | Meaning | What to do |
| --- | --- | --- |
| `[LOW CONFIDENCE]` | The score stayed under the threshold, with no serious objection open. | Read the dates and the matter in the message, and enter the deadline by hand. The body lists what the agents differ on. |
| `[REVIEW LIMIT REACHED]` | A serious objection stayed open, or the agents disagreed on the same field in every round. | Read the listed objection, then the message, and enter the deadline by hand. |
| `[CHECK FAILED]` | A due date does not match the mail date plus the period, lies before the mail date, or is not in the quoted text. | Do not rely on the dates on the entry. Read the source document. |
| `[NEEDS REVIEW]` | No usable date, the agents disagree whether it is a docket item, or the message could not be processed. | Read the message. |

Each of these also becomes a question in the review hub. It names the email by its
subject and links to it. An answer that picks one of the candidate dates moves the
entry to that date.

### Matter lookup

With `DOCKET_INTAKE_KG_BUNDLE_DIR` set, every reference the agents copied from the
message is looked up in the bundle. The service opens `bundle.manifest.json` and
`practice.duckdb` read-only. Without a bundle, or with one that cannot be read, it
logs one line and goes on without the lookup.

| Result | Flag |
| --- | --- |
| One matter with a client | none |
| One matter without a client, or matched on weak evidence | `matter-unverified` |
| Several matters | `matter-ambiguous` |
| No matter owns the number, but documents of some matters cite it | `matter-suggested` |
| Nothing | `matter-not-found` |
| The lookup is unavailable | `matter-lookup-failed` |

### Docket sheet

With `DOCKET_INTAKE_DOCKET_SHEET_CSV` set, each entry is compared with the `Due
Date` and `Final Date` rows of the sheet for the same dockets. The entry goes on the
earliest date, and a difference is flagged `tracked-date-differs`. The sheet can
move an entry earlier and add a flag. It never accepts a flagged item. A sheet that
cannot be read is flagged `tracked-dates-unavailable`. To make the export, save the
sheet as "CSV UTF-8" at that path, and again after each edit: the service reads the
file again when it changes, and never writes to it.
