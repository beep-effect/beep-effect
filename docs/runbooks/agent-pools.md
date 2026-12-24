# Agent pools

## Purpose

Binding pool-order doctrine for token-heavy agent lanes in beep-effect. Orchestrators read
`AGENTS.md` for the rule and this runbook for copy-paste launch recipes, meters, and failure
signatures. Goal B (`beep agent-pool pick`) automates the picker; until then, choose lanes by hand.

## Pool order

[R16](../../goals/agent-pool-doctrine/history/2026-12-16-neon-astra.md) governs every orchestrator, with the Opus pins
from [R17](../../goals/agent-pool-doctrine/history/2026-12-21-opus-5-6.md).
Check `bun run beep accounts status --json` before selection. `availability: "unknown"` means the usage is stale or
could not be read (`reading` says which, and why), never that the plan is used up: retest it before declaring exhaustion.

| Order | Orchestrator | Launch |
| --- | --- | --- |
| 1 | Antigravity, Orchestrator (Neon) | `agy --model gemini-pro-orchestrator-neon -p "<prompt>"` |
| 2 | GPT 6.3 Astra | `codex exec --model gpt-6.3-astra -c 'model_reasoning_effort="medium"' "<prompt>"` |
| 3 | Claude Fable 5.2 | `claude --model claude-fable-5-2 --effort medium` |
| 4 | Claude Opus 5.6 | `claude --model claude-opus-5-6 --effort medium` |

Direct Claude starts on Fable. Native Claude children use Opus medium.
Delegate implementation and proxy Workflow work to Astra medium.
The assigned review panel runs independent `gpt-6.3-astra`, `claude-fable-5-2` and `grok-4.7` sessions at xhigh.
Never substitute aliases or retired models. Cursor and Grok retain their worker roles.

**Junie volume pool (2026-10-14).** JetBrains AI Pro credits are a separate, chronically
unspent pool. While `bun run beep accounts` shows JetBrains credits left in the cycle, route
bounded implementation, exploration and second-opinion review lanes to Junie first (recipe
below). Junie is not a chain step: a quota failure elsewhere still steps the originating chain
down, and a Junie worker never delegates onward.

Keep GPT-6 Luna lightweight routes and Grok 4.7 web research. Junie is a bounded spend-down pool when JetBrains
credits remain, not a fallback; Muse remains opt-in. Historical probes below retain
their dates and results; current recipes use the live declared pins.

Step down only on confirmed quota, availability or unsupported-model failure. Cursor and
grok-build workers never delegate onward: they return a result or blocker to the originating
orchestrator, which owns every cross-provider decision and launch. From a T3 session that launch
is `delegate_task` (or `t3_thread_launch`) with the pinned provider, model and effort from
`orchestrator_capabilities`; the `orchestrate` skill has the procedure. An unfavorable review or an
ordinary code failure is remediated on the same route. Only existing subscriptions and
explicitly authorized API billing are used; when a chain is exhausted, report the concrete
blockers and hold the dependent work. Every route may implement, explore, research, and review
(goal admission reviews included) under the same reviewer separation, source-bound evidence,
and acceptance gates.

## Meters

### T3 Code HTTP usage limits

Run the server on the same host as the T3 **server**. Keep the accounts screen
running in a separate terminal, or refresh with `bun run beep accounts status`.
The endpoint rereads the Palantiri snapshot on each request and never polls a provider.

Generate a dedicated random token of at least 32 printable ASCII characters without
spaces in 1Password. The server rejects unresolved `op://` references. Replace the example with
the field that holds it. Keep only the reference in the shell.

```sh
BEEP_ACCOUNTS_T3_KEY='op://Agent/Account quotas/token' \
  op run -- bun run beep accounts serve --t3 --port 18518 --max-age 420
```

In T3, find **Usage providers** and choose **Add HTTP source**.
Set **Endpoint URL** to `http://127.0.0.1:18518/usage` and **Label (optional)** to **Local accounts**.
For **Bearer token (optional)**, choose the environment's configured 1Password secret provider
and enter the same `op://Agent/Account quotas/token` reference. If the provider
is missing, enable secret references and configure 1Password in that environment
first. A reference entered as a literal token will fail authentication.

The defaults are loopback port 18518 and a 420-second age limit. T3 displays
provider ordinals such as `claude #1` with an absolute UTC timestamp. These
rows are display-only. Ordinals can change when logins change and do not identify
a T3 provider instance. The version 1 response includes snapshot `generatedAt`
and `ageMs`, plus `asOf` and `ageMs` per account. The oldest included observation
sets the timestamp, including retained and borrowed readings. Failed, future or
expired readings are omitted. A missing or unreadable snapshot, an expired or
future snapshot, or no usable windows returns HTTP 503. For a decoded snapshot,
the 503 body still reports its timestamp and age with an empty account list.
A projection failure returns HTTP 500 and a read exceeding eight seconds returns
HTTP 504. T3 shows a source error on failure. Missing or incorrect credentials return HTTP 401.

### Opus

`bun run beep accounts` opens a live screen of every Claude, Codex, Muse Code, Grok Build, and Kimi
Code account the local proxy holds a login for: one table per provider, each ranked on its own, re-polled every
60 seconds (`--every <seconds>`, at least 15; `r` polls now, `q` quits). Each account updates when it
answers, and the title line names the providers still waited for. Inside the Claude and Codex
panels the account to use next carries `▶`, and the panel title says whether to stay on the account
the CLI is signed in to (`●`, read from the Claude and Codex CLIs' own config files) or switch.
Ranking: ready accounts first, then those of unknown quota, then the used-up ones; a week already running down before an untouched one, whose quota
cannot expire while it waits (an unused Claude week counts as running down, because it resets at a
fixed time); then weekly percent left per hour until reset, times the size of the plan, so 30% of a
Pro 500 week outranks 91% of a Plus week. The sizes are in `AccountsPlan.logic.ts`; update them when a
provider changes a plan. Every percentage means
quota left. Each account has one line: the week or billing cycle, the session, each model limit, the next
reset, and when the figures were read. A second line marked `!` appears only for something to act on: a
full session, a limit reset expiring within 48 hours, credits expiring within a week, a failed read, or
an account without a live source. A used-up account also shows its spare limit resets and credits (Claude
cloud session credits, metered under Cloud below; ChatGPT credits). `--json` has the plan and every balance.
A poll that fails keeps the account's last good reading, marked with its age. A reading over seven
minutes old, or from before one of its windows reset, ranks as `unknown`; the board keeps its figures in
place, dimmed, with the age in amber. Its unused limit
resets are unknown once a window has reset since they were counted, or when T3 Code could not check
them. A reading over a week old shows only its age and plan. A plan T3 Code runs on a
sign-in that reports no usage, such as a Claude setup token or a ChatGPT connection, shows as
`unreadable`, as does an Antigravity login T3 Code has not read; all can still take work. `bun run beep accounts
status` prints the same board once; `--json` emits the `accounts-status/v3` report (one group per
provider). Muse reports no windows while its five-hour window is idle. Kimi Code shows its
five-hour window as the session, the monthly total as the cycle, the monthly coding limit as a
cycle scoped to `coding`, the legacy seven-day limit as the week when a plan has one, the Extra
Usage wallet as a credit balance, and the membership tier (Pro, Plus, ...) as the plan; the CLI,
the desktop app, and the proxy login share that one quota. Admit the login with
`cli-proxy-api --kimi-ai-login` (`--kimi-login` for a kimi.com account): the proxy refreshes the
fifteen-minute access token ahead of expiry, and nothing reads the Kimi CLI's own credential file,
whose refresh token rotates on every refresh. Cursor is not polled (D17):
the SuperGrok Heavy panel shows `accounts-snapshot/v1` files that a local collector leaves in
`$HOME/.local/state/beep/accounts/` (`BEEP_ACCOUNTS_SNAPSHOT_DIR` overrides), each with its age; a
snapshot over seven minutes old ranks as `unknown` and keeps its last figures. It only reads the proxy's
stored logins under `$HOME/.cli-proxy-api`; an account appears once it is signed in to the proxy,
and one whose login the provider rejects shows as
`needs login`. The usage endpoints are undocumented and can change without notice, so inside a
running lane the signal is still the request itself. A delegation that fails with `rate_limit_error` ("This request would exceed your
account's rate limit") marks the Opus pool below floor for the session: finish what is already
running and report exhausted routes to the orchestrator.
`claude` shows the live windows with `/usage`.

Claude, Codex, Cursor and Antigravity usage also comes from T3's `t3-usage-snapshot/v1` files in
`usage/instances` under T3's userdata directory (override with `BEEP_T3_USAGE_DIR`). T3 rewrites them
about every five minutes, but only while one of its windows is in use. When one of its readings is over
five minutes old, the board and `accounts status` therefore run `t3 usage limits --refresh` on the default
directory; T3 keeps its own five-minute limit on Claude. A T3 build without that flag, or a server that is
not running, leaves the readings as they are, and the board says so once one is too old to rank. Set each
`claudePlans[].email` to match the statusline label when T3 omits the email. A Claude instance on a
custom API endpoint gets no row, because the proxy's accounts have their own.
The freshest reading wins. Fable has its own weekly limit alongside the all-models limit.
`instances` maps existing instance IDs to optional `displayName` and `usageAccess`
(`allowed` or `denied`). Enrolling Claude and Codex enables usage by default.
ACP drivers only accept the name. Check missing instances with `pool plan` and drift with `pool status`.

The report's `apiCredits` section uses the private pool manifest. On each Console or enabled OpenAI
entry, set `adminKeyRef` and a nonempty `grants` list. Give each grant a USD `amount`, an ISO `grantedAt`, and an ISO
`expiresAt` or `monthly: true`. Recurring grants with an expiry repeat both calendar dates in UTC.
The total includes active grants only. Subtract spend once from the earliest active start through now
and show the nearest expiry. Each OpenAI entry can supply its own `customModels`. Configure `venice.keyRef` and
`venice.monthlyAmount` for a measured bundle, and `gemini.monthlyAmount` for a configured cap.
Use a read-only or usage-scoped `adminKeyRef` for cost reports. OpenAI supports Read only admin keys.
Only the local status host receives billing keys. Remote enrollment removes previously staged billing
keys and keeps the Console and OpenAI inference keys. Token capture stages billing keys locally.
Status reads only the corresponding local billing key files and reuses readings for 15 minutes.
Failed refreshes retain the last good balance and its observation time.

### Codex

The Codex app-server protocol exposes `account/rateLimits/read` and
`account/rateLimits/updated` (confirmed from `codex app-server generate-json-schema`,
2026-09-16). Stdin must stay open; on this workstation the reply arrived in under 40 s, so
hold stdin for about 40 s.

```sh
( printf '%s\n' '{"id":1,"method":"initialize","params":{"clientInfo":{"name":"beep-probe","version":"0.0.1"}}}'
  sleep 1; printf '%s\n' '{"method":"initialized"}'
  sleep 1; printf '%s\n' '{"id":2,"method":"account/rateLimits/read","params":null}'
  sleep 40 ) | timeout 50 codex app-server 2>/dev/null \
  | jq -c 'select(.id==2) | .result | {ordinaryUsageAllowed, used: .rateLimits.primary.usedPercent, resetsAt: .rateLimits.primary.resetsAt}'
```

**Field meanings:**

| Field | Meaning |
| --- | --- |
| `ordinaryUsageAllowed` | Boolean gate. `null` means unavailable — do not infer availability from percentages alone. |
| `rateLimits.primary.usedPercent` | Primary window consumption (0–100). Codex is at or below the floor when `usedPercent` ≥ 95. Confirm exhaustion before moving the orchestrator to Fable. |
| `rateLimits.primary.resetsAt` | ISO timestamp when the primary window resets. |
| `rateLimits.primary.windowDurationMins` | Window length in minutes (CLI account: 10080 = weekly). |
| `rateLimits.secondary` | Secondary window with the same shape when present. |
| `rateLimitsByLimitId` | Per-alias limits keyed by quota id (this workstation: `codex`, `codex_bengalfox`). |

The picker (Goal B) evaluates the union: CLI account via the probe above; proxy accounts via
CLIProxyAPI management API when it exposes quota, else probe fallback (D8).

### Cursor

**Cursor admission.** Check the target bucket before launching. Hold the worker when less than 5% remains. Ordinary code
failures and unfavorable reviews never move a lane. No official per-account usage endpoint exists for individual Ultra.
Team Admin API routes (`/teams/spend`, `/teams/daily-usage-data`) are team-scoped. `cursor-agent
about`/`status` carry no usage. stream-json emits no usage or rate-limit events
(https://cursor.com/docs/cli/reference/output-format).

**Limit signature.** A lane that exits nonzero with `Total usage limit reached` (user-reported
wording, unpublished — match loosely, never as an exact literal) or kin quota wording in
stderr, and no terminal `type=="result" && subtype=="success"` line in the NDJSON
capture, marks the Cursor pool below floor for the session (D7, D17). On-demand disabled → hard
stop; no quality downgrade (https://cursor.com/help/account-and-billing/overages).

**Human meter.** The Cursor dashboard Usage tab (CSV export) is the operator-facing meter.
Hold Cursor lanes when the target bucket shows less than 5% remaining (human dashboard check,
D7/D17); check the bucket bars before admitting Cursor-bucket lanes (see Seat map).

**No scraper.** Community meters call private `api2.cursor.sh` ConnectRPC endpoints or reuse
dashboard cookies. Cursor staff (Dean Rie, 2026-08-10) classed that with unofficial proxies:
"can trigger abuse enforcement, up to and including an account ban"
(https://forum.cursor.com/t/does-using-oh-my-pi-s-cursor-provider-or-an-openai-compatible-proxy-to-the-same-endpoints-violate-cursor-s-tos/167778).
Do not ship a usage scraper in this public repo (D17).

### Cloud (Claude cloud session credit)

The fourth meter (packet `goals/cloud-agent-readiness`, SPEC D6). It changes no pool order:
it only says which surface a Claude lane should run on while promotional cloud credit lasts.
VM setup, network and MCP expectations live in
[cloud environments](./cloud-environments.md).

Source of record: the Claude Help Center article
[Cloud sessions bonus credit promotion](https://support.claude.com/en/articles/17152539-cloud-sessions-bonus-credit-promotion)
(read 2026-11-02; the page carries no exact update date). Re-read it before relying on any line
below; the article wins on conflict.

| Item | Rule |
| --- | --- |
| Eligible accounts | Individual Pro and Max subscriptions active when the promotion started, signed in with a claude.ai account, **and** holding the credit: either claimed by October 7, 2026, 11:59 PM PT (banner, `/claim-credit` or the claim page) or granted automatically. An eligible account that neither claimed in time nor was auto-granted has no credit. Team, Enterprise, trial, past-due, Bedrock, Vertex AI and API-key authentication are excluded. |
| Eligible work | Cloud sessions only, started from web, desktop, CLI or mobile. |
| Excluded work | Projects, Routines, Remote Control sessions (they run locally), chat, Cowork, and any Claude use outside a cloud session. Do not count those against the credit. |
| Order of spend | Once claimed or granted, the bonus applies automatically when a cloud session starts and is spent first. While it lasts, cloud usage does not count toward the plan's usage limits; after it runs out, cloud sessions count against those limits like local sessions. |
| Weekly-limit banner | A weekly-limit banner **alone** is not enough to hold a cloud lane for quota. Grounding: the article says that while credit remains, cloud session usage is paid for by the credit and does not count toward the plan's usage limits, so a plan-limit banner does not show the credit is spent. Treat a lane as quota-blocked only on an actual quota or rate-limit refusal from the session, attributed as such; it then steps down the orchestrator chain like any other quota failure. A refusal does not prove the bonus is exhausted, and this row waives no other admission gate (see Admission). |
| Usage credits (paid) | Not needed for the bonus. Keep paid usage credits off, keep auto-reload off, and make no purchase, reload, plan change or billing change to extend cloud work: those are operator money decisions (`AGENTS.md` Autonomy). On Pro, selecting Fable requires usage credits, so a Pro-account cloud lane runs `claude-opus-5-6`. |
| Expiry | November 4, 2026, 11:59 PM PT, which is `2026-11-05T07:59Z` (PST, after daylight time ended November 1). Unused credit is not stated to carry over; plan for none. |

**Reading the meter.** The balance and expiry are account state, never repo state. The
operator reads them from the account's usage settings; `bun run beep accounts` shows the
cloud-credit balance with its expiry on the Claude detail line when the proxy login reports it.
Never record per-account balances, account emails, session ids or private handoff contents in
this public repo; packet notes cite this runbook and the public article instead.

**Admission.** The credit is a reason to prefer the cloud surface, never a reason to admit a
lane. Every other gate still applies: lane ownership and task boundaries, a working environment
setup (a failed setup script is fixed first), the data and secret boundaries (no secrets or
private corpora in the VM), and required capabilities the VM lacks (systemd user bus, recorded
QA, the workstation-only MCP servers in the cloud runbook's MCP table). Prefer a cloud session
only when the account shows a **positive, unexpired promotional balance** and the bounded Claude
lane clears those gates. If the balance is absent (never claimed or granted), zero, expired or
confirmed spent, do not prefer cloud: cloud work is then ordinary plan usage, ordinary admission
and the Opus meter above govern, and every other gate above still applies.

### Console API credits (included with each subscription)

Each operator Claude subscription is granted promotional Console API credit ("API credit
(Ultra)", $200) in that account's own Console org. Each grant carries its own short expiry,
shown on the org's Console billing page under Promotional credits; read it there before each
launch, because grant dates are account state, never repo state. Unused credit is lost, so
spend it inside that window. The credit is
separate from paid usage credits (`/usage-credits`, formerly `/extra-usage`), which bill the
subscription and are not funded by it.

The grant's "Applies to" list (Agent SDK, API, Batch API, Playground, Managed Agents) is
enforced per product. Verified 2026-12-05 against an org with a $0.00 purchased balance:

| Route | Result |
| --- | --- |
| Interactive Claude Code on the org's key | Refused: "Credit balance too low · Add funds" |
| Headless `claude -p` on the org's key (Haiku and Opus 5.5) | Accepted |
| Grok Build on the Messages API (`grokc`) | Accepted, tool calls included |
| OpenCode with the `anthropic` provider (`opencode-credits`) | Accepted |

Three workstation launchers (in the workstation user bin directory, not tracked here) take
the org as their first argument (`pm`, `oip`, `gmail` or `krieg`) and pass the rest through:

- **`grokc <account>`**: the interactive route. Grok Build with an isolated `GROK_HOME`
  whose config defines one provider (`base_url = "https://api.anthropic.com/v1"`,
  `api_backend = "messages"`, the `x-api-key` header read from `ANTHROPIC_API_KEY` through
  `env_http_headers`, `anthropic-version: 2023-06-01`) and the Opus 5.6 and 5.5, Sonnet 5.5,
  Haiku 5.5 and Fable 5.2 models, Opus 5.6 by default. It does not use CLIProxyAPI, which holds no Claude
  credential.
- **`opencode-credits <account>`**: OpenCode with `ANTHROPIC_API_KEY` set, for example
  `opencode-credits krieg run -m anthropic/claude-opus-5-6 "<prompt>"`.
- **`claude-credits <account> -p ...`**: headless Claude Code through
  `--settings '{"apiKeyHelper":"op read <ref>"}'`. The `-p` init event reports
  `apiKeySource: "apiKeyHelper"`.

Each launcher reads the key through `op` and clears `ANTHROPIC_AUTH_TOKEN` and
`ANTHROPIC_BASE_URL` first; the auth token outranks an API key in
[Claude Code's credential precedence](https://code.claude.com/docs/en/authentication#authentication-precedence).
The keys are `API_CREDENTIAL` items in the `BEEP_SECRETS` vault, field `credential`; the
account-to-item mapping lives in the workstation launchers, not in this repository.

- **Admission:** the org's Console billing page shows a positive, unexpired promotional grant
  and a purchased balance of $0.00. Console spends promotional credit first and purchased
  credit after it, so an org holding purchased credit would keep billing past the grant; do
  not launch on such an org.
- **When:** a credit lane is a separate spend-down pool, like Junie, outside the orchestrator chain. The orchestrator
  may also open a bounded credit lane while a grant is admitted, typically after a
  weekly-limit refusal or to use a grant before it expires. Every subagent of a launcher
  session bills the same org at API list price, so keep fan-out small.
- **Side effect:** an API-key Claude Code session loads no claude.ai connectors.
- **Money:** keep Console auto-reload off and `/usage-credits` off (they bill the
  subscription, not the Console org). The lane ends when the grant is exhausted or expires,
  which with a $0.00 purchased balance shows as a "Credit balance too low" refusal. Never add
  funds to continue it.
- **Back to the subscription:** start plain `claude`. The launchers persist nothing.

## Seat map

Ultra meters API-list-price dollars in two buckets
(https://cursor.com/docs/models-and-pricing,
https://cursor.com/help/models-and-usage/usage-limits):

| Tier | Primary | Fallback | Bucket | Input / output ($/1M) |
| --- | --- | --- | --- | --- |
| Volume implementation | `composer-2.5` | — | Cursor Models | $0.50 / $2.50 |
| Fallback (policy 2026-10-01, id 2026-12-21) | `claude-opus-5-6-medium` | — | Other Models | Opus 5.6 list price |
| Review / adversarial | `claude-opus-5-6-high` | — | Other Models | Opus 5.6 list price |
| Lightweight mechanical | `composer-2.5` | — | Cursor Models | $0.50 / $2.50 |

A seat has no fallback model of its own. When a primary fails on quota, availability or an
unsupported model, the originating orchestrator steps down its chain in [Pool order](#pool-order).
`cursor-agent --list-models` still lists older ids such as `gpt-5.6-sol` and `grok-4.6`; a listed
id is not an approved one, and the superseded families below are never picked as a replacement.

Manifest projection of the Cursor seats (tool-owned block):

<!-- beep-models:begin cursor-seats -->
| Role | Surface | Model | Effort |
| --- | --- | --- | --- |
| fallback.cursor | cursor-seat | `claude-opus-5-6-medium` | — |
| cursor.volume | cursor-seat | `composer-2.5` | — |
| cursor.review | cursor-seat | `claude-opus-5-6-high` | — |
| cursor.mechanical | cursor-seat | `composer-2.5` | — |

superseded: claude-opus-5-5-medium, claude-opus-5-5-high, gpt-6.2-sol, gpt-6.2-astra, claude-fable-5-1, gpt-6.1-sol, gpt-6-astra, gpt-5.6-sol, gpt-6-sol, grok-4.6, gpt-5.6-luna, claude-opus-5, claude-opus-5-thinking-high, muse-spark-1.3, grok-4.5, gpt-5.4, gpt-5.4-mini
<!-- beep-models:end cursor-seats -->

**Never list (D16, D18):** any `-fast` id (`composer-2.5-fast` is 6× input), `auto`, `kimi-k3-*`,
`claude-fable-5-1-*` — on any Cursor lane, volume or review. Always pin the non-fast id
(https://cursor.com/docs/models-and-pricing).

**Spill warning (D7, D16).** Cursor Models drains first, then spills into Other Models; Other
never drains Cursor Models (https://forum.cursor.com/t/possible-bug-in-cursor-token-statistics-other-models-disabled-after-grok-quota-exhausted/169032/5).
Stop Cursor-bucket lanes before the Cursor Models bar hits 100% or the review pool disappears
too. Ultra Other Models allowance is about $400/mo API-list-price
(https://forum.cursor.com/t/how-much-usage-is-available-on-the-200-subscription/163309).

**ZDR note (D11).** Most Cursor seats are ZDR. Fable 5 / 5.1 are NO ZDR — Anthropic retains I/O
~30 days for harm prevention regardless of Privacy Mode
(https://cursor.com/docs/models/claude-fable-5-1). Fable seats are excluded from lanes (D16, D18);
the retention fact is recorded because nothing from the out-of-repo corpus, client documents, or
secrets may enter any Cursor lane prompt.

## Compute profiles

`bun run beep compute profile` resolves the host's profile from the process memory ceiling: the
tighter of the cgroup limit and installed memory. A ceiling below the admission envelope (20 GiB
by default) is `worker`; anything else is `workstation`. `BEEP_COMPUTE_PROFILE=worker` may tighten
the probe; it can never loosen it to `workstation`. Hosted runners are posture `hosted` and never
resolve a compute profile (D5). Goal packet: `goals/compute-profile-gate-routing/`.

| Host | Installed memory | cgroup ceiling | Profile | Source |
| --- | --- | --- | --- | --- |
| DankStation | 125 GiB | uncapped | `workstation` | measured |
| dankserver worker slice | 15 GiB | 7 GiB `memory.high` / 8 GiB `memory.max` on `user-1001.slice` | `worker` | measured 2026-11-07; probe `ceilingGib: 7`, `source: probe` 2026-11-13 |
| beep-worker | unmeasured | unmeasured | unmeasured | run `bun run beep compute profile --json` on the host and record it here |
| tom-pc-1-wsl | unmeasured | unmeasured | unmeasured | run `bun run beep compute profile --json` on the host and record it here |
| hosted runners | n/a | n/a | posture `hosted`, never a profile (D5) | — |

dankserver evidence for the hosted-only routes: on 2026-11-07 the schema-catalog pre-commit hook
held 4.18 GB RSS inside the 7 GiB slice (`RESEARCH.md` of the archived exploration,
<https://github.com/beep-effect/beep-effect-goals-archive/tree/main/explorations/compute-profile-gate-routing>).
On 2026-11-08 a T3 thread ran `yeet final-check` there; its `cheap-gates` step
(`beep laws effect-imports --check`) held 4.97 GB in the slice for more than 100 minutes and
stalled `t3 serve`.

Gate routes (D6). The table in `packages/tooling/tool/cli/src/internal/repo-run/GateRoute.schemas.ts`
is the truth; this copy is rendered by hand from it.

| Gate | `workstation` | `worker` | Hosted check run |
| --- | --- | --- | --- |
| `expectation-rewrite` | local | local | — |
| `cheap-gates` | local | hosted-only | `Repo Sanity` |
| `lint-policy` | local | hosted-only | `Heavy / Lint Policy` |
| `lint` | local | local | — |
| `repo-sanity` | local | local | — |
| `check` | local | hosted-only | `Heavy / Check` |
| `docgen` | local | hosted-only | `Heavy / Docgen` |
| `fallow` | local | hosted-only | `Fallow Advisory Envelopes` |
| `coverage` | local | hosted-only | `Heavy / Coverage Regression` |
| `effect-vitest-files` | local | local | part of `Heavy / Lint Policy` |
| `hook:schema-catalog` | local | hosted-only | `Repo Sanity` |
| `hook:instrumentation-catalog` | local | hosted-only | `Repo Sanity` |

`effect-vitest-files` is `bun run beep lint effect-vitest --files <path>` (repeatable): the
effect-vitest pass of Lint Policy over the named files only, compared with their own baseline rows,
with no repository scan. On `worker`, `yeet final-check` runs it inside the `lint` gate over the
diff's files in the effect-vitest scope, so a test-file finding shows up before hosted CI instead of
one hosted round trip later (36 minutes on 2026-11-13). It does not replace the test-file type
check, which stays with hosted `Heavy / Check` and `Heavy / Lint Policy`.

### Forced gates on a worker

`yeet final-check --force-local` on `worker` either runs a forced gate to completion one task at a
time (concurrency 1), and the receipt records `forceLocal: true`, or refuses it. A gate whose
measured run did not complete inside dankserver's 7 GiB slice, or that has no measured worker
budget, is refused: final-check prints the measurement and where it is recorded, tells you to push
with `bun run beep yeet open --body-file <md>` and let hosted CI prove it, and skips the gate with
the reason `compute-profile=worker`. Refusing is the correct result on a 7 GiB slice. A run that
forced nothing writes `forceLocal: false`. The table in `GateRoute.schemas.ts`
(`workerForcedRouteTable`) is the truth; the decision of 2026-11-13 ("A forced gate on a worker
completes serially inside its measured budget or refuses with the reason") records why. Figures
come only from `goals/compute-profile-gate-routing/research/2026-11-13-worker-host-acceptance.md`
(first run), its `-repeat.md` sibling (repeat run) and the 2026-11-08 repo-sanity decision.

| Gate | `--force-local` on `worker` | Measured on dankserver |
| --- | --- | --- |
| `coverage` | runs when the affected plan selects the diff's own packages: prebuild, shards and the Turbo graph all at `--concurrency=1`, and final-check names the packages it will measure. Refused when the plan falls back to the whole workspace or cannot be read | repeat run: the prebuild still ran `turbo run build --concurrency=4` and was stopped at 565 s at 2.15 GB (fixed: the prebuild and shard group now follow `--concurrency=1`). No completed forced run yet |
| `fallow` | refused | repeat run: serial, its first sub-lane `fallow:audit:check` (204 packages) held a 2G-capped scope at its ceiling, 2.15 GB aggregate, until slice pressure passed 15 at 523 s. First run: three abreast reached 3.06 GB and gave no result in 29.5 minutes under a 3 GiB cap |
| `check` | refused | first run: the `@beep/repo-cli` test type-check's `tsc` held 2.59 GB for one process and gave no result in 30 minutes under a 3 GiB cap |
| `lint-policy` | refused | owns that test-file type check (2.59 GB, above); the full `lint effect-vitest` scan reached 2.24 GB before a pressure watchdog stopped it |
| `cheap-gates` | refused | its whole-repo schema catalog scan held 5.2 GB of the 7 GiB slice for 25 minutes (2026-11-08 decision) |
| `repo-sanity` | changeset status only; the full lane is refused | the full lane runs the same 5.2 GB scan; the narrowed worker final-check peaked at 600–609 MB |
| `docgen` | refused | no measured worker budget |

Run a forced gate the way the acceptance run did, inside a capped scope, so a misjudged budget
throttles the scope instead of the slice that hosts `t3 serve`:

```sh
systemd-run --user --scope -q -p MemoryHigh=2G -p MemoryMax=3G -p MemorySwapMax=0 \
  bun run beep yeet final-check --force-local --gates coverage
```

A `--gates` run writes an incomplete receipt to a file of its own,
`.beep/yeet/final-check/subsets/<head>/<ulid>.json`, which never admits `yeet ready`. It leaves
the head receipt `.beep/yeet/final-check/<head>.json` as it was, and a later `--gates` run on the
same head adds another file, so a forced run's receipt survives the refusal run after it. If the
head has no complete passing receipt yet, run the plain `yeet final-check` on it.

### Hosted catalog regeneration

On `worker`, both catalog hooks are skipped and `yeet open` labels the PR `compute-profile-worker`.
The `Catalog Regeneration` workflow (`.github/workflows/catalog-regeneration.yml`) runs on the
`labeled`, `synchronize` and `reopened` events of a same-repository draft with that label. Its
first job regenerates the shards over the PR diff with a read-only token and no secret; its second
job pushes the shard diff with an installation token of the `beep-knowledge-mint` GitHub App,
minted in the step before the push with `contents: write` only. An App push starts the follow-up
workflows like a lane push; a `github.token` push would leave them all `action_required`, so
without the App credential the push job fails closed and says why in its summary.

It covers every push the lane makes while the PR is a draft with the label, a merge of `main`
included: the merge push re-runs the job on the merged head and it pushes any drift. It never runs
after `yeet ready`, because a bot push would move the verdict head and restart the review window.
When `main` changes the same shard after the flip, `yeet open` and `yeet ready` refuse the stale
base, the lane merges `main`, and hosted `Repo Sanity` proves the merged shards. Git merges
generated files line by line, so a clean merge is not proof; if `Repo Sanity` reds on a catalog
shard, move the PR back to draft (`gh pr ready <n> --undo`), remove and reapply the `compute-profile-worker` label so the `labeled` event
regenerates, wait for hosted green and run `yeet ready` again.

### dankserver host-owner steps

Two host defects from the 2026-11-13 acceptance run that only the host owner fixes; the repository
changes nothing on a host.

1. Remove the interim `lefthook-local.yml` from the dankserver primary clone and its line in
   `.git/info/exclude`. It sets `skip: true` on `schema-catalog` and `instrumentation-catalog`,
   which the profile skip (#2959) now does on its own; its own comment says to remove it once the
   profile skip lands. `LEFTHOOK_VERBOSE=1 git commit` in a lane of that clone should still report
   both catalog commands skipped "by condition".
2. Give each worker account a git identity (`git config --global user.name` and `user.email`, the
   identity that account commits as). Without it a commit fails with `empty ident name` and needs
   `GIT_AUTHOR_*` and `GIT_COMMITTER_*` set by hand.

The `gh` wrapper's `op://` reference may name its 1Password item with spaces since P3; names with
other characters than letters, digits, `-`, `_`, `.` and spaces still need the item's ID.

## Cursor lane recipe v2

Canonical headless volume lane (D12, D13). Capture to `<lane>.ndjson` and `<lane>.stderr`.

**Auth.** One-time `cursor-agent login` on the workstation (the current setup), or
`export CURSOR_API_KEY=…` for CI. Never pass `--api-key` on argv: it is visible in `ps`
(https://cursor.com/docs/cli/reference/authentication).

```bash
LANE=/abs/path/to/captures/run   # one placeholder: <lane> below is $LANE
timeout 15m \
  cursor-agent -p \
    --trust \
    --force \
    --sandbox enabled \
    --workspace /abs/path/to/beep-effect \
    --model 'composer-2.5' \
    --output-format stream-json \
    "Implement <bounded change>. Do not run git. Do not commit, push, or edit .git/. You may read files and run tests. Stop after the diff is in the worktree." \
    </dev/null \
  > "$LANE.ndjson" 2> "$LANE.stderr"
```

**Success rule:** exit code 0 **and** at least one NDJSON line with `type=="result"` and
`subtype=="success"`. Fail on nonzero exit or missing result line
(https://cursor.com/docs/cli/reference/output-format).

**Flags deliberately omitted:**

| Omitted | Why |
| --- | --- |
| `--stream-partial-output` | Assistant text double-counted without timestamp/model_call_id filter. |
| `--worktree` | Forks under `~/.cursor/worktrees/`; GC at 25 per machine. |
| `--approve-mcps` | Headless waits on slow stdio MCP servers. |
| `--mode plan` | CI runs 5–6 min, exit 0, no usable output. |
| `cursor-agent worker` / Cloud Agents API | Same pools plus infra; Aug–Sep 2026 stuck-run class (D6). |

**Prompt contract:** bounded scope; no git, commit, push, or `.git/` edits; write files early
and refine in place; orchestrator stages by name — the lane does not run `git` even though the
binary is not sandbox-blocked (D21).

### jq cookbook

Assume capture file `run.ndjson`. Ignore unknown fields.

```bash
# session id + init metadata
jq -r 'select(.type=="system" and .subtype=="init")
  | "session=\(.session_id) model=\(.model) key=\(.apiKeySource) perm=\(.permissionMode) cwd=\(.cwd)"' run.ndjson

# final assistant text (prefer over concatenating assistant events)
jq -r 'select(.type=="result" and .subtype=="success") | .result' run.ndjson

# commands run (generic function-form tools incl. shell)
jq -c 'select(.type=="tool_call" and .tool_call.function)
  | {subtype, call_id, name: .tool_call.function.name, arguments: .tool_call.function.arguments}' run.ndjson

# D13-style command extraction (also try nested "command" keys)
jq -c 'select(.type=="tool_call") | .. | objects | select(has("command")) | {command}' run.ndjson

# files written (completed)
jq -c 'select(.type=="tool_call" and .subtype=="completed" and .tool_call.writeToolCall)
  | {call_id, path: .tool_call.writeToolCall.result.success.path,
     lines: .tool_call.writeToolCall.result.success.linesCreated,
     bytes: .tool_call.writeToolCall.result.success.fileSize}' run.ndjson

# success check + session_id from result
jq -r 'select(.type=="result") | "subtype=\(.subtype) err=\(.is_error) session=\(.session_id) req=\(.request_id // "")"' run.ndjson
```

Source: https://cursor.com/docs/cli/reference/output-format

## Structural guards

### `.cursor/cli.json` deny list (D21)

Project permissions deny wins over `--force`
(https://cursor.com/docs/cli/reference/permissions):

```json
{
  "permissions": {
    "deny": [
      "Shell(git)",
      "Shell(sudo)",
      "Shell(pkexec)"
    ]
  }
}
```

The sandbox does not block the `git` binary; only protected git metadata paths are write-blocked
(https://cursor.com/docs/reference/sandbox). Deny beats `--force`, making the no-git rule
structural. `sudo`/`pkexec` denial prevents YubiKey prompts that hang headless runs.

`Shell(commandBase)` matches only the **first token** of a command line
(https://cursor.com/docs/cli/reference/permissions), so `/usr/bin/git`, `env git`, and
`bash -lc "git ..."` slip past `cli.json`. The second layer is `.cursor/hooks/deny-shell.sh` on
`beforeShellExecution` with `failClosed: true`. It denies in two cases, and a crash, a timeout, or
an unreadable payload also blocks the command:

- **A denied name in any token.** Before splitting it deletes backslashes and quotes, so `\git`,
  `g"i"t`, and `git\ status` rejoin into the real word, then treats shell operators, backticks, `$`,
  and `=` as separators. Arguments count: `echo git` and `rg sudo` are denied on purpose.
- **Any shell expansion.** `$name`, `${...}`, `$(...)`, `$'...'`, positional parameters, and
  backticks and pathname globs (`*`, `?`, `[`, `]`) are refused, because a static scan cannot
  know what `a=su; ${a}do` or `/usr/bin/g[i]t` produces. A regex anchor such as
  `grep -E 'end$'` is denied too, since the guard cannot tell it from `$'...'`.

Lanes therefore pass literal values and search with the agent's file tools instead of shell. Smoke
(goal history `2026-09-16-deny-shell-proof.md`): 27 command fixtures plus five payload fixtures.
An interpreter that assembles a name at runtime (a Python or Node string) stays out of static
reach. The post-lane git state check below catches git writes from that route. `sudo` still needs a
YubiKey touch on a per-terminal ticket, which a headless lane cannot supply.

### Transcript verification (tsgo-045 D13)

After a Cursor lane, the orchestrator verifies no git commands ran:

```sh
grep -oE '"command":"[^"]*"' <lane>.ndjson | { grep -cE '\bgit\b' || true; }
```

Count must be 0 (`grep -c` exits 1 on zero matches, hence the `|| true` under `set -e`). The
transcript grep only sees literal command text, so the orchestrator (not the lane) also compares git
state captured before and after the lane:

```sh
git_state() {
  git rev-parse HEAD
  git for-each-ref --format='%(refname) %(objectname)' refs/heads refs/stash
  git ls-files --stage | sha256sum
}
git_state > "$LANE.git-before"   # before launching the lane
git_state | diff "$LANE.git-before" - && git status --porcelain   # after the lane exits
```

The index digest covers staged content, not just staged paths, so re-staging a changed file also
shows up. Any diff line means a git write happened inside the lane: stop and inspect before staging.

## Hooks and metrics

Native `.cursor/hooks.json` (schema `version: 1`) routes six events to the D14 adapter at
`.cursor/hooks/hook-pulse.sh` — it answers Cursor's protocol first, then maps camelCase event names
to PascalCase and runs the shared writer body as `agentKind cursor-cli` under a 3 s cap so metrics
never sit on the allow/continue critical path (D9, D14, D19). A seventh entry,
`beforeShellExecution` → `deny-shell.sh` (`failClosed`), is the D21 second layer (Structural guards).

**Registered in `.cursor/hooks.json`:**

| Event | Ledger event | Headless (`-p`) |
| --- | --- | --- |
| `preToolUse` | PreToolUse | fires (smoke: 3) |
| `postToolUse` | PostToolUse | fires (smoke: 2) |
| `postToolUseFailure` | PostToolUseFailure | fires (smoke: 1) |
| `sessionEnd` | SessionEnd — also the Stop stand-in | fires (smoke: 1) |
| `stop` | Stop | registered; GAP — did not fire headless |
| `beforeSubmitPrompt` | UserPromptSubmit | registered; GAP — did not fire headless |

**Observed in the smoke test, not wired** (`cursor-agent` 2026.09.10, 65 s wall): `sessionStart`
(no `HookPulseEvent` literal; deliberately unwired, D14/SPEC), `afterFileEdit` (no output
channel, so not the law-pulse hook), `beforeShellExecution`, `afterShellExecution`. law-pulse
belongs on `postToolUse`, the only Cursor event that returns `additional_context`, matched on
write tools (Cursor's write `tool_input` carries `path`/`fileText`, not `file_path`); it and the
yeet-inbox P0 deny on `preToolUse` are Goal A follow-on work (`goals/agent-pool-doctrine/PLAN.md`),
not shipped.

**GAPs (D13):** `stop`, `beforeSubmitPrompt`, and any Notification analogue do not fire headless.
UserPromptSubmit and Notification pulses are absent; wait attribution stays comparable only within
the `cursor-cli` harness.

**Cloud Agent differences (D19):** Cloud Agents load only repo command hooks — no `sessionStart` /
`sessionEnd`. Use native `.cursor/hooks.json`; do not rely on the account-flagged third-party
loader (`.claude/settings.json`), which skips PostToolUseFailure and Notification.

**Permission protocol.** Hook stdin delivers snake_case keys (`hook_event_name`, `session_id`,
`cwd`, `transcript_path`, `tool_name`, …) matching what the pulse script already reads. Hooks run
host-side. Every hook on a permission event (`preToolUse`, `beforeShellExecution`,
`beforeMCPExecution`, `beforeReadFile`, `subagentStart`) must print a decision — an empty stdout
is malformed JSON and **blocks the tool**. The adapter prints `{"permission":"allow"}`, the lowest
priority, so a deny from another hook (yeet-inbox P0) still wins; exit 2 denies.

Artifacts: [explorations/cursor-agent-pool/ops/hooks-smoke/](https://github.com/beep-effect/beep-effect-goals-archive/tree/main/explorations/cursor-agent-pool/ops/hooks-smoke).

## Sandbox notes

`--sandbox enabled` applies `workspace_readwrite` by default
(https://cursor.com/docs/reference/sandbox):

- **Network:** `networkPolicy.default` = `deny`. Allow domains in `<workspace>/.cursor/sandbox.json`
  (repo wins over user `~/.cursor/sandbox.json`). Private ranges (10/8, 172.16/12, 192.168/16,
  127/8, link-local, cloud metadata) stay blocked even when `default: allow`.
- **Protected paths (write-blocked):** `.cursor/*.json`, `.cursor/**/*.json`,
  `.claude/*.json`, `.vscode/**`, `.git/hooks/**`, `.git/config`, `.git/info/attributes`,
  `.cursorignore`.
- **Writable `.cursor` subdirs:** `rules/`, `commands/`, `worktrees/`, `skills/`, `agents/`.
- **Git binary:** not blocked by the sandbox; structural deny in `cli.json` handles no-git (D21).
- **Never `--sandbox disabled`** (SPEC stop condition). If a lane cannot run under the sandbox,
  stop and report the blocked path; `--trust`/`--force` are not a substitute for the boundary.
- **Linux:** process remapped to UID 0 inside user namespace; use `$CURSOR_ORIG_UID` /
  `$CURSOR_ORIG_GID` for Docker `--user` (https://cursor.com/docs/agent/security/run-modes).

`--force` is required with `--sandbox enabled` or non-sandboxable commands are silently denied
(https://cursor.com/docs/cli/headless).

## Opus lane recipe

Every delegation carries the explicit id and medium effort. Native subagent through the Agent tool:

```text
Agent({ subagent_type: "general-purpose", model: "claude-opus-5-6", prompt: "<bounded task>" })
```

Workflow child in a direct Claude session (proxy sessions use the Astra pin under **Proxy sessions** below):

```js
await agent("<bounded task>", { model: "claude-opus-5-6", phase: "Implement" })
```

Cursor worker, recipe verified 2026-10-14, id listed 2026-12-21

```sh
timeout 1800 cursor-agent -p --trust --force --sandbox enabled --workspace "$PWD" \
  --model claude-opus-5-6-medium --output-format stream-json "<bounded task>" </dev/null
```

`cursor-agent --list-models` lists `claude-opus-5-6-{low,medium,high,xhigh,max}` since
2026-12-21. The notes below were taken on the 5.5 seats on 2026-10-14 (the bare
`claude-opus-5-5` was accepted and was the same seat). The stream-json init event reported `"model":"Claude Opus 5.5 300K Medium"` for `-medium` and `… High` for
`-high`; the list's "1M" label is cosmetic, and `claude-opus-5-5[effort=medium]` is rejected.
On 2026-10-14 `--sandbox enabled` failed on the workstation with "Sandbox mode is enabled but not
available on this system … possibly due to AppArmor configuration". The hint is generic: AppArmor
was not an active LSM on that boot, unprivileged `unshare` worked, and after the reboot into kernel
7.2.10 the same sandboxed lane ran a shell tool cleanly. Diagnose before touching host security
settings, and never drop to `--sandbox disabled` for a real lane:

```sh
cat /sys/kernel/security/lsm                      # is apparmor an active LSM at all?
unshare --user --map-root-user true && echo ok    # unprivileged user namespaces
cursor-agent sandbox run echo sandbox-ok          # Cursor's own sandbox, no model call
```

Only when `apparmor` is listed and `unshare` fails does the host fix below apply.

Grok Build worker:

```sh
grok -m grok-4.7 --effort medium --always-approve --no-subagents --max-turns 60 \
  -p "<bounded task>" --output-format streaming-json --no-auto-update </dev/null
```

`modelUsage` reports `grok-4.7-build`; `--effort` is accepted but not echoed back. Neither
worker delegates onward.

Bounded scope, files written early and refined in place, and the orchestrator stages by name —
the same prompt contract as the Cursor lane. Continue related follow-ups on the same subagent
(SendMessage) instead of spawning fresh ones.

**Proxy sessions.** Use `gpt-6.3-astra(medium)` for Workflow workers. Claude credentials were removed on 2026-12-03.
Do not set `CLAUDE_CODE_SUBAGENT_MODEL` in proxy wrappers.

## Junie lane recipe

Junie (`junie` CLI, JetBrains AI Pro) is the spend-down volume pool. Check the meter first:
`bun run beep accounts status` shows the JetBrains row with credits left, cycle used percentage,
and the next refill date when detailed quota is available. Its cycle window uses the existing
ranking: a large unused balance near reset makes this pool urgent to spend. Detailed-quota
failures preserve the balance-only row. Stored access tokens without a cached ID token skip
the cycle window until the normal refresh-on-rejection path supplies one. Then run one bounded
lane per invocation, verified 2026-10-14:

```sh
timeout 1800 junie --model=claude-opus-5-5 --effort=medium --output-format json \
  --skip-update-check -p "$PWD" "<bounded task>" </dev/null > junie-result.json
```

`--effort` accepts `low|medium|high`. The JSON `llmUsage[]` array is the identity evidence:
the primary entry reports `model: claude-opus-5-5` with a `cost`; Junie also bills small helper
models there (title, routing), so sum `cost` for the lane. A trivial lane cost about $0.15,
mostly a one-time 26k-token cache write. The JetBrains route also accepts `claude-fable-5-1`,
`gpt-6.2-sol`, `gpt-6.2-astra` and `grok-4.7` (bundled catalogue, `junie list-models`
2026-11-29); keep `claude-opus-5-5` unless a task names another. Junie 26.12.2 rejects
`claude-opus-5-6` as an invalid model (2026-12-21), so this route stays on 5.5. Junie lanes leave the tree
dirty; the orchestrator stages by name and commits. Junie never delegates onward and follows the
Cursor data boundary (D11).

## Codex lane recipe

Use Astra medium for delegated work after checking headroom.

```sh
codex exec --model gpt-6.3-astra -c 'model_reasoning_effort="medium"' \
  "<bounded task prompt>" </dev/null
```

Run it from the lane's worktree root. Working-directory, sandbox, `--add-dir`, and commit-capable
flags follow the operator's Codex rules; this runbook does not restate them.

Pin model and reasoning effort per `AGENTS.md` "Volume pools". The Codex plugin/companion
(`--model gpt-6.3-astra --effort medium`) and proxy Workflow children (`gpt-6.3-astra(medium)`) use
the same pins. Verified 2026-10-01 for the then-default `gpt-6.1-sol`: the session rollout
recorded `model=gpt-6.1-sol`, `reasoning_effort=medium` while `$HOME/.codex/models_cache.json` had
not yet listed the id, so the interactive picker may lag a new id while `-m <id>` works. The
GPT-6.2 ids (`gpt-6.2-sol`, `gpt-6.2-astra`) were re-verified on 2026-11-29 through `codex exec`
and the proxy ([R13](../../goals/agent-pool-doctrine/history/2026-11-29-gpt-6-2-generation.md)).

## Failure signatures and remedies

| Signature | Remedy |
| --- | --- |
| Hang / no exit | Host `timeout 15m` (no CLI wall clock; watch scripts and stuck subagents hold `-p`). |
| Silent denials (changes not applied) | Add `--force`; without it print mode only proposes changes. |
| Fast id default / 6× burn | Pin non-fast ids (`composer-2.5`, not `composer-2.5-fast`). |
| `--mode plan` in CI, no output | Drop plan mode for headless implement lanes. |
| Stuck subagent holds `-p` | Single-turn `-p` waits for delegated subagents; kill or avoid Explore subagents. |
| Cursor Models spill zeros Other | Floor-check dashboard; stop Cursor-bucket lanes before 100%. |
| `Total usage limit reached` | Mark Cursor below floor; step to grok-build (`grok -m grok-4.7 --effort medium`), then hold and notify when that is exhausted too. |
| `rate_limit_error` on a `claude-opus-5-6` delegation | Finish running children and report exhaustion to the orchestrator. Hold when the last route is exhausted. |
| Sudo / YubiKey prompt hang | `Shell(sudo)` and `Shell(pkexec)` in deny list (D21). |
| Workspace trust hang | `--trust` on every headless lane. |
| Missing `result/success` + exit 0 | Treat as failure; inspect stderr. |
| `GraphQL: API rate limit exceeded` from `gh pr view\|edit\|ready\|merge\|checks` | GitHub GraphQL is one 5,000-point hourly budget shared by every session on the account (resets at the hour's `resetAt`). Use `bun run beep yeet gh <command>` (REST for PR status, labels, comments, checks, and merge; the ready flip and thread read go through a budget guard that waits for the reset, or exits 75 with `--no-wait`). `bun run beep yeet gh rate-limit` shows both budgets. An identity with its own budget: `--token-ref op://…` / `BEEP_GH_TOKEN_REF`, or a GitHub App via `BEEP_GH_APP_ID`, `BEEP_GH_APP_INSTALLATION_ID`, `BEEP_GH_APP_KEY_REF`. |
| Linux sandbox `unshare EPERM` | Host fix `sysctl kernel.apparmor_restrict_unprivileged_userns=0`; if the lane still cannot run, stop and report the blocked path — never `--sandbox disabled` (https://forum.cursor.com/t/agent-cli-linux-sandbox-preflight-fails-unshare-eperm-unless-run-under-strace-apparmor-restrict-unprivileged-userns-1/160039). |

## Sources

https://cursor.com/docs/cli/headless
https://cursor.com/docs/cli/reference/output-format
https://cursor.com/docs/cli/reference/parameters
https://cursor.com/docs/cli/reference/permissions
https://cursor.com/docs/reference/sandbox
https://cursor.com/docs/agent/security/run-modes
https://cursor.com/docs/cli/reference/authentication
https://cursor.com/docs/models-and-pricing
https://cursor.com/docs/models/claude-fable-5-1
https://cursor.com/help/models-and-usage/usage-limits
https://cursor.com/help/account-and-billing/overages
https://forum.cursor.com/t/possible-bug-in-cursor-token-statistics-other-models-disabled-after-grok-quota-exhausted/169032/5
https://forum.cursor.com/t/how-much-usage-is-available-on-the-200-subscription/163309
https://forum.cursor.com/t/does-using-oh-my-pi-s-cursor-provider-or-an-openai-compatible-proxy-to-the-same-endpoints-violate-cursor-s-tos/167778
https://forum.cursor.com/t/agent-cli-linux-sandbox-preflight-fails-unshare-eperm-unless-run-under-strace-apparmor-restrict-unprivileged-userns-1/160039

## Child permission mode

Every delegated child runs unsupervised (operator 2026-11-08,
[R12](../../goals/agent-pool-doctrine/history/2026-11-08-unsupervised-children.md)).
The operator is not an approval queue.

| Surface | Unsupervised setting |
| --- | --- |
| Claude `Agent` tool and Workflow children | inherit the parent's `bypassPermissions`; launch the parent with `--permission-mode bypassPermissions` |
| T3 `delegate_task` | `runtimeMode: "full-access"`; the parent thread and any linked environment must also be Full access, because T3 rejects a child above its parent |
| T3 environment link | grant Full access on the link card; an approval-required link makes every remote child ask per command |
| Codex CLI | `codex exec --dangerously-bypass-approvals-and-sandbox` (Desktop: Full access, then verify the effective tuple below) |
| grok-build | `--permission-mode bypassPermissions` |
| Kimi Code | `--auto` |
| Junie | headless `-p` runs without prompts; `--brave` applies to interactive sessions only |
| Cursor | unchanged: `--sandbox enabled --force` with the D21 deny list; never `--sandbox disabled` |

Unsupervised is not unbounded: D11, D21, the money escalation and the
YubiKey and 1Password routes still apply. If a child still raises an
approval, its route is misconfigured: stop that child, fix the launch mode,
and relaunch. Never clear it by approving command by command.

## Desktop permission continuity

Use the [permission continuity runbook](./agent-permission-continuity.md) for
effective-policy readers, disposable Desktop route fixtures, and the rule to
stop on a mismatch. A visible composer label is not runtime policy evidence.

## Native model configuration writes and recovery

`bun run beep models apply` validates owned spans and native syntax before writing.
`bun run beep models restore --journal <id>` uses the same publication protocol.
Both require Linux `renameat2(RENAME_EXCHANGE)`: GNU `mv --exchange --no-copy
--no-target-directory`, or, when the host `mv` predates `--exchange` (GNU
coreutils before 9.5, such as Ubuntu 24.04 and Amazon Linux 2023), the glibc
`renameat2` wrapper through `python3`. The service probes support once using
disposable files. For `beep models`, unsupported exchange fails closed with a
typed `ModelsLocatorError` (`exchange-unsupported` or `exchange-probe-failed`);
there is no unverified-concurrency fallback for home or repository files.

`beep skills update` publishes `skills-lock.json`, `.codex/config.toml` and
`.claude/skills/<name>` through the same capability and journals them under
`.beep/skills-backups/journals`; `beep skills recover` reconciles interrupted
skill publications. For `beep skills`, an existing target on a filesystem that
cannot exchange fails closed, before any backup or journal, with a typed
`SkillPublicationError` whose reason is `exchange-unsupported` or
`exchange-probe-failed`.

Publication atomically exchanges the staged file and live path, then checks the
actual displaced entry kind, inode and hash against the planned pre-image. A
displaced symlink is refused even when its target has the planned inode/hash. A mismatch is a
concurrent-write failure, even if recovery succeeds. Recovery exchanges files
again and verifies what it displaced; a newer writer encountered during recovery
is returned through a further exchange. Recovery is bounded to eight exchanges;
continuing contention fails and retains both path occupants rather than deleting
recovery state. Errors name the journal id. The `.concurrent` event records the
retained and displaced artifact paths; inspect these and the current native file
before manual recovery. Never blindly copy a stale backup over a newer file.

Native clients that hold an already displaced inode may still write after its
last observation. Use a maintenance boundary excluding those clients when strict
mutual exclusion is required. The writer detects observed races and preserves
recovery artifacts; it does not lock native clients out.

ModelsApply `apply --write` and `restore` support TOML and JSON locators,
whose parsed non-owned fields are independently compared, and the owned
[Asking Benjamin block](../../goals/agent-pool-doctrine/asking-benjamin.block.md)
under R14. The block projector compares the complete marked range and
preserves all surrounding bytes. `models apply --target asking-benjamin`
selects the repo and workstation projections together, including the Claude
and Junie copies. Under
RSC-F-WRITE-SCOPE-TOML-JSON, YAML, XML and shell targets are check-only.
`models check` and `models apply --check` detect drift; default apply and
`--dry-run` preview the expected value without creating backups or stages.
Write and restore requests return a typed `<format> targets are check-only;
edit by hand.` refusal. This includes equal values, YAML manifest targets,
XML escaped-JSON attributes and historical recovery journals. Repository
Markdown model tables and TypeScript projection owners retain their separate
generation commands.

Shell, YAML and XML readers return extracted values only as hints. Both
`models check` and `models apply --check` always report `manual verification
required` for these targets; equality of a hint never certifies clean. The JSON
report carries a separate `manual` array with that status and the extracted
`current` hint. The summary counts distinct manual targets separately from drift
findings. Manual status alone exits zero; recognized drift and unsupported forms
exit non-zero. TOML, JSON, and the R14 marked range can be certified clean.
Re-enabling a native configuration format requires a full-fidelity parser,
parsed non-owned-field equality and its own independent panel
(RSC-F-NO-CLEAN-WITHOUT-FULL-PARSER).

YAML reads simple block-mapping scalars and accounts for plain keys; anchors,
aliases, tags, flow collections, complex keys, multiline scalars and multiple
documents fail closed. XML reads exact elements and attributes with single or
double quotes; prefix and qualified element names cannot stand in for the owned
element. Occurrences inside comments, CDATA and processing instructions fail
closed. Re-enabling any removed writer requires a full ownership model and its
own independent panel.

New journals record locator ownership, the canonical regular file, and the
requested path plus link spelling when present. Restore re-resolves both paths
and verifies entry kind and target before staging, then checks again before
publication. A symlink introduced at the canonical path, a moved target, a
changed parent link or changed requested link refuses with a typed error naming
the journal. Existing symlinks survive normal apply/restore. Check-only-format journals and
older journals lacking ownership or destination identity refuse safely; retain
their backups for manual recovery after inspecting current state.

A TOML/JSON refusal before publication can retain a backup and journal pair
without changing the native file. These are diagnostic recovery artifacts;
restore is an idempotent no-op when the live hash already equals `beforeHash`.
Keep the pair until the refusal has been investigated, then remove the pair
through the normal backup-retention process. Never treat an unsuccessful apply
as evidence that publication occurred.

Skill projection and lockfile writes resolve existing symlinks before backup,
staging and publication; remote skill directories follow the same rule. Stages
live beside the canonical target and backups hold its prior bytes. The visible
link remains a link. All destinations and existing parents must resolve within
the repository root; dangling and out-of-root links refuse before the update
creates backups or stages. ModelsApply already resolves the native target;
its command boundary validates the canonical target against the selected home
or repository root, and explicitly refuses dangling optional destinations.


Write eligibility also requires the matching `.toml` or `.json` extension on the
canonical target path, successful parsing of current bytes and an existing owned
path (except an already absent removal). A locator tag cannot authorize a shell
or YAML destination even if its bytes parse as TOML or JSON. The CLI preflights
format, locator and extension before any target access or optional-file skip;
the service repeats the guard on canonical paths. Historical restore journals
receive the same checks before target publication or new backup artifacts.
